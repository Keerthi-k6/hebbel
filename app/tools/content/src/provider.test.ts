import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DAILY_TOKEN_LIMITS,
  DailyLimitError,
  GENERATE_MODEL,
  HttpError,
  isTooLargeMessage,
  listModelIds,
  MAX_COMPLETION_TOKENS,
  MODEL_BACKOFF_BASE_MS,
  MODEL_BACKOFF_RETRIES,
  MODEL_CALL_TOKENS_ESTIMATE,
  MODEL_MIN_GAP_MS,
  MODEL_TOKEN_BUDGET,
  MODEL_TOKEN_WINDOW_MS,
  ProviderRejectedError,
  parseDurationMs,
  preflightModels,
  providerFromEnv,
  REASONING_EFFORT,
  RECHECK_MAX_COMPLETION_TOKENS,
  RECHECK_MODEL,
  RECHECK_MODEL_CHAIN,
  RECHECK_MODEL_FALLBACKS,
  RECHECK_TOKEN_BUDGET,
  RETRY_AFTER_PADDING_MS,
  RequestTooLargeError,
  recheckProviderWithFallback,
  sanitiseProviderText,
  stripReasoning,
  TruncatedError,
} from "./provider.ts";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0001";

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const chatBody = (content: string) => ({
  choices: [{ message: { content } }],
});

const modelsBody = (ids: string[]) => ({ data: ids.map((id) => ({ id })) });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("roles", () => {
  it("names the model per role from the constants", () => {
    expect(providerFromEnv({})).toBeNull();
    expect(providerFromEnv({ GROQ_API_KEY: KEY })?.name).toBe(
      `groq:${GENERATE_MODEL}`,
    );
    expect(
      providerFromEnv({ GROQ_API_KEY: KEY }, { task: "recheck" })?.name,
    ).toBe(`groq:${RECHECK_MODEL}`);
  });

  it("sends the role's model, JSON mode, and reasoning effort per family (D-107)", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonRes(chatBody('{"prompts":[]}'));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    await provider?.complete({ task: "generate", system: "s", user: "u" });
    await provider?.complete({ task: "recheck", system: "s", user: "u" });
    expect(bodies[0]?.model).toBe(GENERATE_MODEL);
    expect(bodies[1]?.model).toBe(RECHECK_MODEL);
    // the 400 fix (D-107): reasoning_effort is an openai/gpt-oss parameter on
    // Groq; the qwen family rejects it with HTTP 400. Since the 2026-12-23
    // recheck swap the recheck model is openai-family too, so it sends the
    // low effort (the model's default would burn reasoning tokens inside the
    // recheck's 600-token completion cap); a qwen-family model sends none.
    expect(bodies[0]?.reasoning_effort).toBe(REASONING_EFFORT);
    expect(bodies[1]?.reasoning_effort).toBe(
      RECHECK_MODEL.startsWith("openai/") ? REASONING_EFFORT : undefined,
    );
    for (const b of bodies) {
      expect(b.response_format).toEqual({ type: "json_object" });
    }
  });
});

describe("preflight", () => {
  it("stops with the missing id and the ids on offer", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes(modelsBody(["qwen/qwen3.8-27b", "openai/gpt-oss-20b"]));
    const err = (await preflightModels(
      { GROQ_API_KEY: KEY },
      [GENERATE_MODEL],
      fetchImpl,
    ).catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain(GENERATE_MODEL);
    expect(err.message).toContain("qwen/qwen3.8-27b");
    expect(err.message).not.toContain(KEY);
  });

  it("passes when every required model is on the list", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes(modelsBody([GENERATE_MODEL, RECHECK_MODEL]));
    await expect(
      preflightModels({ GROQ_API_KEY: KEY }, [GENERATE_MODEL], fetchImpl),
    ).resolves.toBeUndefined();
  });

  it("fails closed without a key or without a list", async () => {
    await expect(listModelIds({})).rejects.toThrow(/No model key/);
    const fetchImpl: typeof fetch = async () => {
      throw new Error("network down");
    };
    await expect(
      listModelIds({ GROQ_API_KEY: KEY }, fetchImpl),
    ).rejects.toThrow(/could not fetch the model list/);
  });
});

