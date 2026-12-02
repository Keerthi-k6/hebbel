import type { JudgeProvider } from "@hebbel/contracts";
import { createGroqProvider } from "@hebbel/scoring";
import { createFixtureEvalProvider } from "./fixture-script";

export class ChainSpecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainSpecError";
  }
}

export interface ChainEntry {
  provider: "fixture" | "groq";
  model: string | null;
}

/**
 * Parses a chain spec in the JUDGE_CHAIN format: "fixture" or "groq:<model>", comma separated
 * and tried in order. `workersAi` needs the Cloudflare AI binding, which does not exist in Node,
 * so it is refused loudly instead of skipped.
 */
export function parseChainSpec(spec: string): ChainEntry[] {
  const parts = spec
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new ChainSpecError("empty chain spec");
  return parts.map((part) => {
    const [name, ...rest] = part.split(":");
    const model = rest.join(":").trim();
    if (name === "fixture") {
      if (model)
        throw new ChainSpecError("fixture takes no model, write just: fixture");
      return { provider: "fixture", model: null };
    }
    if (name === "groq") {
      if (!model)
        throw new ChainSpecError("groq needs a model, write: groq:<model>");
      return { provider: "groq", model };
    }
    if (name === "workersAi") {
      throw new ChainSpecError(
        "workersAi needs the Cloudflare AI binding and cannot run in this tool (not run)",
      );
    }
    throw new ChainSpecError(
      `unknown provider "${name}" (use fixture or groq:<model>)`,
    );
  });
}

export interface BuildOptions {
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

/** Builds the providers. The Groq key comes from the environment and is never printed. */
export function buildProviders(
  entries: readonly ChainEntry[],
  opts: BuildOptions,
): JudgeProvider[] {
  return entries.map((e) => {
    if (e.provider === "fixture") return createFixtureEvalProvider();
    const apiKey = opts.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new ChainSpecError(
        "GROQ_API_KEY is not set in the environment, so the groq chain cannot run",
      );
    }
    return createGroqProvider({
      apiKey,
      model: e.model ?? "",
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  });
}

export const chainLabel = (entries: readonly ChainEntry[]): string =>
  entries
    .map((e) => (e.model ? `${e.provider}:${e.model}` : e.provider))
    .join(",");

/** The judge model (D-098): the default until the owner's live eval says otherwise. */
export const JUDGE_MODEL = "openai/gpt-oss-20b";

/**
 * The default chain for the live eval and the production judge (D-098). The offline
 * fallback in cli.ts stays "fixture" so a bare `npm run eval` works without a key.
 */
export const DEFAULT_CHAIN = `groq:${JUDGE_MODEL}`;

const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

/**
 * The preflight (D-098): before any work, list the models the key can use and stop
 * with a clear message naming the configured model id and the ids on offer when one
 * is missing, so a retirement is caught in one second instead of as a 404 halfway
 * through the run. Fixture-only chains need no key and make no call. The key is
 * never printed.
 */
export async function preflightChain(
  entries: readonly ChainEntry[],
  opts: { env: Record<string, string | undefined>; fetch?: typeof fetch },
): Promise<void> {
  const required = [
    ...new Set(
      entries
        .filter((e) => e.provider === "groq")
        .map((e) => e.model ?? "")
        .filter(Boolean),
    ),
  ];
  if (required.length === 0) return;
  const key = opts.env.GROQ_API_KEY;
  if (!key) {
    throw new ChainSpecError(
      "GROQ_API_KEY is not set in the environment, so the groq chain cannot run",
    );
  }
  let ids: string[];
  try {
    const res = await (opts.fetch ?? fetch)(GROQ_MODELS_URL, {
      headers: { authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body: unknown = await res.json();
    const raw = (body as { data?: { id?: unknown }[] }).data?.map((m) => m.id);
    ids = Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === "string")
      : [];
  } catch (e) {
    throw new ChainSpecError(
      `could not list the Groq models for the preflight (${e instanceof Error ? e.message : "unknown error"}); stopping before any work`,
    );
  }
  if (ids.length === 0) {
    throw new ChainSpecError(
      "the Groq model list is empty; stopping before any work",
    );
  }
  const missing = required.filter((m) => !ids.includes(m));
  if (missing.length > 0) {
    const plural = missing.length > 1;
    throw new ChainSpecError(
      `model${plural ? "s" : ""} ${missing.join(", ")} ${plural ? "are" : "is"} not on this key's Groq model list. Available: ${ids.join(", ")}. Stopping before any work.`,
    );
  }
}
