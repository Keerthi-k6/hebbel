#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The Keychain launcher (P2-43): reads GROQ_API_KEY from the macOS Keychain
 * and puts it into the child process environment only. The key is never
 * printed, never written to a file, and never appears in a log. The existing
 * key-in-environment path keeps working unchanged: this launcher is additive.
 *
 * One-time setup (the -w flag with no value prompts for the key twice and
 * hides what you type):
 *
 *   security add-generic-password -s hebbel -a GROQ_API_KEY -w
 *
 * Run a command with the key from the Keychain:
 *
 *   node app/tools/content/scripts/keychain-run.mjs npm run content:run -- --from 2026-12-05 --days 14
 */

/** The Keychain item the launcher reads: service "hebbel", account GROQ_API_KEY. */
export const KEYCHAIN_SERVICE = "hebbel";
export const KEYCHAIN_ACCOUNT = "GROQ_API_KEY";

/** The one-time setup command, printed verbatim when the item is missing. */
export const SETUP_COMMAND = `security add-generic-password -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -w`;

/**
 * Runs one `security` invocation. Injectable so the tests never touch the
 * real Keychain. The stdout of a successful find-generic-password -w call is
 * the key itself: the caller keeps it in memory and never prints it.
 */
export const defaultSecurityRunner = (args) =>
  new Promise((resolve) => {
    execFile("security", args, { encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({
        status:
          err && typeof err.status === "number" ? err.status : err ? 1 : 0,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
      });
    });
  });

/**
 * Reads the key from the Keychain. Returns { ok: true, key } or
 * { ok: false, detail }, where detail is the security tool's own status text
 * (it never contains the key).
 */
export const readKeychainKey = async (runner = defaultSecurityRunner) => {
  const res = await runner([
    "find-generic-password",
    "-s",
    KEYCHAIN_SERVICE,
    "-a",
    KEYCHAIN_ACCOUNT,
    "-w",
  ]);
  if (res.status === 0 && res.stdout.trim() !== "")
    return { ok: true, key: res.stdout.trim() };
  return {
    ok: false,
    detail:
      res.stderr.trim() !== ""
        ? res.stderr.trim()
        : `security exited with status ${res.status}`,
  };
};

/** The message when the item is missing, with the exact one-time setup. */
export const missingItemMessage = (detail) =>
  `no key named ${KEYCHAIN_ACCOUNT} for service "${KEYCHAIN_SERVICE}" in the macOS Keychain (${detail}).` +
  ` One-time setup — the -w flag with no value prompts for the key twice and hides what you type:\n` +
  `  ${SETUP_COMMAND}\n` +
  `Then rerun this command. The key goes into the command's environment only; it is never printed or written anywhere.`;

/**
 * Reads the key, puts it into the child environment only, and runs the given
 * command with the parent's stdio. Returns the child's exit status.
 */
export const main = async (argv, opts = {}) => {
  const runner = opts.securityRunner ?? defaultSecurityRunner;
  const spawnImpl = opts.spawnImpl ?? spawn;
  const command = argv[0];
  if (command === undefined || command === "") {
    console.error(
      `usage: node keychain-run.mjs <command> [args...]\n` +
        `Reads GROQ_API_KEY from the macOS Keychain (service "${KEYCHAIN_SERVICE}", account "${KEYCHAIN_ACCOUNT}") into the command's environment only.`,
    );
    return 2;
  }
  const env = { ...process.env };
  const read = await readKeychainKey(runner);
  if (read.ok) {
    env.GROQ_API_KEY = read.key;
    console.log(
      `key loaded from the Keychain (${KEYCHAIN_SERVICE}/${KEYCHAIN_ACCOUNT}); it is not printed here.`,
    );
  } else if (typeof env.GROQ_API_KEY === "string" && env.GROQ_API_KEY !== "") {
    // The additive path: a key already in the environment keeps working.
    console.log(
      "GROQ_API_KEY is already in the environment; the Keychain item is missing, so the environment key is used.",
    );
  } else {
    console.error(missingItemMessage(read.detail));
    return 1;
  }
  const child = spawnImpl(command, argv.slice(1), { stdio: "inherit", env });
  return await new Promise((resolve) => {
    child.on("error", (e) => {
      console.error(`could not start ${command}: ${e.message}`);
      resolve(127);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
};

// Entry point: only when run directly, so the tests can import the module.
const invoked = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : "";
if (invoked === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