describe("429 backoff", () => {
  it("retries a 429 with exponential backoff and then succeeds", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls <= 2
        ? jsonRes({ error: "rate limited" }, 429)
        : jsonRes(chatBody('{"prompts":[]}'));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    const out = await provider?.complete({
      task: "generate",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"prompts":[]}');
    expect(calls).toBe(3);
    expect(sleeps).toEqual([MODEL_BACKOFF_BASE_MS, MODEL_BACKOFF_BASE_MS * 2]);
  });

  it("gives up after the retry limit and rethrows the 429", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonRes({}, 429);
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toThrow(HttpError);
    expect(calls).toBe(MODEL_BACKOFF_RETRIES + 1);
  });

  it("does not retry other statuses", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonRes({}, 404);
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toThrow(/HTTP 404/);
    expect(calls).toBe(1);
  });
});

describe("provider rejection (D-107)", () => {
  it("stops a 400 at once with the sanitised provider message and no retry", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonRes(
        {
          error: {
            message: `reasoning_effort is not supported for model ${RECHECK_MODEL} (key gsk_canary123)`,
          },
        },
        400,
      );
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "recheck", system: "s", user: "u" })
      .catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(ProviderRejectedError);
    expect(calls).toBe(1);
    // the status, the provider's message and the model are visible...
    expect(err.message).toContain("HTTP 400");
    expect(err.message).toContain("reasoning_effort is not supported");
    expect(err.message).toContain(RECHECK_MODEL);
    expect(err.message).toContain("not a rate limit");
    expect(err.message).toContain("no retries");
    // ...and the canary key is not echoed raw
    expect(err.message).not.toContain("gsk_canary123");
    expect(err.message).not.toContain(KEY);
  });

  it("says the provider gave no message when the body has none", async () => {
    const fetchImpl: typeof fetch = async () => jsonRes("nope", 400);
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "recheck", system: "s", user: "u" })
      .catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(ProviderRejectedError);
    expect(err.message).toContain("the provider gave no message");
  });

  it("sanitiseProviderText redacts key-shaped material and keeps the rest", () => {
    const out = sanitiseProviderText(
      'bad request: key gsk_canary123abc is invalid, header "authorization: Bearer sk-live9x", api_key=zzz, see docs',
    );
    expect(out).not.toContain("gsk_canary123abc");
    expect(out).not.toContain("sk-live9x");
    expect(out).not.toContain("Bearer");
    expect(out).not.toContain("zzz");
    expect(out).toContain("bad request:");
    expect(out).toContain("is invalid");
    expect(out).toContain("see docs");
    expect(out).toContain("[redacted]");
  });
});

