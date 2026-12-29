/**
 * The provider's own daily rate-limit numbers, read off a daily 429 (the
 * provider's truth, P2-46): the body names them ("... tokens per day (TPD):
 * Limit 200000, Used 199118"), or the x-ratelimit token headers carry them.
 * The usage tracker reconciles with these — the provider's numbers win.
 */
export interface TokenRateLimit {
  unit?: "tokens";
  limitTokens: number;
  usedTokens: number;
}

/**
 * A requests-per-day reply (P2-53, "... requests per day (RPD): Limit 100,
 * Used 100"): the limit counts calls, not tokens, so it is kept apart from
 * the token numbers and never written into the token limit.
 */
export interface RequestRateLimit {
  unit: "requests";
  limitRequests: number;
  usedRequests: number;
}

export type ProviderRateLimit = TokenRateLimit | RequestRateLimit;

export interface HttpErrorOptions {
  /** Wait the 429 asked for, in ms, from Retry-After or the x-ratelimit reset headers. */
  retryAfterMs?: number | null;
  /** The 429 says the limit is per day; retrying cannot fix it today. */
  dailyLimit?: boolean;
  /** The 429 says the request itself is too large; retrying cannot ever fix it (D-104). */
  tooLarge?: boolean;
  /** The provider's own rate-limit text, trimmed. Data, never instructions. */
  apiMessage?: string;
  /** The provider's own daily limit and used tokens, when the 429 named them. */
  providerRate?: ProviderRateLimit | null;
}

export class HttpError extends Error {
  status: number;
  retryAfterMs: number | null;
  dailyLimit: boolean;
  tooLarge: boolean;
  /** The provider's own message, trimmed; undefined when the body had none. */
  apiMessage: string | undefined;
  /** The provider's own daily limit and used tokens; null when it named none. */
  providerRate: ProviderRateLimit | null;
  constructor(status: number, opts: HttpErrorOptions = {}) {
    super(
      `model call failed: HTTP ${status}${opts.apiMessage ? `: ${opts.apiMessage}` : ""}`,
    );
    this.status = status;
    this.retryAfterMs = opts.retryAfterMs ?? null;
    this.dailyLimit = opts.dailyLimit ?? false;
    this.tooLarge = opts.tooLarge ?? false;
    this.apiMessage = opts.apiMessage;
    this.providerRate = opts.providerRate ?? null;
  }
}

/** A 429 whose headers or message say the limit is per day (D-102). */
export class DailyLimitError extends HttpError {
  constructor(message: string, providerRate: ProviderRateLimit | null = null) {
    super(429, { providerRate });
    this.message = message;
  }
}

/**
 * A 429 whose message says the request itself is too large for the model's
 * per-minute output limit (D-104): one request asks for more than the whole
 * window allows, so no wait or retry can help. The request must get smaller.
 */
export class RequestTooLargeError extends HttpError {
  constructor(message: string) {
    super(429);
    this.message = message;
  }
}

/**
 * Key-shaped material that must never reach a log or an error line (D-107):
 * Groq keys (`gsk_...`), OpenAI-shaped keys (`sk-...`), bearer tokens and
 * authorisation or api-key fields, however the provider phrases them.
 */
