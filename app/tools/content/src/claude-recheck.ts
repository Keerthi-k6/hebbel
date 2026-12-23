import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import {
  type ModelProvider,
  type ModelRequest,
  RECHECK_MODEL_CHAIN,
  recheckProviderWithFallback,
} from "./provider.ts";
import { trackingProvider } from "./usage.ts";

/**
 * The Claude recheck (D-123): the second-model check run through the owner's
 * Claude subscription instead of a Groq model, selected only by
 * HEBBEL_RECHECK=claude. Claude is a different family from the gpt-oss
 * generator, so the check stays independent (ADR-006), and it has no free-tier
 * request cap, which is what stalled the beta on 2026-12-23.
 *
 * Safety: the excerpts are untrusted web text, so the CLI runs with every tool
 * disabled, no slash commands, no session saved and an empty working
 * directory. Its environment carries no provider key. The reply is still only
 * an id list the verify parser validates against the asked ids.
 */

/** The model alias handed to the CLI; override with HEBBEL_RECHECK_CLAUDE_MODEL. */
export const CLAUDE_RECHECK_MODEL = "haiku";

/** True when the owner selected the Claude recheck for this process (D-123). */
export const useClaudeRecheck = (
  env: Record<string, string | undefined>,
): boolean => env.HEBBEL_RECHECK === "claude";

/** The Groq recheck models a preflight must check: none when Claude is selected. */
export const recheckChainToPreflight = (
  env: Record<string, string | undefined>,
): readonly string[] => (useClaudeRecheck(env) ? [] : RECHECK_MODEL_CHAIN);

/** Runs the CLI with the system prompt and the request on stdin; resolves to stdout. */
export type ClaudeRunner = (
  args: string[],
  input: string,
  env: Record<string, string>,
) => Promise<string>;

export const defaultClaudeRunner: ClaudeRunner = (args, input, env) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      "claude",
      args,
      { env, cwd: tmpdir(), timeout: 180_000, maxBuffer: 4_000_000 },
      (err, stdout) => {
        if (err) reject(new Error("the Claude recheck call failed"));
        else resolve(String(stdout));
      },
    );
    child.stdin?.end(input);
  });

/**
 * Env for the child: HOME and PATH only, never a provider key and never the
 * ANTHROPIC_* or CLAUDE_* variables of the session that launched the run, which
 * may point at an employer gateway. A personal login is reached through HOME,
 * or through HEBBEL_CLAUDE_CONFIG_DIR when the owner keeps it elsewhere.
 *
 * Owner override (D-123, 2026-12-23): HEBBEL_CLAUDE_INHERIT_ENV=1 also lets the
 * child see the launching session's ANTHROPIC_* variables and CLAUDE_CONFIG_DIR,
 * so it answers under that session's login (the enterprise one). The values are
 * copied through, never read, logged or written; the Groq key and the session
 * plumbing (CLAUDE_CODE_*) are still left out.
 */
const childEnv = (
  env: Record<string, string | undefined>,
): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const k of ["HOME", "PATH", "USER", "LOGNAME", "TMPDIR", "LANG"]) {
    const v = env[k];
    if (v !== undefined) out[k] = v;
  }
  if (env.HEBBEL_CLAUDE_INHERIT_ENV === "1") {
    for (const [k, v] of Object.entries(env)) {
      if (
        v !== undefined &&
        (k.startsWith("ANTHROPIC_") || k === "CLAUDE_CONFIG_DIR")
      )
        out[k] = v;
    }
  }
  if (env.HEBBEL_CLAUDE_CONFIG_DIR)
    out.CLAUDE_CONFIG_DIR = env.HEBBEL_CLAUDE_CONFIG_DIR;
  return out;
};

/** The recheck provider the commands use: Claude when selected, else the Groq chain (D-123). */
export function recheckProviderFromEnv(
  env: Record<string, string | undefined>,
): ModelProvider | null {
  return useClaudeRecheck(env)
    ? claudeRecheckProvider(env)
    : recheckProviderWithFallback(env);
}

/** Wraps the recheck in the Groq usage tracker, except Claude, which has no Groq quota to track. */
export function trackedRecheck(
  recheck: ModelProvider,
  root: string,
  env: Record<string, string | undefined>,
): ModelProvider {
  return useClaudeRecheck(env) ? recheck : trackingProvider(recheck, root);
}

export function claudeRecheckProvider(
  env: Record<string, string | undefined>,
  run: ClaudeRunner = defaultClaudeRunner,
): ModelProvider {
  const model = env.HEBBEL_RECHECK_CLAUDE_MODEL || CLAUDE_RECHECK_MODEL;
  // Fail closed (D-123): no verdict is taken from a CLI that is not logged in
  // under the scrubbed environment, so a report can never be sealed by an
  // account the owner did not choose. Checked once, on the first call.
  let loginChecked: Promise<void> | null = null;
  const assertLogin = async (): Promise<void> => {
    let out = "";
    try {
      out = await run(["auth", "status"], "", childEnv(env));
    } catch {
      // handled below: no readable status means not logged in
    }
    let loggedIn = false;
    try {
      loggedIn = (JSON.parse(out) as { loggedIn?: unknown }).loggedIn === true;
    } catch {
      // not JSON: treated as not logged in
    }
    if (!loggedIn)
      throw new Error(
        "the Claude recheck is not logged in under the personal login (HOME or HEBBEL_CLAUDE_CONFIG_DIR); no verdict was taken. Log in, then rerun.",
      );
  };
  return {
    name: `claude:${model}`,
    async complete(req: ModelRequest): Promise<string> {
      if (req.task !== "recheck")
        throw new Error("the Claude provider only serves the recheck role");
      loginChecked ??= assertLogin();
      await loginChecked;
      return run(
        [
          "-p",
          "--model",
          model,
          "--tools",
          "",
          "--disable-slash-commands",
          "--no-session-persistence",
          "--system-prompt",
          req.system,
        ],
        req.user,
        childEnv(env),
      );
    },
  };
}
