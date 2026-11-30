type RawEnv = Record<string, unknown>;

/** The one seed value that must never reach production (it is committed in the dev script). */
const DEV_SEED = "local-dev-only-seed";

/** A production session salt must be at least this many characters (go-live step 7). */
const MIN_SEED_LENGTH = 32;

/**
 * Runtime guard for the production environment (P2-01). Reads the raw env, like
 * devStubEnabled, because the config schema strips unknown keys. When ENVIRONMENT is exactly
 * "production" it returns one problem per broken rule; the texts name fields, never values.
 * Without ENVIRONMENT (local dev) it returns [] and nothing changes.
 *
 * Rules: no dev stub mode, no offline judge chain in the chain, a session salt that is
 * present, long enough and not the known dev seed, a Groq key, and bundled content.
 */
export function productionConfigProblems(env: object): string[] {
  const e = env as RawEnv;
  if (e.ENVIRONMENT !== "production") return [];
  const problems: string[] = [];
  if (e.JUDGE_MODE !== undefined) {
    problems.push("JUDGE_MODE must not be set in production");
  }
  if (typeof e.JUDGE_CHAIN === "string" && e.JUDGE_CHAIN.includes("fixture")) {
    problems.push(
      "JUDGE_CHAIN must not name the offline provider in production",
    );
  }
  const seed = e.SESSION_SALT_SEED;
  if (
    typeof seed !== "string" ||
    seed.length < MIN_SEED_LENGTH ||
    seed === DEV_SEED
  ) {
    problems.push(
      "SESSION_SALT_SEED is missing, too short or the known dev seed",
    );
  }
  const key = e.GROQ_API_KEY;
  if (typeof key !== "string" || key.length === 0) {
    problems.push("GROQ_API_KEY is missing or empty");
  }
  if (e.CONTENT_SOURCE !== "bundled") {
    problems.push("CONTENT_SOURCE must be bundled in production");
  }
  return problems;
}