describe("token budget pacing", () => {
  const gen = { task: "generate", system: "s", user: "u" } as const;
  const usageBody = (total: number, completion = total - 10) => ({
    choices: [{ message: { content: "{}" } }],
    usage: {
      prompt_tokens: 10,
      completion_tokens: completion,
      total_tokens: total,
    },
  });
  const pacedProvider = (
    total: number,
    t: { value: number },
    sleeps: number[],
    completion = total - 10,
  ) =>
    providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: async () => jsonRes(usageBody(total, completion)),
        now: () => t.value,
        sleep: async (ms) => {
          t.value += ms;
          sleeps.push(ms);
        },
      },
    );

  it("never waits before the first generate call", async () => {
    const sleeps: number[] = [];
    const provider = pacedProvider(
      MODEL_CALL_TOKENS_ESTIMATE,
      { value: 0 },
      sleeps,
    );
    await provider?.complete(gen);
    expect(sleeps).toEqual([]);
  });

  it("applies the floor gap between calls when the tokens fit", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    const provider = pacedProvider(1000, t, sleeps);
    await provider?.complete(gen);
    await provider?.complete(gen);
    expect(sleeps).toEqual([MODEL_MIN_GAP_MS]);
  });

  it("waits for the one-minute window when the next call does not fit", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    const provider = pacedProvider(MODEL_CALL_TOKENS_ESTIMATE, t, sleeps);
    await provider?.complete(gen);
    await provider?.complete(gen);
    expect(sleeps).toEqual([MODEL_TOKEN_WINDOW_MS]);
  });

  it("keeps spacing calls that each fill half the window", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    const provider = pacedProvider(MODEL_CALL_TOKENS_ESTIMATE, t, sleeps);
    for (let i = 0; i < 3; i++) await provider?.complete(gen);
    expect(sleeps).toEqual([MODEL_TOKEN_WINDOW_MS, MODEL_TOKEN_WINDOW_MS]);
  });

  it("paces recheck calls with the floor gap when the replies fit (D-104)", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    // tiny replies: 50 output tokens a call, well under the 1000 OTPM budget
    const provider = pacedProvider(60, t, sleeps, 50);
    const recheck = { task: "recheck", system: "s", user: "u" } as const;
    await provider?.complete(recheck);
    await provider?.complete(recheck);
    expect(sleeps).toEqual([MODEL_MIN_GAP_MS]);
  });

  it("paces the recheck against its own 1000-per-minute output limit (D-104)", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    // a reply that nearly fills the recheck's whole window: the next call
    // waits for the window, not the floor gap
    const provider = pacedProvider(1000, t, sleeps);
    const recheck = { task: "recheck", system: "s", user: "u" } as const;
    await provider?.complete(recheck);
    await provider?.complete(recheck);
    expect(sleeps).toEqual([MODEL_TOKEN_WINDOW_MS]);
  });

  it("paces the recheck by output tokens, not prompt tokens (D-104)", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    // a big excerpt-laden prompt with a small reply: only the completion
    // tokens count against the recheck's OTPM budget
    const provider = pacedProvider(5000, t, sleeps, 100);
    const recheck = { task: "recheck", system: "s", user: "u" } as const;
    await provider?.complete(recheck);
    await provider?.complete(recheck);
    expect(sleeps).toEqual([MODEL_MIN_GAP_MS]);
  });

  it("keeps the token budget per role, not shared (D-103)", async () => {
    const sleeps: number[] = [];
    const t = { value: 0 };
    const provider = pacedProvider(MODEL_TOKEN_BUDGET, t, sleeps);
    // the generate call fills its own window completely
    await provider?.complete(gen);
    // the recheck role's window is empty, so its first call never waits
    await provider?.complete({ task: "recheck", system: "s", user: "u" });
    expect(sleeps).toEqual([]);
  });
});

