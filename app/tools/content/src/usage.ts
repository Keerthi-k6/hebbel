import { readFileSync } from "node:fs";
import { dirs, writeJsonInside } from "./paths.ts";
import {
  type CompleteResult,
  DAILY_TOKEN_LIMITS,
  MODEL_CALL_TOKENS_ESTIMATE,
  type ModelProvider,
  type ModelRequest,
  modelForTask,
  type ProviderRateLimit,
  RECHECK_MAX_COMPLETION_TOKENS,
  TruncatedError,
} from "./provider.ts";

/**
 * The local usage tracker (D-116). One git-ignored file, content/staging/
 * usage.json, records the tokens each model call used, per model per UTC day,
 * updated as calls return. Before a call that would cross the model's daily
 * limit the run stops with the resume time (the next UTC midnight) — the same
 * honest-stop shape as the P2-15 budget stops, never a mid-call 429. The file
 * sits under content/staging/, which .gitignore already excludes, so it is
 * never committed.
 *
 * Since P2-46 the tracker also keeps the provider's own truth: when a daily
 * 429 names the limit and the used tokens, the running count is set to the
 * provider's used value and the limit to the provider's limit, so the local
 * estimate can never drift far from what the provider will enforce.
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
  /**
   * The correction the provider's own 429 applied (P2-46): the provider's
   * used value minus the local calls' sum at that moment. The total is the
   * calls' sum plus this adjustment, so calls recorded after the
   * reconciliation add on top of the provider's number.
   */
  providerAdjustment?: number;
  /**
   * The calls made today, as the provider counted them (P2-53). Present only
   * once an RPD 429 reconciled the count; it is the calls' number plus
   * providerRequestAdjustment, so calls after the reconciliation add on top.
   */
  requests?: number;
  /** The provider's used requests minus the local calls at that moment. */
  providerRequestAdjustment?: number;
}

export interface UsageFile {
  days: Record<string, Record<string, UsageModelDay>>;
  /** The limits the provider itself named, overriding DAILY_TOKEN_LIMITS. */
  limits?: Record<string, number>;
  /**
   * The requests-per-day limits the provider named (P2-53). Kept beside, never
   * inside, the token limits: a request count is not a token count.
   */
  requestLimits?: Record<string, number>;
}

/**
 * A stored token limit below this is not a real tokens-per-day limit (P2-53, an
 * estimate): the old tracker wrote a requests-per-day number (100) into the
 * token limits, and a 100-token budget blocks every call. Nothing the provider
 * sells for these models is this small, so loading ignores such an entry.
 */
export const TOKEN_LIMIT_FLOOR = 1000;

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
      let sum = 0;
      for (const c of record.calls) {
        if (!isObj(c) || typeof c.at !== "string") continue;
        const tokens = typeof c.totalTokens === "number" ? c.totalTokens : 0;
        calls.push({ at: c.at, totalTokens: tokens });
        sum += tokens;
      }
      // The provider's correction (P2-46) rides on top of the calls' sum, so
      // calls recorded after the reconciliation keep adding to its number.
      const adjustment =
        typeof record.providerAdjustment === "number"
          ? record.providerAdjustment
          : 0;
      const requestAdjustment =
        typeof record.providerRequestAdjustment === "number"
          ? record.providerRequestAdjustment
          : null;
      entry[model] = {
        totalTokens: sum + adjustment,
        calls,
        ...(adjustment !== 0 ? { providerAdjustment: adjustment } : {}),
        ...(requestAdjustment !== null
          ? {
              requests: calls.length + requestAdjustment,
              providerRequestAdjustment: requestAdjustment,
            }
          : {}),
      };
    }
    days[day] = entry;
  }
  const limits: Record<string, number> = {};
  if (isObj(raw.limits)) {
    for (const [model, value] of Object.entries(raw.limits)) {
      if (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= TOKEN_LIMIT_FLOOR
      )
        limits[model] = value;
    }
  }
  const requestLimits: Record<string, number> = {};
  if (isObj(raw.requestLimits)) {
    for (const [model, value] of Object.entries(raw.requestLimits)) {
      if (typeof value === "number" && Number.isFinite(value) && value > 0)
        requestLimits[model] = value;
    }
  }
  return {
    days,
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(Object.keys(requestLimits).length > 0 ? { requestLimits } : {}),
  };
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

/**
 * The resume time for a daily stop (P2-53): the provider's retry-after when it
 * gave one and it is still ahead, else the next UTC midnight. Never a time
 * that has already passed, and never more than one UTC day away — a reset
 * that far out has already happened by the time it would be reached.
 */
