import { z } from "zod";
import { TierIdSchema } from "./content";
import type { PolicyConfig } from "./scoring";

const int = (def: string) =>
  z
    .string()
    .default(def)
    .pipe(z.string().regex(/^-?\d+$/, "expected an integer"))
    .transform(Number);
const unit = (def: string) =>
  z
    .string()
    .default(def)
    .pipe(
      z
        .string()
        .regex(/^(0|1|0?\.\d+|1\.0+)$/, "expected a number from 0 to 1"),
    )
    .transform(Number);

/** Raw Worker environment: bindings, secrets and string settings. Parsed once at start-up. */
export const WorkerEnvSchema = z.object({
  DB: z.custom<unknown>(
    (v) => v !== undefined && v !== null,
    "DB binding missing",
  ),
  AI: z.unknown().optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  SESSION_SALT_SEED: z.string().min(1),
  JUDGE_CHAIN: z.string().min(1),
  JUDGE_PROMPT_VERSION: z.string().min(1).default("judge-v1"),
  JUDGE_TIMEOUT_MS: int("2500").pipe(z.number().positive()),
  JUDGE_TOTAL_TIMEOUT_MS: int("4000").pipe(z.number().positive()),
  JUDGE_CONFIDENCE_MIN: unit("0.6"),
  JUDGE_HALL_CONFIDENCE_MIN: unit("0.8"),
  JUDGE_UNLISTED_MAX_TIER: TierIdSchema.default("emergent"),
  DAILY_JUDGE_BUDGET: int("1500").pipe(z.number().nonnegative()),
  MAX_ANSWER_LENGTH: int("60").pipe(z.number().positive()),
  NO_SIGNAL_ATTEMPTS: int("3").pipe(z.number().min(1).max(3)),
  RATE_LIMIT_SESSION_PER_MIN: int("20").pipe(z.number().positive()),
  RATE_LIMIT_IP_PER_MIN: int("60").pipe(z.number().positive()),
  RARITY_MIN_SAMPLES: int("200").pipe(z.number().nonnegative()),
  DAY_GRACE_MINUTES: int("10").pipe(z.number().nonnegative()),
  RESET_UTC_OFFSET_MINUTES: int("0").pipe(z.number().min(-720).max(840)),
  SUBMISSION_RETENTION_DAYS: int("30").pipe(z.number().positive()),
  CONTENT_SOURCE: z.enum(["bundled", "d1"]).default("bundled"),
  /** Accounts, sync and leagues. "0" is off and is the default; "1" turns them on (ADR-013). */
  ACCOUNTS_ENABLED: z.enum(["0", "1"]).default("0"),
});
/** Raw environment as the Worker receives it (strings). */
export type WorkerEnv = z.input<typeof WorkerEnvSchema>;
/** Parsed configuration (numbers, defaults applied). */
export type WorkerConfig = z.output<typeof WorkerEnvSchema>;

export function parseWorkerConfig(env: unknown): WorkerConfig {
  return WorkerEnvSchema.parse(env);
}

/** The scoring policy implied by a parsed config. Fuzzy distances are fixed (0, 1, 2). */
export function policyFromConfig(c: WorkerConfig): PolicyConfig {
  return {
    confidenceMin: c.JUDGE_CONFIDENCE_MIN,
    hallConfidenceMin: c.JUDGE_HALL_CONFIDENCE_MIN,
    unlistedMaxTier: c.JUDGE_UNLISTED_MAX_TIER,
    fuzzyMaxDistance: { short: 0, medium: 1, long: 2 },
    maxAnswerLength: c.MAX_ANSWER_LENGTH,
  };
}

/** Content tools and the eval runner. Read from the owner's shell or a gitignored file in app/tools. */
export const ToolsEnvSchema = z.object({
  GROQ_API_KEY: z.string().min(1).optional(),
  CONTENT_MODEL_CHAIN: z.string().min(1),
  EVAL_JUDGE_CHAIN: z.string().min(1),
  EVAL_THROTTLE_MS: int("0").pipe(z.number().nonnegative()),
});
/** Raw tools environment (strings). */
export type ToolsEnv = z.input<typeof ToolsEnvSchema>;
/** Parsed tools configuration. */
export type ToolsConfig = z.output<typeof ToolsEnvSchema>;

export function parseToolsConfig(env: unknown): ToolsConfig {
  return ToolsEnvSchema.parse(env);
}
