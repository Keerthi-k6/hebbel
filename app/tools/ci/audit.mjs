// Dependency audit (ADR-011). A warning in Phase 1, a gate from Phase 2.
// Phase 2: set HEBBEL_AUDIT_STRICT=1 (or pass --strict) to make findings fail the build.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/**
 * @param {{
 *   run?: () => { status: number | null, error?: Error },
 *   strict?: boolean,
 *   log?: (line: string) => void,
 * }} [options]
 * @returns {number} the exit code
 */
export function runAudit(options = {}) {
  const strict = options.strict ?? false;
  const log = options.log ?? ((line) => console.warn(line));
  const run =
    options.run ??
    (() => spawnSync("npm", ["audit", "--omit=dev"], { stdio: "inherit" }));
  const result = run();
  if (result.error) {
    log(`WARNING: npm audit could not run (${result.error.message}).`);
    return strict ? 1 : 0;
  }
  if (result.status === 0) return 0;
  log(
    strict
      ? "npm audit reported issues and the audit is a gate: failing."
      : "WARNING: npm audit reported issues. Warning only in Phase 1; it becomes a gate in Phase 2.",
  );
  return strict ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const strict =
    process.argv.includes("--strict") ||
    process.env.HEBBEL_AUDIT_STRICT === "1";
  process.exit(runAudit({ strict }));
}
