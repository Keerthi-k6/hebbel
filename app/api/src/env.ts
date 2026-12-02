import {
  parseWorkerConfig,
  policyFromConfig,
  type WorkerConfig,
  type WorkerEnv,
} from "@hebbel/contracts";

/** What the Worker receives: the frozen env shape with the D1 binding typed. */
export type ApiEnv = Omit<WorkerEnv, "DB" | "AI"> & {
  DB: D1Database;
  AI?: unknown;
};

export interface ApiConfig {
  config: WorkerConfig;
  policy: ReturnType<typeof policyFromConfig>;
}

const parsed = new WeakMap<object, ApiConfig>();

/**
 * Parses and validates the env once per env object (once per isolate in the Worker).
 * Throws when the config is invalid. The error text names fields, never values.
 */
export function readConfig(env: ApiEnv): ApiConfig {
  const hit = parsed.get(env);
  if (hit) return hit;
  const config = parseWorkerConfig(env);
  const value = { config, policy: policyFromConfig(config) };
  parsed.set(env, value);
  return value;
}