export function dailyResumeAt(at: Date, retryAfterMs?: number | null): Date {
  const midnight = nextUtcMidnight(at);
  const latest = new Date(at.getTime() + 24 * 3_600_000);
  if (typeof retryAfterMs !== "number" || !(retryAfterMs > 0)) return midnight;
  const given = new Date(at.getTime() + retryAfterMs);
  return given.getTime() > latest.getTime() ? latest : given;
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
  if (record.requests !== undefined) record.requests += 1;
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
 * The daily limit in force for a model (P2-46): the limit the provider itself
 * named on a daily 429 when it has, else the table's estimate. Undefined when
 * the model has no entry anywhere, so it is never stopped locally.
 */
export function limitFor(root: string, model: string): number | undefined {
  const override = loadUsage(root).limits?.[model];
  return typeof override === "number" ? override : DAILY_TOKEN_LIMITS[model];
}

/** The calls a model has made on the given UTC day (P2-53, requests). */
export function requestsOn(
  root: string,
  model: string,
  dayKey: string,
): number {
  const record = loadUsage(root).days[dayKey]?.[model];
  return record === undefined ? 0 : (record.requests ?? record.calls.length);
}

/** The requests-per-day limit the provider named for a model, if it has. */
export const requestLimitFor = (
  root: string,
  model: string,
): number | undefined => loadUsage(root).requestLimits?.[model];

/**
 * Reconciles the tracker with the provider's own numbers (P2-46): the
 * provider's numbers win, so the running count is set to the provider's used
 * value and the limit to the provider's limit. The used value covers
 * everything the provider counted against the key today — including any calls
 * the local tracker missed — so this corrects under-counting in one step.
 *
 * A requests-per-day reply (P2-53) reconciles the request count and the
 * request limit only; it never touches the token limit or the token total.
 */
export function reconcileProviderTruth(
  root: string,
  model: string,
  at: Date,
  rate: ProviderRateLimit,
): void {
  const usage = loadUsage(root);
  const dayKey = utcDayKey(at);
  const day = usage.days[dayKey] ?? {};
  usage.days[dayKey] = day;
  const record = day[model] ?? { totalTokens: 0, calls: [] };
  day[model] = record;
  if (rate.unit === "requests") {
    record.providerRequestAdjustment = rate.usedRequests - record.calls.length;
    record.requests = rate.usedRequests;
    usage.requestLimits = {
      ...(usage.requestLimits ?? {}),
      [model]: rate.limitRequests,
    };
  } else {
    const local = record.calls.reduce((sum, c) => sum + c.totalTokens, 0);
    record.providerAdjustment = rate.usedTokens - local;
    record.totalTokens = rate.usedTokens;
    usage.limits = { ...(usage.limits ?? {}), [model]: rate.limitTokens };
  }
  writeJsonInside(dirs(root).staging, usagePath(root), usage);
}

/** The unit a daily limit counts in (P2-53). */
export type UsageUnit = "tokens" | "requests";

/**
 * The pre-call stop (D-116). Thrown before the request is sent, so nothing is
 * half-done and no mid-call 429 ever appears; the message names the resume
 * time (the next UTC midnight) and says a rerun continues.
 */
export class UsageDailyLimitError extends Error {
  resumeAt: string;
  model: string;
  /** Which daily limit stopped the run (P2-53). */
  unit: UsageUnit;
  constructor(
    message: string,
    resumeAt: string,
    model: string,
    unit: UsageUnit = "tokens",
  ) {
    super(message);
    this.resumeAt = resumeAt;
    this.model = model;
    this.unit = unit;
  }
}

/**
 * The share of the daily limit at which the run stops early (P2-46, an
 * estimate): before a call, before a day and before a provider-limit wait,
 * the tracked usage is compared against this share of the limit, and the run
 * stops cleanly with the resume time once it crosses. The remaining headroom
 * absorbs the calls the local count can miss, so a surprise 429 never kills a
 * day mid-flight. The provider's own numbers, once reconciled, make the
 * estimate exact.
 */
export const DAILY_LIMIT_EARLY_STOP_FRACTION = 0.9;

const EARLY_STOP_PCT = Math.round(DAILY_LIMIT_EARLY_STOP_FRACTION * 100);

/**
 * Stops before a call that would cross the model's daily limit (D-116). The
 * next call is sized from `estimate`; the limit comes from the provider's own
 * 429 when it named one, else DAILY_TOKEN_LIMITS, and a model without an
 * entry is never stopped locally. The stop fires at the early-stop mark, not
 * at the limit itself, so the headroom absorbs under-counting.
 */
export function checkDailyLimit(
  root: string,
  model: string,
  at: Date,
  estimate: number,
): void {
  const usage = loadUsage(root);
  const dayKey = utcDayKey(at);
  const resumeAt = dailyResumeAt(at).toISOString();
  const limit = usage.limits?.[model] ?? DAILY_TOKEN_LIMITS[model];
  if (limit !== undefined) {
    const used = usage.days[dayKey]?.[model]?.totalTokens ?? 0;
    if (used + estimate > limit * DAILY_LIMIT_EARLY_STOP_FRACTION)
      throw new UsageDailyLimitError(
        `daily token limit for ${model}: about ${used} of ${limit} tokens are used today (tracked locally, an estimate) and the next call is estimated at ${estimate}, so the run stops before the call at the ${EARLY_STOP_PCT}% early-stop mark instead of risking a mid-step 429 at the provider. Resume at ${resumeAt} (the next UTC midnight); a rerun of the same command continues where it stopped.`,
        resumeAt,
        model,
        "tokens",
      );
  }
  const requestLimit = usage.requestLimits?.[model];
  if (requestLimit !== undefined) {
    const record = usage.days[dayKey]?.[model];
    const made = record === undefined ? 0 : requestsOf(record);
    if (made + 1 > requestLimit * DAILY_LIMIT_EARLY_STOP_FRACTION)
      throw new UsageDailyLimitError(
        `daily request limit for ${model}: about ${made} of ${requestLimit} requests are made today (tracked locally, an estimate), so the run stops before the call at the ${EARLY_STOP_PCT}% early-stop mark instead of risking a mid-step 429 at the provider. Resume at ${resumeAt} (the next UTC midnight); a rerun of the same command continues where it stopped.`,
        resumeAt,
        model,
        "requests",
      );
  }
}

/** The calls a model made in one day record: the provider's count when reconciled. */
const requestsOf = (record: UsageModelDay): number =>
  record.requests ?? record.calls.length;

/** A limited model whose tracked usage today crossed the early-stop mark. */
export interface EarlyStopInfo {
  model: string;
  used: number;
  limit: number;
  /** The unit used and limit count in (P2-53); tokens unless a request limit stopped it. */
  unit: UsageUnit;
  /** The next UTC midnight, the resume time for a daily limit. */
  resumeAt: string;
}

/**
 * The first limited model in `inUse` whose tracked usage today crossed the
 * early-stop mark (P2-46, an estimate), or null. The run and the fill check
 * this before each day — and the run before each provider-limit wait — so a
 * day is never started, and no wait is spent, on a budget that cannot finish
 * it. A model with both a token and a request limit stops on whichever passes
 * first, and the info names the unit (P2-53).
 *
 * Since the 2026-12-23 recheck swap the sweep is scoped to the models the
 * command will actually call (D-116): a recheck fallback whose quota is spent
 * must not stop a run whose primary has a full budget, because the fallback
 * is only reached on a permanent provider rejection, never on a rate limit —
 * the sweep over every limited model stopped the run before the first call.
 * `inUse` defaults to every limited model, the old behaviour, for callers
 * that genuinely want the broad sweep.
 */
export function earlyStopModel(
  root: string,
  at: Date,
  inUse?: ReadonlySet<string>,
): EarlyStopInfo | null {
  const dayKey = utcDayKey(at);
  const usage = loadUsage(root);
  const resumeAt = dailyResumeAt(at).toISOString();
  const all = new Set([
    ...Object.keys(DAILY_TOKEN_LIMITS),
    ...Object.keys(usage.requestLimits ?? {}),
  ]);
  const models =
    inUse === undefined ? all : new Set([...all].filter((m) => inUse.has(m)));
  for (const model of models) {
    const limit = usage.limits?.[model] ?? DAILY_TOKEN_LIMITS[model];
    const record = usage.days[dayKey]?.[model];
    if (limit !== undefined) {
      const used = record?.totalTokens ?? 0;
      if (used >= limit * DAILY_LIMIT_EARLY_STOP_FRACTION)
        return { model, used, limit, unit: "tokens", resumeAt };
    }
    const requestLimit = usage.requestLimits?.[model];
    if (requestLimit !== undefined) {
      const made = record === undefined ? 0 : requestsOf(record);
      if (made >= requestLimit * DAILY_LIMIT_EARLY_STOP_FRACTION)
        return {
          model,
          used: made,
          limit: requestLimit,
          unit: "requests",
          resumeAt,
        };
    }
  }
  return null;
}

/** The honest-stop message for an early stop (P2-46): the numbers and the resume time. */
export const earlyStopReason = (early: EarlyStopInfo): string =>
  `the daily ${early.unit === "requests" ? "request" : "token"} estimate for ${early.model} is about ${early.used} of ${early.limit} ${early.unit} today (tracked locally, an estimate), past the ${EARLY_STOP_PCT}% early-stop mark, so the run stops here instead of risking a mid-day 429 at the provider. Resume at ${early.resumeAt} (the next UTC midnight).`;

/** The one next step for an early stop: rerun after the resume time. */
export const earlyStopNextStep = (resumeAt: string): string =>
  `rerun the same command after ${resumeAt} — it skips the passing days and continues`;

/**
 * Wraps a provider so every call is counted in the tracker file and guarded by
 * checkDailyLimit first (D-116). The pre-call estimate is the model's last
 * recorded call size, or the role's per-call estimate before the first number
 * arrives; the recorded model is the one the reply names, so a fallback switch
 * is counted against the model that actually ran.
 *
 * Since P2-46 the recording path is per HTTP attempt when the inner provider
 * reports attempts (the Groq providers do): retries within a call, attempts
 * that fail parsing or truncation after the tokens were spent, and the
 * provider's own daily rate-limit numbers all reach the tracker. A provider
 * without per-attempt reporting (small fakes) records the returned call only,
 * plus the usage a truncation error carries.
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
  const perAttempt = typeof inner.onAttempt === "function";
  if (perAttempt) {
    inner.onAttempt?.(({ model, usage, providerRate }) => {
      // The provider's numbers win (P2-46): reconcile before the attempt's
      // own tokens are added, so a retried call after a daily 429 lands on
      // top of the provider's used value.
      // A requests-per-day reply (P2-53) is the exception: the rejected
      // attempt is itself a call, so it is recorded first and the provider's
      // used count then wins over the total.
      const requestRate = providerRate?.unit === "requests";
      if (providerRate !== null && !requestRate)
        reconcileProviderTruth(root, model, now(), providerRate);
      if (usage !== null) lastTokens.set(model, usage.totalTokens);
      recordCall(root, model, now(), usage?.totalTokens ?? 0);
      if (providerRate !== null && requestRate)
        reconcileProviderTruth(root, model, now(), providerRate);
    });
  }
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
    let res: CompleteResult;
    try {
      res = inner.completeWithInfo
        ? await inner.completeWithInfo(req)
        : {
            model: inner.name,
            finishReason: null,
            usage: null,
            text: await inner.complete(req),
          };
    } catch (e) {
      // An attempt that threw after the response arrived spent its tokens (a
      // truncated reply, a missing text field). When the inner provider does
      // not report attempts, the usage the error carries is recorded here.
      if (!perAttempt && e instanceof TruncatedError) {
        lastModel.set(req.task, e.info.model);
        if (e.info.usage !== null)
          lastTokens.set(e.info.model, e.info.usage.totalTokens);
        recordCall(root, e.info.model, now(), e.info.usage?.totalTokens ?? 0);
      }
      throw e;
    }
    const actual = res.model || model;
    lastModel.set(req.task, actual);
    if (res.usage !== null) lastTokens.set(actual, res.usage.totalTokens);
    if (!perAttempt)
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
 * daily limit — the provider's own limit when it named one (P2-46), else the
 * table's estimate. Both numbers are estimates.
 */
export function usageLine(root: string, at: Date): string {
  const day = utcDayKey(at);
  const usage = loadUsage(root);
  const dayRecord = usage.days[day] ?? {};
  const models = new Set([
    ...Object.keys(DAILY_TOKEN_LIMITS),
    ...Object.keys(usage.requestLimits ?? {}),
  ]);
  const parts = [...models].map((model) => {
    const pieces: string[] = [];
    const limit = usage.limits?.[model] ?? DAILY_TOKEN_LIMITS[model];
    if (limit !== undefined) {
      const used = dayRecord[model]?.totalTokens ?? 0;
      pieces.push(`about ${used} of ${limit} tokens today (estimate)`);
    }
    const requestLimit = usage.requestLimits?.[model];
    if (requestLimit !== undefined) {
      const record = dayRecord[model];
      const made = record === undefined ? 0 : requestsOf(record);
      pieces.push(`about ${made} of ${requestLimit} requests today (estimate)`);
    }
    return `${model}: ${pieces.join(", ")}`;
  });
  return `usage ${day} — ${parts.join("; ")}`;
}