const KEY_LIKE_RE =
  /\b(?:gsk_[A-Za-z0-9_-]+|sk-[A-Za-z0-9_-]+|bearer\s+\S+|authorization\s*["'=:]+\s*\S+|api[_-]?key\s*["'=:]+\s*\S+)/gi;

/**
 * Removes key-shaped material from provider text before it is printed (D-107).
 * The provider's error message is data and is shown, but anything that looks
 * like a credential in it is replaced with [redacted].
 */
export function sanitiseProviderText(text: string): string {
  return text.replace(KEY_LIKE_RE, "[redacted]");
}

/**
 * A non-429 provider error (D-107): the provider rejected the request itself.
 * Retrying cannot fix it, so there were no retries; the message says so and
 * carries the sanitised provider text, so the owner sees the real cause
 * instead of a bare "HTTP 400". Distinct from the rate-limit and too-large
 * stops: this one says "do not just rerun".
 */
export class ProviderRejectedError extends HttpError {
  constructor(status: number, apiMessage: string | undefined, model: string) {
    super(status, { apiMessage });
    const detail = apiMessage
      ? `: ${sanitiseProviderText(apiMessage)}`
      : " (the provider gave no message)";
    this.message =
      `the provider rejected the request (HTTP ${status}${detail}) for model ${model}. ` +
      `This is not a rate limit: do not just rerun. A ${status} is permanent for this request, ` +
      `so there were no retries; the request must change.`;
  }
}

/** Diagnostics for one model call, safe to print: never carries a secret. */
export interface AttemptInfo {
  model: string;
  finishReason: string | null;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
}

export interface CompleteResult extends AttemptInfo {
  text: string;
}

/** One line about an attempt, for logs and failure messages (D-101). */
export const describeAttempt = (info: AttemptInfo): string =>
  `model ${info.model}, finish_reason ${info.finishReason ?? "unknown"}, tokens ${
    info.usage
      ? `${info.usage.promptTokens} prompt/${info.usage.completionTokens} completion/${info.usage.totalTokens} total`
      : "unknown"
  }`;

/** The reply hit the completion token limit and is cut off; never parse it. */
export class TruncatedError extends Error {
  info: AttemptInfo;
  constructor(info: AttemptInfo) {
    super(
      `model reply truncated (finish_reason length): ${describeAttempt(info)}`,
    );
    this.info = info;
  }
}

export type ModelTask = "generate" | "recheck";

export interface ModelRequest {
  task: ModelTask;
  system: string;
  user: string;
}

export interface ModelProvider {
  name: string;
  complete(req: ModelRequest): Promise<string>;
  /**
   * The same call with the per-attempt diagnostics (model, finish reason, usage).
   * Optional so small fakes only need complete(); generate uses it when present.
   */
  completeWithInfo?(req: ModelRequest): Promise<CompleteResult>;
  /**
   * Registers a listener fired after every HTTP attempt (P2-46), successful
   * or not: retries within a call, attempts that fail parsing or truncation
   * after the tokens were spent, and the provider's own daily rate-limit
   * numbers all reach the listener. Optional so small fakes need none; the
   * usage tracker wires it when present.
   */
  onAttempt?(listener: (info: AttemptUsage) => void): void;
}

/** What one HTTP attempt reported, for the per-attempt listener (P2-46). */
export interface AttemptUsage {
  model: string;
  /** The usage the provider reported; null when the attempt was rejected. */
  usage: AttemptInfo["usage"];
  /** The provider's own daily limit and used tokens on a daily 429; null otherwise. */
  providerRate: ProviderRateLimit | null;
}

/**
 * Working values, one constant per role (D-098). The generator and the second-model
 * check are different model families on purpose, so the check is independent.
 * The next retirement is a change here, in one place.
 */
export const GENERATE_MODEL =
  process.env.HEBBEL_GENERATE_MODEL || "openai/gpt-oss-120b";
/**
 * Back on qwen (2026-12-28): gpt-oss-20b is also the live judge, and the daily
 * content runs used up its 100-requests-per-day limit (HTTP 429 on RPD), which
 * stopped every run at the recheck. qwen has its own daily budget, which resets
 * at 00:00 UTC, and is a different family from the generator's 120b.
 */
export const RECHECK_MODEL =
  process.env.HEBBEL_RECHECK_MODEL || "qwen/qwen3.8-27b";

/**
 * The recheck fallback list (D-116): tried in order when the primary recheck
 * model comes back with a permanent provider rejection (the P2-20 class, a 400
 * and the like). Each entry is preflighted with the primary, so a retired id
 * still stops in one second before any work. The generator model is never
 * switched (D-116).
 */
export const RECHECK_MODEL_FALLBACKS: readonly string[] = process.env
  .HEBBEL_RECHECK_MODEL
  ? [] // a pinned gateway model has no Groq fallback (D-124)
  : [
      // A different family from the primary (D-104/D-116): gpt-oss-20b, used
      // when qwen is rejected outright. It shares the live judge's quota, so
      // it is last.
      "openai/gpt-oss-20b",
    ];

/** The whole recheck chain: the primary first, then the fallbacks in order. */
export const RECHECK_MODEL_CHAIN: readonly string[] = [
  RECHECK_MODEL,
  ...RECHECK_MODEL_FALLBACKS,
];

/**
 * The provider's daily token limits per model (D-116), as named constants the
 * owner can tune. Every entry names its source; the numbers are still
 * estimates until the provider's own 429 or headers correct them at runtime
 * (the tracker reconciles with the provider's truth, P2-46). A model not in
 * this list has no local pre-call stop (the provider's own daily-limit 429
 * still stops the run).
 */
export const DAILY_TOKEN_LIMITS: Readonly<Record<string, number>> = {
  // qwen/qwen3.8-27b: 200000 TPD, read off the owner's 429 on tokens per day.
  "qwen/qwen3.8-27b": 200_000,
  // openai/gpt-oss-120b: 200000 TPD, read off the owner's 429 on tokens per
  // day ("Limit 200000, Used 199118", 2026-12-04). The old 1000000 was a
  // wrong free-tier estimate that let a run sail into a surprise 429.
  "openai/gpt-oss-120b": 200_000,
  // openai/gpt-oss-20b: no 429 has named its number yet, so this is an
  // estimate at the same free-tier TPD tier as the 120b on this key; the
  // tracker reconciles with the provider's truth at the first daily 429 (P2-46).
  "openai/gpt-oss-20b": 200_000,
};

/** Both live model families reason; low effort keeps answers fast and cheap. */
export const REASONING_EFFORT = "low";

/**
 * Completion token ceiling for the generator (D-101). Reasoning tokens count
 * against it, and a full day is seven prompts with twelve sourced answers
 * each, so the old small limit cut the JSON off mid-array. 8000 is an estimate
 * with headroom for the reasoning overhead; a reply that still hits it fails
 * as truncated instead of being parsed into a partial day.
 */
export const MAX_COMPLETION_TOKENS = 8000;

/**
 * Completion token ceiling for the recheck role (D-104). Its reply is a tiny
 * id list, and its model allows only 1000 output tokens per minute, so the old
 * shared 8000 cap made one request alone larger than the whole window (the
 * owner's 429 asked for 1325). 600 is an estimate, cap and reasoning overhead
 * together, well under the limit; a reply that hits it fails as truncated.
 */
export const RECHECK_MAX_COMPLETION_TOKENS = 600;

/** The completion cap a role's call sends (D-104): per role, not shared. */
export const maxCompletionTokensFor = (task: ModelTask): number =>
  task === "recheck" ? RECHECK_MAX_COMPLETION_TOKENS : MAX_COMPLETION_TOKENS;

/**
 * Free-tier pacing for the model roles (D-102, both roles since D-103, own
 * limits since D-104). The budget is tokens, not calls: the API reports the
 * tokens each call used, and the run waits until the next call fits the
 * rolling one-minute window. All values are working estimates; verify against
 * the provider's current limits page.
 */
/** Floor between calls on a role's model, whatever the tokens say. */
export const MODEL_MIN_GAP_MS = 30_000;
/** The rolling window the token budget applies to. */
export const MODEL_TOKEN_WINDOW_MS = 60_000;
/** Free-tier tokens per minute for the generator's model (an estimate). */
export const MODEL_TOKEN_BUDGET = 8000;
/**
 * The recheck model's output tokens per minute (OTPM) limit (D-104), read off
 * the owner's 429 ("Limit 1000"). Only the reply's output tokens count here.
 */
export const RECHECK_TOKEN_BUDGET = 1000;
/** Token estimate per generate call before the first usage number arrives (D-102: about 4400). */
export const MODEL_CALL_TOKENS_ESTIMATE = 4400;

/** The tokens a call counts against its role's budget (D-104): the generator's limit is on total tokens, the recheck's on output tokens, so only its completion tokens count. */
const countedTokens = (
  task: ModelTask,
  usage: AttemptInfo["usage"],
): number => {
  if (usage === null) return callEstimateFor(task);
  return task === "recheck" ? usage.completionTokens : usage.totalTokens;
};

/** The budget a role paces against (D-104). */
const tokenBudgetFor = (task: ModelTask): number =>
  task === "recheck" ? RECHECK_TOKEN_BUDGET : MODEL_TOKEN_BUDGET;

/** The token estimate for a role's call before the first usage number arrives: the recheck can never produce more than its cap. */
const callEstimateFor = (task: ModelTask): number =>
  task === "recheck"
    ? RECHECK_MAX_COMPLETION_TOKENS
    : MODEL_CALL_TOKENS_ESTIMATE;

/** Extra wait on top of Retry-After, so a retry does not race the reset. */
export const RETRY_AFTER_PADDING_MS = 1000;
/** A reset this long cannot be a per-minute limit; treat it as the daily one (an estimate). */
export const DAILY_RESET_THRESHOLD_MS = 15 * 60_000;
export const MODEL_BACKOFF_RETRIES = 4;
export const MODEL_BACKOFF_BASE_MS = 1000;

/** A wait in whole seconds, for logs. No secrets, ever. */
export const secsLabel = (ms: number): string =>
  `${Math.max(Math.round(ms / 1000), 1)}s`;

/**
 * Parses a Retry-After or x-ratelimit-reset value: plain seconds, a duration
 * like 2m59s, or an HTTP date. Returns ms, or null when it cannot be read.
 */
export function parseDurationMs(raw: string, nowMs: number): number | null {
  const s = raw.trim();
  if (s === "") return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  // An HTTP date (it has a dash or comma); anything else falls through to durations.
  if (/[-,]/.test(s)) {
    const at = Date.parse(s);
    if (!Number.isNaN(at)) return Math.max(at - nowMs, 0);
  }
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?(?:(\d+)ms)?$/.exec(s);
  if (m === null) return null;
  const [h = 0, min = 0, sec = 0, ms = 0] = m
    .slice(1)
    .map((x) => (x === undefined ? 0 : Number(x)));
  const total = ((h * 60 + min) * 60 + sec) * 1000 + ms;
  return total > 0 ? total : null;
}

/**
 * D-124 (owner exception, 2026-12-28): HEBBEL_GATEWAY_URL points the same
 * OpenAI-style calls at the owner's gateway instead of Groq, for the local
 * publisher only. The key still travels in GROQ_API_KEY, so nothing else
 * changes. Unset, everything goes to Groq as before.
 */
const API_BASE = (
  process.env.HEBBEL_GATEWAY_URL || "https://api.groq.com/openai/v1"
).replace(/\/+$/, "");
export const GROQ_CHAT_URL = `${API_BASE}/chat/completions`;
export const GROQ_MODELS_URL = `${API_BASE}/models`;

/**
 * The model a task's call goes to. `override` pins a specific model id (the
 * recheck fallback chain uses it to build one provider per chain entry, D-116).
 */
export const modelForTask = (task: ModelTask, override?: string): string =>
  override ?? (task === "recheck" ? RECHECK_MODEL : GENERATE_MODEL);

const REASONING_KEYS = ["reasoning", "reasoning_content"] as const;
const THINK_RE = /<think\b[^>]*>[\s\S]*?<\/think\s*>/gi;

/** The provider's phrase for a request that cannot fit the model's window (D-104). */
const TOO_LARGE_RE = /request too large/i;
/** Groq names the numbers: "... on output tokens per minute (OTPM): Limit 1000, Requested 1325". */
const LIMIT_REQUESTED_RE = /Limit (\d+), Requested (\d+)/;
/** The daily 429 names what was used: "... tokens per day (TPD): Limit 200000, Used 199118". */
const LIMIT_USED_RE = /Limit (\d+), Used (\d+)/;
/**
 * The unit is read from the reply text (P2-53), never guessed from the number:
 * "requests per day (RPD)" counts calls. Anything else daily stays tokens.
 */
const REQUESTS_PER_DAY_RE = /requests per day|\bRPD\b/i;
const TOKENS_PER_DAY_RE = /tokens per day|\bTPD\b/i;

/**
 * True when the provider's 429 message says the request itself is too large
 * (D-104): either by its own phrase, or because the requested output tokens
 * exceed the limit it names. A plain per-minute 429 says "Used", not
 * "Requested", so the number check does not catch it.
 */
export function isTooLargeMessage(apiMessage: string): boolean {
  if (TOO_LARGE_RE.test(apiMessage)) return true;
  const m = LIMIT_REQUESTED_RE.exec(apiMessage);
  return m !== null && Number(m[2]) > Number(m[1]);
}

/**
 * Strips reasoning text from a model reply before anything uses it (D-098): removes
 * <think&gt; blocks and, when the reply is a JSON object, any reasoning field. The
 * reasoning text is never returned and never logged.
 */
export function stripReasoning(raw: string): string {
  const stripped = raw.replace(THINK_RE, "").trim();
  try {
    const parsed: unknown = JSON.parse(stripped);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      const obj = parsed as Record<string, unknown>;
      const had = REASONING_KEYS.filter((k) => k in obj);
      if (had.length === 0) return stripped;
      for (const k of had) delete obj[k];
      return JSON.stringify(obj);
    }
  } catch {
    // not JSON: the think-tag strip above is all we can do
  }
  return stripped;
}

/**
 * Lists the chat model ids the key can use (GET /models). Throws a fixed-text error
 * when the key is missing or the list cannot be fetched; the key never appears in an
 * error or a log.
 */
export async function listModelIds(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const key = env.GROQ_API_KEY;
  if (!key) throw new Error("No model key (GROQ_API_KEY) in the environment.");
  let res: Response;
  try {
    res = await fetchImpl(GROQ_MODELS_URL, {
      headers: { authorization: `Bearer ${key}` },
    });
  } catch {
    throw new Error("could not fetch the model list from Groq");
  }
  if (!res.ok) throw new Error(`model list check failed: HTTP ${res.status}`);
  const body: unknown = await res.json();
  const raw = (body as { data?: { id?: unknown }[] }).data?.map((m) => m.id);
  const ids = Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string")
    : [];
  if (ids.length === 0) throw new Error("the model list check gave no models");
  return ids;
}

/**
 * The preflight (D-098): stops with a clear message naming the configured model id
 * and the ids on offer when a required model is not on the key's list, so a
 * retirement is caught in one second instead of as a 404 halfway through a run.
 */
export async function preflightModels(
  env: Record<string, string | undefined>,
  required: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const available = await listModelIds(env, fetchImpl);
  const missing = required.filter((m) => !available.includes(m));
  if (missing.length === 0) return;
  const plural = missing.length > 1;
  throw new Error(
    `model${plural ? "s" : ""} ${missing.join(", ")} ${plural ? "are" : "is"} not on this key's Groq model list. Available: ${available.join(", ")}. Stopping before any work; nothing written.`,
  );
}

export interface ProviderOptions {
  fetch?: typeof fetch;
  /** Role for the provider name; the model per call still follows the request's task. */
  task?: ModelTask;
  /** Pins the model id instead of the role's default (the recheck fallback chain, D-116). */
  model?: string;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable clock for tests, ms since the epoch. */
  now?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Reads the key from the given environment only (never from files).
 * Returns null when there is no key, so callers can stop before generating.
 */
export function providerFromEnv(
  env: Record<string, string | undefined>,
  opts: ProviderOptions = {},
): ModelProvider | null {
  const key = env.GROQ_API_KEY;
  if (!key) return null;
  const fetchImpl = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? (() => Date.now());
  const name = `groq:${modelForTask(opts.task ?? "generate", opts.model)}`;
  /**
   * Per-role pacing state (the D-103 choice): the generator and the recheck run
   * on different model families with separate per-model free-tier limits, so
   * each role keeps its own rolling token window, floor gap and last usage
   * number. Since D-104 the roles also pace against their own budget values.
   */
  interface RolePace {
    lastCallAt: number | null;
    window: { at: number; tokens: number }[];
    lastTokens: number | null;
  }
  const pace: Record<ModelTask, RolePace> = {
    generate: { lastCallAt: null, window: [], lastTokens: null },
    recheck: { lastCallAt: null, window: [], lastTokens: null },
  };
  const readUsage = (body: unknown): AttemptInfo["usage"] => {
    const u = (
      body as {
        usage?: {
          prompt_tokens?: unknown;
          completion_tokens?: unknown;
          total_tokens?: unknown;
        };
      }
    ).usage;
    const prompt = u?.prompt_tokens;
    const completion = u?.completion_tokens;
    const total = u?.total_tokens;
    if (
      typeof prompt !== "number" ||
      typeof completion !== "number" ||
      typeof total !== "number"
    )
      return null;
    return {
      promptTokens: prompt,
      completionTokens: completion,
      totalTokens: total,
    };
  };
  /**
   * Paces calls for the free tier (D-102, both roles since D-103, own limits
   * since D-104): waits until the next call fits the role's rolling one-minute
   * token budget, then applies the floor gap. The next call is sized from the
   * last usage number the API reported for the role, or the role's per-call
   * estimate before the first one.
   */
  const paceCall = async (task: ModelTask): Promise<void> => {
    // D-124: the free-tier pacing is for Groq's token window, not the gateway.
    if (process.env.HEBBEL_GATEWAY_URL) return;
    const role = pace[task];
    const budget = tokenBudgetFor(task);
    const estimate = role.lastTokens ?? callEstimateFor(task);
    for (;;) {
      const t = now();
      for (
        let first = role.window[0];
        first !== undefined && t - first.at >= MODEL_TOKEN_WINDOW_MS;
        first = role.window[0]
      ) {
        role.window.shift();
      }
      const used = role.window.reduce((sum, e) => sum + e.tokens, 0);
      const oldest = role.window[0];
      if (used + estimate <= budget || oldest === undefined) break;
      const wait = oldest.at + MODEL_TOKEN_WINDOW_MS - t;
      console.log(
        `token budget: waiting ${secsLabel(wait)} for the one-minute window`,
      );
      await sleep(Math.max(wait, 1));
    }
    if (role.lastCallAt !== null) {
      const gap = MODEL_MIN_GAP_MS - (now() - role.lastCallAt);
      if (gap > 0) await sleep(gap);
    }
  };

  /**
   * Turns a failed response into an HttpError. The provider's message text is
   * read for every status (D-107): a 400's real error used to be swallowed,
   * which is why the owner's run stopped with a bare "HTTP 400". A 429 also
   * carries the wait the API asked for (Retry-After, else the x-ratelimit
   * reset headers) and whether the limit is the daily one. The message text is
   * data from the API; it is trimmed and never contains the key.
   */
  const headerNumber = (res: Response, name: string): number => {
    const v = res.headers.get(name);
    return v === null ? Number.NaN : Number(v);
  };
  const errorFrom = async (res: Response): Promise<HttpError> => {
    let apiMessage: string | undefined;
    try {
      const parsed: unknown = JSON.parse(await res.text());
      const msg = (parsed as { error?: { message?: unknown } }).error?.message;
      if (typeof msg === "string" && msg.trim() !== "")
        apiMessage = msg.trim().slice(0, 200);
    } catch {
      // body is not JSON; the status (and for 429 the headers) still stand
    }
    if (res.status !== 429) return new HttpError(res.status, { apiMessage });
    const t = now();
    const retryAfterMs =
      parseDurationMs(res.headers.get("retry-after") ?? "", t) ??
      parseDurationMs(res.headers.get("x-ratelimit-reset-tokens") ?? "", t) ??
      parseDurationMs(res.headers.get("x-ratelimit-reset-requests") ?? "", t);
    const daily =
      (apiMessage !== undefined &&
        /per day|\bTPD\b|daily limit/i.test(apiMessage)) ||
      (retryAfterMs !== null && retryAfterMs >= DAILY_RESET_THRESHOLD_MS);
    const tooLarge = apiMessage !== undefined && isTooLargeMessage(apiMessage);
    // The provider's own daily rate-limit numbers (P2-46): the 429 body names
    // them, else the x-ratelimit token headers carry them. Only a
    // daily-classified 429 is read — the x-ratelimit headers on a plain 200
    // are the per-minute window, and reading those into the daily tracker
    // would corrupt it.
    let providerRate: ProviderRateLimit | null = null;
    if (daily) {
      const m =
        apiMessage !== undefined ? LIMIT_USED_RE.exec(apiMessage) : null;
      const requestUnit =
        apiMessage !== undefined &&
        REQUESTS_PER_DAY_RE.test(apiMessage) &&
        !TOKENS_PER_DAY_RE.test(apiMessage);
      if (m !== null) {
        providerRate = requestUnit
          ? {
              unit: "requests",
              limitRequests: Number(m[1]),
              usedRequests: Number(m[2]),
            }
          : { limitTokens: Number(m[1]), usedTokens: Number(m[2]) };
      } else if (requestUnit) {
        // The request headers carry the daily request window; the token
        // headers must never be read into a request limit.
        const limit = headerNumber(res, "x-ratelimit-limit-requests");
        const remaining = headerNumber(res, "x-ratelimit-remaining-requests");
        if (Number.isFinite(limit) && Number.isFinite(remaining))
          providerRate = {
            unit: "requests",
            limitRequests: limit,
            usedRequests: Math.max(limit - remaining, 0),
          };
      } else {
        const limit = headerNumber(res, "x-ratelimit-limit-tokens");
        const remaining = headerNumber(res, "x-ratelimit-remaining-tokens");
        if (Number.isFinite(limit) && Number.isFinite(remaining))
          providerRate = {
            limitTokens: limit,
            usedTokens: Math.max(limit - remaining, 0),
          };
      }
    }
    return new HttpError(429, {
      retryAfterMs,
      dailyLimit: daily,
      tooLarge,
      apiMessage,
      providerRate,
    });
  };
  const callOnce = async (req: ModelRequest): Promise<CompleteResult> => {
    const model = modelForTask(req.task, opts.model);
    const res = await fetchImpl(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: req.task === "generate" ? 0.7 : 0,
        /**
         * The 400 fix (D-107): reasoning_effort goes to the openai/gpt-oss
         * family only. The owner's run failed on the first recheck call with
         * HTTP 400 while every generate call on the same endpoint, key and
         * pacing succeeded, so the cause is a field only the recheck body
         * carried differently. Of the four fields that differ between the
         * roles (model, temperature, the token cap, reasoning_effort),
         * reasoning_effort is the one the qwen family does not accept: on Groq
         * it is an openai/gpt-oss parameter, and the qwen3 family controls
         * reasoning through its own reply format instead (D-104 already
         * flagged "reasoning_effort values accepted by qwen3.8-27b" as the
         * first suspect). Since the 2026-12-23 recheck swap to gpt-oss-20b the
         * recheck is openai-family too, so it also sends the low effort: the
         * model's default would burn reasoning tokens inside the recheck's
         * 600-token completion cap (D-104) and truncate the reply. A qwen
         * recheck (if reverted) sends none; its system prompt demands JSON.
         * If a 400 still shows up, the sanitised provider text now printed
         * with it names the field; response_format is the next one to drop.
         */
        ...(model.startsWith("openai/")
          ? { reasoning_effort: REASONING_EFFORT }
          : {}),
        response_format: { type: "json_object" },
        max_completion_tokens: maxCompletionTokensFor(req.task),
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
    });
    if (!res.ok) throw await errorFrom(res);
    const body: unknown = await res.json();
    const finish = (body as { choices?: { finish_reason?: unknown }[] })
      .choices?.[0]?.finish_reason;
    const info: AttemptInfo = {
      model,
      finishReason: typeof finish === "string" ? finish : null,
      usage: readUsage(body),
    };
    // A length-limited reply is cut off mid-JSON; fail it here for both roles
    // (generate and the verify recheck) instead of parsing a partial day (D-101).
    if (info.finishReason === "length") throw new TruncatedError(info);
    const content = (
      body as { choices?: { message?: { content?: unknown } }[] }
    ).choices?.[0]?.message?.content;
    if (typeof content !== "string") throw new Error("model gave no text");
    return { ...info, text: stripReasoning(content) };
  };
  let attemptListener: ((info: AttemptUsage) => void) | null = null;
  return {
    name,
    onAttempt(listener) {
      attemptListener = listener;
    },
    async complete(req) {
      return (await callWithInfo(req)).text;
    },
    completeWithInfo(req) {
      return callWithInfo(req);
    },
  };
  async function callWithInfo(req: ModelRequest): Promise<CompleteResult> {
    // Both roles pace and retry (D-103): the recheck used to fire unpaced and
    // turned every 429 into a bad-verdict report.
    await paceCall(req.task);
    const model = modelForTask(req.task, opts.model);
    // The per-attempt listener (P2-46): fires once per HTTP attempt, so the
    // tracker sees retries within a call and attempts that fail after the
    // tokens were spent, not just the one attempt that returned.
    const emit = (
      usage: AttemptInfo["usage"],
      providerRate: ProviderRateLimit | null,
    ): void => {
      if (attemptListener !== null)
        attemptListener({ model, usage, providerRate });
    };
    for (let attempt = 0; ; attempt++) {
      const startedAt = now();
      pace[req.task].lastCallAt = startedAt;
      try {
        const res = await callOnce(req);
        emit(res.usage, null);
        const counted = countedTokens(req.task, res.usage);
        pace[req.task].window.push({ at: startedAt, tokens: counted });
        if (res.usage !== null) pace[req.task].lastTokens = counted;
        return res;
      } catch (e) {
        const http = e instanceof HttpError ? e : null;
        // A truncated reply spent its tokens before the parse failed; the
        // other rejections (a 429, a 400, a network error) spent none the
        // provider reported, so the attempt is recorded with no usage.
        const truncated = e instanceof TruncatedError ? e.info : null;
        emit(
          truncated !== null ? truncated.usage : null,
          http !== null ? (http.providerRate ?? null) : null,
        );
        // A fetch that never got a reply surfaces as TypeError ("fetch failed");
        // it gets the same retry budget as a 429. Anything else (a truncation,
        // a missing text field) retrying cannot fix, so it passes through.
        const network = http === null && e instanceof TypeError;
        if (http === null && !network) throw e;
        if (http !== null && http.status !== 429) {
          // A non-429 status is the provider rejecting the request itself
          // (D-107): permanent, no retries, and the sanitised provider text
          // goes with it so the cause is visible.
          throw new ProviderRejectedError(
            http.status,
            http.apiMessage,
            modelForTask(req.task, opts.model),
          );
        }
        // A request too large for the model's whole per-minute output limit
        // (D-104): no wait makes one request smaller, so a retry can never
        // help. Stop at once, naming the limit and the cap that was sent.
        if (http !== null && http.tooLarge) {
          throw new RequestTooLargeError(
            `${http.message}. One request alone asked for more output tokens than the model's whole per-minute limit, so a retry cannot help. The cap sent was max_completion_tokens ${maxCompletionTokensFor(req.task)}; the request must get smaller (a lower cap or smaller batches) or the model must change (D-104).`,
          );
        }
        // The daily limit (D-102): retrying cannot fix it today. Stop with the
        // time to resume; everything already written is kept.
        if (http !== null && http.dailyLimit) {
          const resumeAt =
            http.retryAfterMs !== null
              ? new Date(now() + http.retryAfterMs).toISOString()
              : "after the provider's daily reset";
          throw new DailyLimitError(
            `daily limit reached at the model provider (${http.message}); the run stops here and the staged days are kept. Resume after ${resumeAt} (an estimate from the provider's reply).`,
            http.providerRate,
          );
        }
        if (attempt >= MODEL_BACKOFF_RETRIES) throw e;
        // The wait the API asked for comes before the exponential backoff.
        const wait =
          http !== null && http.retryAfterMs !== null
            ? http.retryAfterMs + RETRY_AFTER_PADDING_MS
            : MODEL_BACKOFF_BASE_MS * 2 ** attempt;
        console.log(
          `${network ? "network error" : "rate limited (HTTP 429)"}: waiting ${secsLabel(wait)} before the retry`,
        );
        await sleep(wait);
      }
    }
  }
}

/**
 * The recheck provider with the D-116 fallback chain: the primary model first
 * (RECHECK_MODEL), then RECHECK_MODEL_FALLBACKS in order. A permanent provider
 * rejection (the P2-20 class: a 400 and the like, surfaced as
 * ProviderRejectedError) of the current model moves the chain to the next
 * entry; rate limits, truncations and parse failures never switch the model.
 * `name` always names the model the next call will go to, so a report written
 * after a run records which model judged. Every chain entry is preflighted
 * with the primary by the caller (preflightModels over RECHECK_MODEL_CHAIN).
 */
export function recheckProviderWithFallback(
  env: Record<string, string | undefined>,
  opts: ProviderOptions = {},
): ModelProvider | null {
  if (!env.GROQ_API_KEY) return null;
  const chain = RECHECK_MODEL_CHAIN;
  let index = 0;
  /** The per-attempt listener the tracker registered, kept across a switch. */
  let attemptListener: ((info: AttemptUsage) => void) | null = null;
  let current: ModelProvider = providerFromEnv(env, {
    ...opts,
    task: "recheck",
    model: chain[0],
  }) as ModelProvider;
  const switched = (): boolean => {
    if (index + 1 >= chain.length) return false;
    index += 1;
    const next = chain[index] as string;
    console.log(
      `recheck model ${chain[index - 1] as string} was rejected by the provider; falling back to ${next}`,
    );
    current = providerFromEnv(env, {
      ...opts,
      task: "recheck",
      model: next,
    }) as ModelProvider;
    // The per-attempt listener follows the chain (P2-46): the new model's
    // attempts are counted like the old one's were.
    if (attemptListener !== null) current.onAttempt?.(attemptListener);
    return true;
  };
  const run = async <T>(call: (p: ModelProvider) => Promise<T>): Promise<T> => {
    for (;;) {
      try {
        return await call(current);
      } catch (e) {
        if (e instanceof ProviderRejectedError && switched()) continue;
        throw e;
      }
    }
  };
  return {
    get name() {
      return current.name;
    },
    onAttempt(listener) {
      attemptListener = listener;
      current.onAttempt?.(listener);
    },
    complete(req) {
      return run((p) => p.complete(req));
    },
    completeWithInfo(req) {
      return run((p) =>
        p.completeWithInfo ? p.completeWithInfo(req) : fallbackInfo(p, req),
      );
    },
  };
}

/** The complete() path for a provider without diagnostics (small fakes). */
const fallbackInfo = async (
  p: ModelProvider,
  req: ModelRequest,
): Promise<CompleteResult> => ({
  model: p.name,
  finishReason: null,
  usage: null,
  text: await p.complete(req),
});

/** Deterministic offline provider for tests and dry runs. Never used for real content. */
export function fixtureProvider(
  opts: { supported?: boolean } = {},
): ModelProvider {
  const supported = opts.supported ?? true;
  const reply = (req: ModelRequest): CompleteResult => {
    if (req.task === "recheck") {
      const ids = [...req.user.matchAll(/^id=(\S+) /gm)].map((m) => m[1]);
      return {
        model: "fixture",
        finishReason: "stop",
        usage: null,
        text: JSON.stringify({ supported: supported ? ids : [] }),
      };
    }
    // The two-stage generate flow (D-109): the answers calls carry their own
    // system prompt asking for {"answers":[...]}, one prompt per request, and
    // the fixture answers that shape with 18 distinct answers for the named
    // prompt. The prompts call (the default) still returns the seven texts.
    if (req.system.includes('"answers"')) {
      const asked = /Prompt: (.+)/.exec(req.user);
      const topic = /number (\d+)/.exec(asked?.[1] ?? "");
      const n = topic === null ? 0 : Number(topic[1]);
      const answers = Array.from({ length: 18 }, (_, a) => ({
        display: `Fixture ${n} answer ${String.fromCharCode(97 + a)}`,
        aliases: [`fx${n}-${a}`],
        tier: "baseline",
        estShare: 0.05,
        sources: [{ url: "https://example.com/fixture", title: "Fixture" }],
      }));
      return {
        model: "fixture",
        finishReason: "stop",
        usage: null,
        text: JSON.stringify({ answers }),
      };
    }
    const prompts = Array.from({ length: 7 }, (_, p) => {
      // The texts vary with the day parsed from the request (D-103): a
      // multi-day fixture run and a rerun would otherwise repeat texts, and the
      // generator's duplicate check would redraft every day but the first.
      const m = /Day (\d{4}-\d{2}-\d{2})/.exec(req.user);
      const dayNum = m === null ? 0 : Number(m[1]?.slice(8, 10) ?? "");
      return {
        // the base 10 keeps every number two digits: the duplicate check's
        // tokenizer drops one-character tokens, so "number 1" and "number 2"
        // would count as the same text
        text: `Name a fixture topic number ${10 + dayNum * 10 + p + 1}`,
        category: "tools",
        evergreen: true,
        accessible: p < 2,
        explanation: "Fixture explanation.",
        answers: Array.from({ length: 12 }, (_, a) => ({
          display: `Fixture ${p + 1} item ${String.fromCharCode(97 + a)}`,
          aliases: [`fx${p + 1}${String.fromCharCode(97 + a)}`],
          tier: "baseline",
          estShare: 0.05,
          sources: [{ url: "https://example.com/fixture", title: "Fixture" }],
        })),
      };
    });
    return {
      model: "fixture",
      finishReason: "stop",
      usage: null,
      text: JSON.stringify({ prompts }),
    };
  };
  return {
    name: "fixture",
    complete: async (req) => reply(req).text,
    completeWithInfo: async (req) => reply(req),
  };
}
