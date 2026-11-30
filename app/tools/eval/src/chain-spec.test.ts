import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAIN,
  JUDGE_MODEL,
  parseChainSpec,
  preflightChain,
} from "./chain-spec";

// A fake key shape, only used to prove that it never reaches the output.
const FAKE_KEY = "test-key-not-real-0001";

const modelsRes = (ids: string[]) =>
  new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }), {
    status: 200,
  });

describe("the judge constants", () => {
  it("carries the judge model in the default chain", () => {
    expect(JUDGE_MODEL).toBe("openai/gpt-oss-20b");
    expect(DEFAULT_CHAIN).toBe(`groq:${JUDGE_MODEL}`);
  });
});

describe("preflightChain", () => {
  it("makes no call for a fixture-only chain", async () => {
    const entries = parseChainSpec("fixture");
    await expect(
      preflightChain(entries, {
        env: {},
        fetch: () => {
          throw new Error("must not be called");
        },
      }),
    ).resolves.toBeUndefined();
  });

  it("passes when every groq model is on the key's list", async () => {
    const entries = parseChainSpec(`groq:${JUDGE_MODEL}`);
    await expect(
      preflightChain(entries, {
        env: { GROQ_API_KEY: FAKE_KEY },
        fetch: async () => modelsRes([JUDGE_MODEL, "qwen/qwen3.8-27b"]),
      }),
    ).resolves.toBeUndefined();
  });

  it("stops with the missing id and the ids on offer", async () => {
    const entries = parseChainSpec(`groq:${JUDGE_MODEL}`);
    const err = (await preflightChain(entries, {
      env: { GROQ_API_KEY: FAKE_KEY },
      fetch: async () => modelsRes(["qwen/qwen3.8-27b", "allam-2-7b"]),
    }).catch((e: unknown) => e)) as Error;
    expect(err.name).toBe("ChainSpecError");
    expect(err.message).toContain(JUDGE_MODEL);
    expect(err.message).toContain("allam-2-7b");
    expect(err.message).not.toContain(FAKE_KEY);
  });

  it("fails closed without a key, without a list and on a network error", async () => {
    const entries = parseChainSpec(`groq:${JUDGE_MODEL}`);
    await expect(preflightChain(entries, { env: {} })).rejects.toThrow(
      /GROQ_API_KEY is not set/,
    );
    await expect(
      preflightChain(entries, {
        env: { GROQ_API_KEY: FAKE_KEY },
        fetch: async () => new Response("{}", { status: 401 }),
      }),
    ).rejects.toThrow(/could not list the Groq models/);
    await expect(
      preflightChain(entries, {
        env: { GROQ_API_KEY: FAKE_KEY },
        fetch: async () => {
          throw new Error("network down");
        },
      }),
    ).rejects.toThrow(/could not list the Groq models/);
    await expect(
      preflightChain(entries, {
        env: { GROQ_API_KEY: FAKE_KEY },
        fetch: async () => modelsRes([]),
      }),
    ).rejects.toThrow(/model list is empty/);
  });
});