describe("429 Retry-After", () => {
  it("waits Retry-After plus a second, prints the seconds, then succeeds", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const sleeps: number[] = [];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls === 1
        ? new Response(JSON.stringify({ error: { message: "rate limited" } }), {
            status: 429,
            headers: { "retry-after": "2" },
          })
        : jsonRes(chatBody('{"prompts":[]}'));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    const out = await provider?.complete({
      task: "generate",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"prompts":[]}');
    expect(calls).toBe(2);
    expect(sleeps).toEqual([2000 + RETRY_AFTER_PADDING_MS]);
    const printed = spy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(printed).toContain("waiting 3s");
    expect(printed).not.toContain(KEY);
  });

  it("falls back to the x-ratelimit reset headers when Retry-After is missing", async () => {
    const sleeps: number[] = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls === 1
        ? new Response("{}", {
            status: 429,
            headers: { "x-ratelimit-reset-tokens": "1m" },
          })
        : jsonRes(chatBody("{}"));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    await provider?.complete({ task: "generate", system: "s", user: "u" });
    expect(calls).toBe(2);
    expect(sleeps).toEqual([60000 + RETRY_AFTER_PADDING_MS]);
  });

  it("retries a 429 with Retry-After on the recheck role too (D-103)", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const sleeps: number[] = [];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls === 1
        ? new Response("{}", {
            status: 429,
            headers: { "retry-after": "3" },
          })
        : jsonRes(chatBody('{"supported":["a"]}'));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    const out = await provider?.complete({
      task: "recheck",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"supported":["a"]}');
    expect(calls).toBe(2);
    expect(sleeps).toEqual([3000 + RETRY_AFTER_PADDING_MS]);
    expect(spy.mock.calls.map((c) => c.join(" ")).join("\n")).toContain(
      "waiting 4s",
    );
  });

  it("retries a network error with backoff (D-103)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const sleeps: number[] = [];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls <= 2) throw new TypeError("fetch failed");
      return jsonRes(chatBody("{}"));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).resolves.toBe("{}");
    expect(calls).toBe(3);
    expect(sleeps).toEqual([MODEL_BACKOFF_BASE_MS, MODEL_BACKOFF_BASE_MS * 2]);
  });

  it("does not retry a plain error that is neither a 429 nor a network error", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      throw new Error("no fake reply left");
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow("no fake reply left");
    expect(calls).toBe(1);
  });
});

describe("daily limit", () => {
  const dailyBody = () =>
    new Response(
      JSON.stringify({
        error: {
          message:
            "Rate limit reached for model on tokens per day (TPD): Limit 500000, Used 500000",
        },
      }),
      { status: 429, headers: { "retry-after": "3600" } },
    );

  it("stops on a per-day 429 with the time to resume, without retrying", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return dailyBody();
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {}, now: () => 1000 },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.message).toContain("per day");
    expect(err.message).toContain("Resume after 1970-01-01T01:00:01.000Z");
    expect(err.message).toContain("staged days are kept");
    expect(err.message).not.toContain(KEY);
    expect(calls).toBe(1);
  });

  it("treats a very long reset as the daily limit even without a message", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("{}", { status: 429, headers: { "retry-after": "20m" } });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toThrow(DailyLimitError);
  });

  it("keeps retrying a per-minute 429 (not every 429 is daily)", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls === 1
        ? new Response(
            JSON.stringify({
              error: { message: "Rate limit reached on tokens per minute" },
            }),
            { status: 429, headers: { "retry-after": "1" } },
          )
        : jsonRes(chatBody("{}"));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    await expect(
      provider?.complete({ task: "generate", system: "s", user: "u" }),
    ).resolves.toBe("{}");
    expect(calls).toBe(2);
    expect(sleeps).toEqual([1000 + RETRY_AFTER_PADDING_MS]);
  });

  it("carries the provider's own limit and used numbers off the real 429 body (P2-46)", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            message:
              "Rate limit reached for model openai/gpt-oss-120b on tokens per day (TPD): Limit 200000, Used 199118",
          },
        }),
        { status: 429, headers: { "retry-after": "3600" } },
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {}, now: () => 1000 },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as DailyLimitError;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toEqual({
      limitTokens: 200_000,
      usedTokens: 199_118,
    });
  });

  it("falls back to the x-ratelimit token headers on a daily 429 without body numbers", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("{}", {
        status: 429,
        headers: {
          "retry-after": "20m",
          "x-ratelimit-limit-tokens": "200000",
          "x-ratelimit-remaining-tokens": "900",
        },
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as DailyLimitError;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toEqual({
      limitTokens: 200_000,
      usedTokens: 199_100,
    });
  });

  it("does not attach the provider's numbers on a per-minute 429", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            message:
              "Rate limit reached on tokens per minute (TPM): Limit 8000, Used 8000",
          },
        }),
        { status: 429, headers: { "retry-after": "1" } },
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err.providerRate).toBeNull();
  });

  const rpdBody = () =>
    JSON.stringify({
      error: {
        message:
          "Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_x` service tier `on_demand` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m2s.",
      },
    });

  it("reads a requests-per-day 429 as a request limit, never as tokens (P2-53)", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(rpdBody(), {
        status: 429,
        headers: { "retry-after": "842" },
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {}, now: () => 1000 },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as DailyLimitError;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toEqual({
      unit: "requests",
      limitRequests: 100,
      usedRequests: 100,
    });
  });

  it("does not read the token headers into a requests-per-day reply (P2-53)", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { message: "Rate limit reached on requests per day (RPD)" },
        }),
        {
          status: 429,
          headers: {
            "retry-after": "20m",
            "x-ratelimit-limit-tokens": "200000",
            "x-ratelimit-remaining-tokens": "900",
          },
        },
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as DailyLimitError;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toBeNull();
  });

  it("keeps a malformed daily reply body as today: no numbers, no unit (P2-53)", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("not json at all", {
        status: 429,
        headers: { "retry-after": "20m" },
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as DailyLimitError;
    expect(err).toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toBeNull();
  });

  it("does not treat a requests-per-minute 429 as a daily request limit (P2-53)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            message:
              "Rate limit reached on requests per minute (RPM): Limit 30, Used 30",
          },
        }),
        { status: 429, headers: { "retry-after": "1" } },
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as HttpError;
    expect(err).toBeInstanceOf(HttpError);
    expect(err).not.toBeInstanceOf(DailyLimitError);
    expect(err.providerRate).toBeNull();
  });
});

