export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`model call failed: HTTP ${status}`);
    this.status = status;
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
}

/**
 * Working values, one constant per role (D-098). The generator and the second-model
 * check are different model families on purpose, so the check is independent.
 * The next retirement is a change here, in one place.
 */
export const GENERATE_MODEL = "openai/gpt-oss-120b";
export const RECHECK_MODEL = "qwen/qwen3.8-27b";

/** Both live model families reason; low effort keeps answers fast and cheap. */
export const REASONING_EFFORT = "low";

/**
 * Completion token ceiling for both roles (D-101). Reasoning tokens count against
 * it, and a full day is seven prompts with twelve sourced answers each, so the
 * old small limit cut the JSON off mid-array. 8000 is an estimate with headroom
 * for the reasoning overhead; a reply that still hits it fails as truncated
 * instead of being parsed into a partial day.
 */
export const MAX_COMPLETION_TOKENS = 8000;

/** Free-tier pacing and 429 backoff for the generator (working values, estimates). */
export const GENERATE_PACE_MS = 2200;
export const GENERATE_BACKOFF_RETRIES = 4;
export const GENERATE_BACKOFF_BASE_MS = 1000;

export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

const modelFor = (task: ModelTask): string =>
  task === "recheck" ? RECHECK_MODEL : GENERATE_MODEL;

const REASONING_KEYS = ["reasoning", "reasoning_content"] as const;
const THINK_RE = /<think\b[^>]*>[\s\S]*?<\/think\s*>/gi;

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
  const name = `groq:${modelFor(opts.task ?? "generate")}`;
  let lastGenerateAt: number | null = null;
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
  const callOnce = async (req: ModelRequest): Promise<CompleteResult> => {
    const model = modelFor(req.task);
    const res = await fetchImpl(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: req.task === "generate" ? 0.7 : 0,
        reasoning_effort: REASONING_EFFORT,
        response_format: { type: "json_object" },
        max_completion_tokens: MAX_COMPLETION_TOKENS,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
    });
    if (!res.ok) throw new HttpError(res.status);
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
  return {
    name,
    async complete(req) {
      return (await callWithInfo(req)).text;
    },
    completeWithInfo(req) {
      return callWithInfo(req);
    },
  };
  async function callWithInfo(req: ModelRequest): Promise<CompleteResult> {
    if (req.task !== "generate") return callOnce(req);
    // The generator paces its calls for the free tier, then retries 429 with
    // backoff. The recheck path keeps its own backoff in verify.ts.
    if (lastGenerateAt !== null) {
      const gap = GENERATE_PACE_MS - (now() - lastGenerateAt);
      if (gap > 0) await sleep(gap);
    }
    for (let attempt = 0; ; attempt++) {
      lastGenerateAt = now();
      try {
        return await callOnce(req);
      } catch (e) {
        const status = (e as { status?: unknown }).status;
        if (status !== 429 || attempt >= GENERATE_BACKOFF_RETRIES) throw e;
        await sleep(GENERATE_BACKOFF_BASE_MS * 2 ** attempt);
      }
    }
  }
}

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
    const prompts = Array.from({ length: 7 }, (_, p) => ({
      text: `Name a fixture thing number ${p + 1}`,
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
    }));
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
