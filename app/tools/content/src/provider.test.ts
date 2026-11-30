import { describe, expect, it } from "vitest";
import {
  GENERATE_BACKOFF_BASE_MS,
  GENERATE_BACKOFF_RETRIES,
  GENERATE_MODEL,
  GENERATE_PACE_MS,
  HttpError,
  listModelIds,
  MAX_COMPLETION_TOKENS,
  preflightModels,
  providerFromEnv,
  REASONING_EFFORT,
  RECHECK_MODEL,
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

  it("sends the role's model, low reasoning effort and JSON mode", async () => {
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
    for (const b of bodies) {
      expect(b.reasoning_effort).toBe(REASONING_EFFORT);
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
    expect(sleeps).toEqual([
      GENERATE_BACKOFF_BASE_MS,
      GENERATE_BACKOFF_BASE_MS * 2,
    ]);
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
    expect(calls).toBe(GENERATE_BACKOFF_RETRIES + 1);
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

describe("pacing", () => {
  it("waits the pace gap between generate calls", async () => {
    let t = 0;
    const sleeps: number[] = [];
    const fetchImpl: typeof fetch = async () => jsonRes(chatBody("{}"));
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      {
        fetch: fetchImpl,
        now: () => t,
        sleep: async (ms) => {
          t += ms;
          sleeps.push(ms);
        },
      },
    );
    await provider?.complete({ task: "generate", system: "s", user: "u" });
    await provider?.complete({ task: "generate", system: "s", user: "u" });
    expect(sleeps).toEqual([GENERATE_PACE_MS]);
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

  it("sends the raised completion ceiling for both roles", async () => {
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
    for (const b of bodies)
      expect(b.max_completion_tokens).toBe(MAX_COMPLETION_TOKENS);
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