describe("request too large (D-104)", () => {
  // the owner's real failure: one recheck request asked for 1325 output
  // tokens against a 1000-per-minute limit, so a retry can never help
  const tooLargeBody = () =>
    new Response(
      JSON.stringify({
        error: {
          message:
            "Request too large for model qwen/qwen3.8-27b on output tokens per minute (OTPM): Limit 1000, Requested 1325",
        },
      }),
      { status: 429, headers: { "retry-after": "2" } },
    );

  it("stops a too-large 429 at once, without retries", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return tooLargeBody();
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    const err = (await provider
      ?.complete({ task: "recheck", system: "s", user: "u" })
      .catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(RequestTooLargeError);
    expect(calls).toBe(1);
    expect(sleeps).toEqual([]);
    // the message names the limit, the requested size and the cap that was sent
    expect(err.message).toContain("Limit 1000");
    expect(err.message).toContain("Requested 1325");
    expect(err.message).toContain(
      `max_completion_tokens ${RECHECK_MAX_COMPLETION_TOKENS}`,
    );
    expect(err.message).not.toContain(KEY);
  });

  it("reads a too-large 429 from the numbers alone, without the phrase", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          error: { message: "Rate limit reached: Limit 1000, Requested 1325" },
        }),
        { status: 429 },
      );
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(RequestTooLargeError);
    expect(calls).toBe(1);
  });

  it("keeps retrying a per-minute 429 that names Used, not Requested", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return calls === 1
        ? new Response(
            JSON.stringify({
              error: {
                message: "Rate limit reached: Limit 1000, Used 1000",
              },
            }),
            { status: 429, headers: { "retry-after": "1" } },
          )
        : jsonRes(chatBody("{}"));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).resolves.toBe("{}");
    expect(calls).toBe(2);
    expect(sleeps).toEqual([1000 + RETRY_AFTER_PADDING_MS]);
  });

  it("isTooLargeMessage matches the phrase or the numbers, not a used limit", () => {
    expect(isTooLargeMessage("Request too large for model m")).toBe(true);
    expect(isTooLargeMessage("Limit 1000, Requested 1325")).toBe(true);
    expect(isTooLargeMessage("Limit 1000, Requested 1000")).toBe(false);
    expect(isTooLargeMessage("Limit 1000, Used 1000")).toBe(false);
    expect(isTooLargeMessage("tokens per day (TPD): Limit 500000")).toBe(false);
  });
});

