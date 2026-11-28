/**
 * Draft contract: configuration and secrets.
 * Secrets live only in Worker secrets (Phase 2) or in app/api/.dev.vars locally (gitignored).
 * They never appear in the repository, the browser bundle, logs or an agent's context.
 */

export interface WorkerEnv {
  // Bindings
  DB: unknown; // D1 database
  AI?: unknown; // Workers AI binding, Phase 2 onwards

  // Secrets
  GROQ_API_KEY?: string; // free-tier key; absent means the groq provider is skipped
  SESSION_SALT_SEED: string; // seed for the daily rotating session-hash salt

  // Configuration (strings in wrangler config, parsed at start-up)
  JUDGE_CHAIN: string; // e.g. "groq:<model>,workersAi:<model>"; "fixture" in tests
  JUDGE_PROMPT_VERSION: string; // "judge-v1"
  JUDGE_TIMEOUT_MS: string; // "2500" per provider
  JUDGE_TOTAL_TIMEOUT_MS: string; // "4000"
  JUDGE_CONFIDENCE_MIN: string; // "0.6"
  JUDGE_HALL_CONFIDENCE_MIN: string; // "0.8"
  JUDGE_UNLISTED_MAX_TIER: string; // "emergent"
  DAILY_JUDGE_BUDGET: string; // "1500"
  MAX_ANSWER_LENGTH: string; // "60"
  NO_SIGNAL_ATTEMPTS: string; // "3"
  RATE_LIMIT_SESSION_PER_MIN: string; // "20"
  RATE_LIMIT_IP_PER_MIN: string; // "60"
  RARITY_MIN_SAMPLES: string; // "200"
  DAY_GRACE_MINUTES: string; // "10"
  RESET_UTC_OFFSET_MINUTES: string; // "0" (00:00 UTC, provisional)
  SUBMISSION_RETENTION_DAYS: string; // "30" (proposed)
  CONTENT_SOURCE: "bundled" | "d1"; // "bundled" in Phase 1
}

/** Content tools and eval runner read these from the environment of the owner's shell or a gitignored file in app/tools. */
export interface ToolsEnv {
  GROQ_API_KEY?: string;
  CONTENT_MODEL_CHAIN: string; // models for generate and verify
  EVAL_JUDGE_CHAIN: string; // chain under test
  EVAL_THROTTLE_MS: string; // delay between calls to respect free limits
}
