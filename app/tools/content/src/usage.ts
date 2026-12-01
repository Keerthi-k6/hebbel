import { readFileSync } from "node:fs";
import { dirs, writeJsonInside } from "./paths.ts";
import {
  type CompleteResult,
  DAILY_TOKEN_LIMITS,
  MODEL_CALL_TOKENS_ESTIMATE,
  type ModelProvider,
  type ModelRequest,
  modelForTask,
  RECHECK_MAX_COMPLETION_TOKENS,
} from "./provider.ts";

/**
 * The local usage tracker (D-116). One git-ignored file, content/staging/
 * usage.json, records the tokens each model call used, per model per UTC day,
 * updated as calls return. Before a call that would cross the model's daily
 * limit the run stops with the resume time (the next UTC midnight) — the same
 * honest-stop shape as the P2-15 budget stops, never a mid-call 429. The file
 * sits under content/staging/, which .gitignore already excludes, so it is
 * never committed.
 */

/** One model call: when it returned and how many total tokens it used. */
export interface UsageCall {
  at: string;
  totalTokens: number;
}

/** One model's record for one UTC day: the total and the calls behind it. */
export interface UsageModelDay {
  totalTokens: number;
  calls: UsageCall[];
}

export interface UsageFile {
  days: Record<string, Record<string, UsageModelDay>>;
}

export const usagePath = (root: string): string =>
  `${dirs(root).staging}/usage.json`;

const emptyUsage = (): UsageFile => ({ days: {} });

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Reads the tracker file. A missing or malformed file counts as empty: the
 * tracker must never block a run because its own file is broken, and the
 * provider's own 429 still stops the run if the local numbers are lost.
 */
export function loadUsage(root: string): UsageFile {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(usagePath(root), "utf8"));
  } catch {
    return emptyUsage();
  }
  if (!isObj(raw) || !isObj(raw.days)) return emptyUsage();
  const days: UsageFile["days"] = {};
  for (const [day, models] of Object.entries(raw.days)) {
    if (!isObj(models)) continue;
    const entry: Record<string, UsageModelDay> = {};
    for (const [model, record] of Object.entries(models)) {
      if (!isObj(record) || !Array.isArray(record.calls)) continue;
      const calls: UsageCall[] = [];
      let total = 0;
      for (const c of record.calls) {
        if (!isObj(c) || typeof c.at !== "string") continue;
        const tokens = typeof c.totalTokens === "number" ? c.totalTokens : 0;
        calls.push({ at: c.at, totalTokens: tokens });
        total += tokens;
      }
      entry[model] = { totalTokens: total, calls };
    }
    days[day] = entry;
  }
  return { days };
}

/** The UTC day key (YYYY-MM-DD) of a point in time. */
export const utcDayKey = (at: Date): string => at.toISOString().slice(0, 10);

/** The next UTC midnight after `at`, as a Date (the resume time, D-116). */
export function nextUtcMidnight(at: Date): Date {
  const d = new Date(at.getTime());
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/** Adds one returned call to the tracker file and writes it back. */
export function recordCall(
  root: string,
  model: string,
  at: Date,
  totalTokens: number,
): void {
  const usage = loadUsage(root);
  const dayKey = utcDayKey(at);
  const day = usage.days[dayKey] ?? {};
  usage.days[dayKey] = day;
  const record = day[model] ?? { totalTokens: 0, calls: [] };
  day[model] = record;
  record.calls.push({ at: at.toISOString(), totalTokens });
  record.totalTokens += totalTokens;
  writeJsonInside(dirs(root).staging, usagePath(root), usage);
}

/** The tokens a model has used on the given UTC day, from the tracker file. */
export function usedTokensOn(
  root: string,
  model: string,
  dayKey: string,
): number {
  return loadUsage(root).days[dayKey]?.[model]?.totalTokens ?? 0;
}

/**
 * The pre-call stop (D-116). Thrown before the request is sent, so nothing is
 * half-done and no mid-call 429 ever appears; the message names the resume
 * time (the next UTC midnight) and says a rerun continues.
 */
export class UsageDailyLimitError extends Error {
  resumeAt: string;
  model: string;
  constructor(message: string, resumeAt: string, model: string) {
    super(message);
    this.resumeAt = resumeAt;
    this.model = model;
  }
}

/**
 * Stops before a call that would cross the model's daily limit (D-116). The
 * next call is sized from `estimate`; the limit comes from DAILY_TOKEN_LIMITS
 * and a model without an entry is never stopped locally.
 */
export function checkDailyLimit(
  root: string,
  model: string,
  at: Date,
  estimate: number,
): void {
  const limit = DAILY_TOKEN_LIMITS[model];
  if (limit === undefined) return;
  const used = usedTokensOn(root, model, utcDayKey(at));
  if (used + estimate <= limit) return;
  const resumeAt = nextUtcMidnight(at).toISOString();
  throw new UsageDailyLimitError(
    `daily token limit for ${model}: about ${used} of ${limit} tokens are used today (tracked locally, an estimate) and the next call is estimated at ${estimate}, so the run stops before the call instead of failing mid-step at the provider. Resume at ${resumeAt} (the next UTC midnight); a rerun of the same command continues where it stopped.`,
    resumeAt,
    model,
  );
}

/**
 * Wraps a provider so every call is counted in the tracker file and guarded by
 * checkDailyLimit first (D-116). The pre-call estimate is the model's last
 * recorded call size, or the role's per-call estimate before the first number
 * arrives; the recorded model is the one the reply names, so a fallback switch
 * is counted against the model that actually ran.
 */
export function trackingProvider(
  inner: ModelProvider,
  root: string,
  now: () => Date = () => new Date(),
): ModelProvider {
  /** Last actual usage per model, for the next call's estimate. */
  const lastTokens = new Map<string, number>();
  /** Last model each task actually reached (the fallback chain can switch). */
  const lastModel = new Map<ModelRequest["task"], string>();
  const run = async (req: ModelRequest): Promise<CompleteResult> => {
    const model = lastModel.get(req.task) ?? modelForTask(req.task);
    checkDailyLimit(
      root,
      model,
      now(),
      lastTokens.get(model) ??
        (req.task === "recheck"
          ? RECHECK_MAX_COMPLETION_TOKENS
          : MODEL_CALL_TOKENS_ESTIMATE),
    );
    const res: CompleteResult = inner.completeWithInfo
      ? await inner.completeWithInfo(req)
      : {
          model: inner.name,
          finishReason: null,
          usage: null,
          text: await inner.complete(req),
        };
    const actual = res.model || model;
    lastModel.set(req.task, actual);
    if (res.usage !== null) lastTokens.set(actual, res.usage.totalTokens);
    recordCall(root, actual, now(), res.usage?.totalTokens ?? 0);
    return res;
  };
  return {
    name: inner.name,
    complete: async (req) => (await run(req)).text,
    completeWithInfo: run,
  };
}

/**
 * The one-line budget estimate printed at the start of a fill run and before
 * each day (D-116): per limited model, the tracked tokens today against the
 * daily limit. Both numbers are estimates.
 */
export function usageLine(root: string, at: Date): string {
  const day = utcDayKey(at);
  const usage = loadUsage(root).days[day] ?? {};
  const parts = Object.entries(DAILY_TOKEN_LIMITS).map(([model, limit]) => {
    const used = usage[model]?.totalTokens ?? 0;
    return `${model}: about ${used} of ${limit} tokens today (estimate)`;
  });
  return `usage ${day} — ${parts.join("; ")}`;
}