describe("recheck fallback chain (D-116)", () => {
  it("names the primary first and the fallbacks in order, a different family", () => {
    expect(RECHECK_MODEL_CHAIN).toEqual([
      RECHECK_MODEL,
      ...RECHECK_MODEL_FALLBACKS,
    ]);
    expect(RECHECK_MODEL_CHAIN.length).toBeGreaterThan(1);
    for (const f of RECHECK_MODEL_FALLBACKS)
      expect(f.split("/")[0]).not.toBe(RECHECK_MODEL.split("/")[0]);
  });

  it("moves to the fallback when the primary is permanently rejected", async () => {
    const models: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      models.push(body.model);
      return body.model === RECHECK_MODEL
        ? jsonRes(
            { error: { message: "model is overloaded with a 400 shape" } },
            400,
          )
        : jsonRes(chatBody('{"supported":["a"]}'));
    };
    const provider = recheckProviderWithFallback(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    const out = await provider?.complete({
      task: "recheck",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"supported":["a"]}');
    expect(models).toEqual([RECHECK_MODEL, ...RECHECK_MODEL_FALLBACKS]);
    // the report records which model judged: the name follows the fallback
    expect(provider?.name).toBe(`groq:${RECHECK_MODEL_FALLBACKS[0]}`);
  });

  it("stays on the primary while it works", async () => {
    const fetchImpl: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      expect(body.model).toBe(RECHECK_MODEL);
      return jsonRes(chatBody('{"supported":[]}'));
    };
    const provider = recheckProviderWithFallback(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await provider?.complete({ task: "recheck", system: "s", user: "u" });
    expect(provider?.name).toBe(`groq:${RECHECK_MODEL}`);
  });

  it("throws the rejection once the whole chain is rejected, one try per model", async () => {
    const models: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      models.push((JSON.parse(String(init?.body)) as { model: string }).model);
      return jsonRes({ error: { message: "nope" } }, 400);
    };
    const provider = recheckProviderWithFallback(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(ProviderRejectedError);
    expect(models).toEqual(RECHECK_MODEL_CHAIN);
  });

  it("never switches the model on a rate limit", async () => {
    const models: string[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      models.push((JSON.parse(String(init?.body)) as { model: string }).model);
      return jsonRes({ error: { message: "rate limited" } }, 429);
    };
    const provider = recheckProviderWithFallback(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "recheck", system: "s", user: "u" }),
    ).rejects.toThrow(HttpError);
    expect(models).toEqual(
      Array(MODEL_BACKOFF_RETRIES + 1).fill(RECHECK_MODEL),
    );
  });

  it("preflights the whole chain, fallbacks included", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes(modelsBody([RECHECK_MODEL]));
    const err = (await preflightModels(
      { GROQ_API_KEY: KEY },
      RECHECK_MODEL_CHAIN,
      fetchImpl,
    ).catch((e: unknown) => e)) as Error;
    expect(err.message).toContain(RECHECK_MODEL_FALLBACKS[0] as string);
  });

  it("keeps the daily limits as named constants at the owner's real TPD (P2-46)", () => {
    // both limits are the numbers the owner's 429s named, not estimates of
    // the free tier; the old 1000000 for the generator let a run sail into a
    // surprise 429
    expect(DAILY_TOKEN_LIMITS[RECHECK_MODEL]).toBe(200_000);
    expect(DAILY_TOKEN_LIMITS[GENERATE_MODEL]).toBe(200_000);
  });
});

describe("parseDurationMs", () => {
  it("reads seconds, durations and HTTP dates", () => {
    expect(parseDurationMs("2", 0)).toBe(2000);
    expect(parseDurationMs("2m59s", 0)).toBe(179000);
    expect(parseDurationMs("500ms", 0)).toBe(500);
    expect(parseDurationMs("1h", 0)).toBe(3600000);
    const at = Date.parse("Wed, 21 Oct 2015 07:28:00 GMT");
    expect(parseDurationMs("Wed, 21 Oct 2015 07:28:00 GMT", at - 5000)).toBe(
      5000,
    );
    expect(parseDurationMs("", 0)).toBeNull();
    expect(parseDurationMs("soon", 0)).toBeNull();
  });
});

describe("attempt diagnostics", () => {
  it("returns model, finish reason and usage from completeWithInfo", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes({
        choices: [
          { message: { content: '{"prompts":[]}' }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    const res = await provider?.completeWithInfo?.({
      task: "generate",
      system: "s",
      user: "u",
    });
    expect(res?.text).toBe('{"prompts":[]}');
    expect(res?.model).toBe(GENERATE_MODEL);
    expect(res?.finishReason).toBe("stop");
    expect(res?.usage).toEqual({
      promptTokens: 10,
      completionTokens: 20,
      totalTokens: 30,
    });
  });

  it("sends the per-role completion caps (D-104)", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonRes(chatBody("{}"));
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    await provider?.complete({ task: "generate", system: "s", user: "u" });
    await provider?.complete({ task: "recheck", system: "s", user: "u" });
    expect(bodies[0]?.max_completion_tokens).toBe(MAX_COMPLETION_TOKENS);
    expect(bodies[1]?.max_completion_tokens).toBe(
      RECHECK_MAX_COMPLETION_TOKENS,
    );
    // the recheck cap stays well under its model's per-minute output limit
    expect(RECHECK_MAX_COMPLETION_TOKENS).toBeLessThan(RECHECK_TOKEN_BUDGET);
  });

  it("fails a truncated reply instead of parsing a partial day", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes({
        choices: [
          {
            message: { content: '{"prompts":[{"text":' },
            finish_reason: "length",
          },
        ],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 8000,
          total_tokens: 8010,
        },
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    const err = await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TruncatedError);
    expect((err as Error).message).toContain("finish_reason length");
    expect((err as Error).message).toContain(GENERATE_MODEL);
    expect((err as Error).message).toContain("8000");
    expect((err as Error).message).not.toContain(KEY);
  });

  it("does not retry a truncation as if it were a 429", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonRes({
        choices: [{ message: { content: "x" }, finish_reason: "length" }],
      });
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, sleep: async () => {} },
    );
    await expect(
      provider?.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toThrow(TruncatedError);
    expect(calls).toBe(1);
  });
});

describe("reasoning strip", () => {
  it("removes a reasoning field from a JSON reply", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes(
        chatBody(
          JSON.stringify({ reasoning: "secret chain of thought", prompts: [] }),
        ),
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    const out = await provider?.complete({
      task: "generate",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"prompts":[]}');
    expect(out).not.toContain("secret chain of thought");
  });

  it("removes a think block before the JSON", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes(
        chatBody("<think >hidden reasoning</think >" + '{"supported":["a"]}'),
      );
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    const out = await provider?.complete({
      task: "recheck",
      system: "s",
      user: "u",
    });
    expect(out).toBe('{"supported":["a"]}');
    expect(out).not.toContain("hidden reasoning");
  });

  it("never echoes reasoning when the content is missing", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonRes({
        choices: [{ message: { reasoning: "secret chain of thought" } }],
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl },
    );
    const err = (await provider
      ?.complete({ task: "generate", system: "s", user: "u" })
      .catch((e: unknown) => e)) as Error | undefined;
    expect(err?.message).toBe("model gave no text");
    expect(err?.message).not.toContain("secret chain of thought");
  });

  it("leaves plain text and reasoning-free JSON untouched", () => {
    expect(stripReasoning("just text")).toBe("just text");
    expect(stripReasoning('{"a":1}')).toBe('{"a":1}');
    expect(stripReasoning('{"reasoning_content":"x","a":1}')).toBe('{"a":1}');
  });
});
