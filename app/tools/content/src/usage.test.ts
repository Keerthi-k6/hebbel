import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dirs } from "./paths.ts";
import {
  DAILY_TOKEN_LIMITS,
  DailyLimitError,
  GENERATE_MODEL,
  HttpError,
  MODEL_CALL_TOKENS_ESTIMATE,
  type ProviderOptions,
  providerFromEnv,
  RECHECK_MAX_COMPLETION_TOKENS,
  RECHECK_MODEL,
  TruncatedError,
} from "./provider.ts";
import { tmpRoot } from "./testkit.ts";
import {
  checkDailyLimit,
  DAILY_LIMIT_EARLY_STOP_FRACTION,
  earlyStopModel,
  earlyStopNextStep,
  earlyStopReason,
  limitFor,
  loadUsage,
  nextUtcMidnight,
  reconcileProviderTruth,
  recordCall,
  trackingProvider,
  UsageDailyLimitError,
  usageLine,
  usedTokensOn,
  utcDayKey,
} from "./usage.ts";

const NOW = new Date("2026-12-02T10:00:00.000Z");
const DAY = "2026-12-02";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0002";

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** A Groq provider from the fake key, non-null for the tracker tests. */
const groqProvider = (opts: ProviderOptions) => {
  const provider = providerFromEnv({ GROQ_API_KEY: KEY }, opts);
  if (!provider) throw new Error("no provider");
  return provider;
};

describe("usage file (D-116)", () => {
  it("records tokens per model per UTC day, with the call timestamps", () => {
    const root = tmpRoot();
    recordCall(root, RECHECK_MODEL, NOW, 500);
    recordCall(root, RECHECK_MODEL, new Date("2026-12-02T11:00:00.000Z"), 564);
    recordCall(
      root,
      "openai/gpt-oss-120b",
      new Date("2026-12-02T11:00:00.000Z"),
      4400,
    );
    recordCall(root, RECHECK_MODEL, new Date("2026-12-03T00:30:00.000Z"), 100);
    const usage = loadUsage(root);
    expect(usage.days[DAY]?.[RECHECK_MODEL]?.totalTokens).toBe(1064);
    expect(usage.days[DAY]?.[RECHECK_MODEL]?.calls).toHaveLength(2);
    expect(usage.days[DAY]?.[RECHECK_MODEL]?.calls[0]?.at).toBe(
      "2026-12-02T10:00:00.000Z",
    );
    expect(usage.days["2026-12-03"]?.[RECHECK_MODEL]?.totalTokens).toBe(100);
    expect(usedTokensOn(root, RECHECK_MODEL, DAY)).toBe(1064);
    // the file lives under content/staging/, which .gitignore excludes
    expect(dirs(root).staging.endsWith("/content/staging")).toBe(true);
  });

  it("treats a missing or corrupt file as empty, and keeps recording after it", () => {
    const root = tmpRoot();
    expect(loadUsage(root)).toEqual({ days: {} });
    mkdirSync(dirs(root).staging, { recursive: true });
    writeFileSync(`${dirs(root).staging}/usage.json`, "{not json");
    expect(loadUsage(root)).toEqual({ days: {} });
    recordCall(root, RECHECK_MODEL, NOW, 10);
    expect(usedTokensOn(root, RECHECK_MODEL, DAY)).toBe(10);
  });

  it("ignores malformed entries instead of throwing", () => {
    const root = tmpRoot();
    mkdirSync(dirs(root).staging, { recursive: true });
    writeFileSync(
      `${dirs(root).staging}/usage.json`,
      JSON.stringify({ days: { [DAY]: { [RECHECK_MODEL]: { calls: "no" } } } }),
    );
    expect(usedTokensOn(root, RECHECK_MODEL, DAY)).toBe(0);
  });
});

describe("daily-limit stop (D-116)", () => {
  const limit = DAILY_TOKEN_LIMITS[RECHECK_MODEL] as number;

  it("stops before a call that would cross the limit, with the next UTC midnight as the resume time", () => {
    const root = tmpRoot();
    recordCall(root, RECHECK_MODEL, NOW, limit - 500);
    const err = (() => {
      try {
        checkDailyLimit(root, RECHECK_MODEL, NOW, 600);
        return null;
      } catch (e) {
        return e as UsageDailyLimitError;
      }
    })();
    expect(err).toBeInstanceOf(UsageDailyLimitError);
    expect(err?.resumeAt).toBe("2026-12-03T00:00:00.000Z");
    expect(err?.message).toContain(RECHECK_MODEL);
    expect(err?.message).toContain("Resume at 2026-12-03T00:00:00.000Z");
    expect(err?.message).toContain("stops before the call");
  });

  it("lets a call through that fits under the early-stop mark", () => {
    const root = tmpRoot();
    recordCall(root, RECHECK_MODEL, NOW, Math.floor(limit * 0.5));
    expect(() =>
      checkDailyLimit(root, RECHECK_MODEL, NOW, RECHECK_MAX_COMPLETION_TOKENS),
    ).not.toThrow();
  });

  it("stops before a call that would cross the early-stop mark, not only the limit itself", () => {
    const root = tmpRoot();
    // just under the mark: the next call's estimate pushes it past 90%
    recordCall(root, RECHECK_MODEL, NOW, Math.floor(limit * 0.9) - 100);
    const err = (() => {
      try {
        checkDailyLimit(
          root,
          RECHECK_MODEL,
          NOW,
          RECHECK_MAX_COMPLETION_TOKENS,
        );
        return null;
      } catch (e) {
        return e as UsageDailyLimitError;
      }
    })();
    expect(err).toBeInstanceOf(UsageDailyLimitError);
    expect(err?.message).toContain("90% early-stop mark");
  });

  it("never stops a model without a limit entry", () => {
    const root = tmpRoot();
    recordCall(root, "some/other-model", NOW, 10_000_000);
    expect(() =>
      checkDailyLimit(root, "some/other-model", NOW, 1000),
    ).not.toThrow();
  });

  it("counts only the current UTC day's tokens", () => {
    const root = tmpRoot();
    recordCall(
      root,
      RECHECK_MODEL,
      new Date("2026-12-01T23:00:00.000Z"),
      limit,
    );
    expect(() => checkDailyLimit(root, RECHECK_MODEL, NOW, 600)).not.toThrow();
  });
});

describe("trackingProvider (D-116)", () => {
  const inner = (usage: { totalTokens: number } | null) => {
    let calls = 0;
    return {
      calls: () => calls,
      provider: {
        name: `groq:${RECHECK_MODEL}`,
        complete: async () => {
          calls++;
          return '{"supported":[]}';
        },
        completeWithInfo: async () => {
          calls++;
          return {
            model: RECHECK_MODEL,
            finishReason: "stop",
            usage: usage
              ? {
                  promptTokens: 10,
                  completionTokens: 10,
                  totalTokens: usage.totalTokens,
                }
              : null,
            text: '{"supported":[]}',
          };
        },
      },
    };
  };

  it("records each returned call and uses it as the next estimate", async () => {
    const root = tmpRoot();
    const fake = inner({ totalTokens: 564 });
    const tracked = trackingProvider(fake.provider, root, () => NOW);
    await tracked.complete({ task: "recheck", system: "s", user: "u" });
    expect(fake.calls()).toBe(1);
    expect(usedTokensOn(root, RECHECK_MODEL, DAY)).toBe(564);
  });

  it("stops before the call when the recorded tokens plus the estimate cross the limit", async () => {
    const root = tmpRoot();
    const limit = DAILY_TOKEN_LIMITS[RECHECK_MODEL] as number;
    recordCall(root, RECHECK_MODEL, NOW, limit - 500);
    const fake = inner({ totalTokens: 564 });
    const tracked = trackingProvider(fake.provider, root, () => NOW);
    const err = await tracked
      .complete({ task: "recheck", system: "s", user: "u" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UsageDailyLimitError);
    expect((err as UsageDailyLimitError).resumeAt).toBe(
      "2026-12-03T00:00:00.000Z",
    );
    // the stop happened before the request, so the provider was never called
    expect(fake.calls()).toBe(0);
  });

  it("prints the per-model budget line", () => {
    const root = tmpRoot();
    recordCall(root, RECHECK_MODEL, NOW, 1234);
    const line = usageLine(root, NOW);
    expect(line).toContain(`usage ${DAY}`);
    expect(line).toContain(`${RECHECK_MODEL}: about 1234 of`);
    expect(line).toContain("estimate");
  });
});

describe("nextUtcMidnight", () => {
  it("is the next UTC midnight after the given time", () => {
    expect(nextUtcMidnight(new Date("2026-12-02T10:28:00.000Z"))).toEqual(
      new Date("2026-12-03T00:00:00.000Z"),
    );
    expect(nextUtcMidnight(new Date("2026-12-02T23:59:59.000Z"))).toEqual(
      new Date("2026-12-03T00:00:00.000Z"),
    );
    expect(nextUtcMidnight(new Date("2026-12-02T00:00:00.000Z"))).toEqual(
      new Date("2026-12-03T00:00:00.000Z"),
    );
  });

  it("utcDayKey is the ISO day", () => {
    expect(utcDayKey(new Date("2026-12-02T23:59:00.000Z"))).toBe("2026-12-02");
  });

  it("leaves no usage file behind when nothing was recorded", () => {
    const root = tmpRoot();
    expect(existsSync(`${dirs(root).staging}/usage.json`)).toBe(false);
  });
});

describe("full counting (P2-46)", () => {
  it("counts a call whose reply fails parsing (the tokens were spent)", async () => {
    const root = tmpRoot();
    const inner = {
      name: "fake",
      complete: async () => "<not json at all>",
      completeWithInfo: async () => ({
        model: "fake",
        finishReason: "stop",
        usage: { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        text: "<not json at all>",
      }),
    };
    const tracked = trackingProvider(inner, root, () => NOW);
    const text = await tracked.complete({
      task: "generate",
      system: "s",
      user: "u",
    });
    expect(text).toBe("<not json at all>");
    expect(usedTokensOn(root, "fake", DAY)).toBe(150);
  });

  it("counts a retried call: every attempt is recorded, the tokens of the one that ran are kept", async () => {
    const root = tmpRoot();
    let calls = 0;
    const provider = groqProvider({
      fetch: async () => {
        calls += 1;
        return calls === 1
          ? new Response("{}", { status: 429 })
          : jsonRes({
              choices: [{ message: { content: "{}" } }],
              usage: {
                prompt_tokens: 100,
                completion_tokens: 50,
                total_tokens: 150,
              },
            });
      },
      sleep: async () => {},
      now: () => NOW.getTime(),
    });
    const tracked = trackingProvider(provider, root, () => NOW);
    await expect(
      tracked.complete({ task: "generate", system: "s", user: "u" }),
    ).resolves.toBe("{}");
    expect(calls).toBe(2);
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(150);
    // both attempts are in the audit log: the rejected one with no tokens
    const record = loadUsage(root).days[DAY]?.[GENERATE_MODEL];
    expect(record?.calls).toHaveLength(2);
  });

  it("counts a call that fails after the response arrived (truncated)", async () => {
    const root = tmpRoot();
    const provider = groqProvider({
      fetch: async () =>
        jsonRes({
          choices: [
            {
              message: { content: '{"prompts":[{"text":' },
              finish_reason: "length",
            },
          ],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 8000,
            total_tokens: 8100,
          },
        }),
      sleep: async () => {},
      now: () => NOW.getTime(),
    });
    const tracked = trackingProvider(provider, root, () => NOW);
    await expect(
      tracked.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toBeInstanceOf(TruncatedError);
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(8100);
  });
});

describe("provider truth reconciliation (P2-46)", () => {
  // the real 429 body shape from the corp session, 2026-12-04
  const daily429 = () =>
    new Response(
      JSON.stringify({
        error: {
          message:
            "Rate limit reached for model openai/gpt-oss-120b on tokens per day (TPD): Limit 200000, Used 199118",
        },
      }),
      { status: 429, headers: { "retry-after": "3600" } },
    );

  it("the provider's numbers win: the running count and the limit are updated", async () => {
    const root = tmpRoot();
    // the under-counted local estimate from the corp session
    recordCall(root, GENERATE_MODEL, NOW, 104774);
    const provider = groqProvider({
      fetch: async () => daily429(),
      sleep: async () => {},
      now: () => NOW.getTime(),
    });
    const tracked = trackingProvider(provider, root, () => NOW);
    await expect(
      tracked.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toBeInstanceOf(DailyLimitError);
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(199118);
    expect(limitFor(root, GENERATE_MODEL)).toBe(200_000);
    expect(usageLine(root, NOW)).toContain("about 199118 of 200000");
  });

  it("reconciles from the x-ratelimit token headers when the body has no numbers", async () => {
    const root = tmpRoot();
    recordCall(root, GENERATE_MODEL, NOW, 1000);
    const provider = groqProvider({
      fetch: async () =>
        new Response("{}", {
          status: 429,
          headers: {
            "retry-after": "20m",
            "x-ratelimit-limit-tokens": "200000",
            "x-ratelimit-remaining-tokens": "900",
          },
        }),
      sleep: async () => {},
      now: () => NOW.getTime(),
    });
    const tracked = trackingProvider(provider, root, () => NOW);
    await expect(
      tracked.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toBeInstanceOf(DailyLimitError);
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(199_100);
    expect(limitFor(root, GENERATE_MODEL)).toBe(200_000);
  });

  it("does not reconcile from a per-minute 429's numbers", async () => {
    const root = tmpRoot();
    recordCall(root, GENERATE_MODEL, NOW, 104774);
    const provider = groqProvider({
      fetch: async () =>
        new Response(
          JSON.stringify({
            error: {
              message:
                "Rate limit reached on tokens per minute (TPM): Limit 8000, Used 8000",
            },
          }),
          { status: 429, headers: { "retry-after": "1" } },
        ),
      sleep: async () => {},
      now: () => NOW.getTime(),
    });
    const tracked = trackingProvider(provider, root, () => NOW);
    await expect(
      tracked.complete({ task: "generate", system: "s", user: "u" }),
    ).rejects.toBeInstanceOf(HttpError);
    // the local count and the table's limit stand
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(104774);
    expect(limitFor(root, GENERATE_MODEL)).toBe(200_000);
  });

  it("keeps counting on top of the provider's number after a reconciliation", async () => {
    const root = tmpRoot();
    reconcileProviderTruth(root, GENERATE_MODEL, NOW, {
      limitTokens: 200_000,
      usedTokens: 199_118,
    });
    recordCall(root, GENERATE_MODEL, NOW, 500);
    expect(usedTokensOn(root, GENERATE_MODEL, DAY)).toBe(199_618);
  });
});

describe("90% early stop (P2-46)", () => {
  const limit = DAILY_TOKEN_LIMITS[GENERATE_MODEL] as number;

  it("the early-stop fraction is a named constant at about 90%", () => {
    expect(DAILY_LIMIT_EARLY_STOP_FRACTION).toBeGreaterThan(0.85);
    expect(DAILY_LIMIT_EARLY_STOP_FRACTION).toBeLessThan(0.95);
  });

  it("fires when the tracked usage crosses the mark, with the next UTC midnight as the resume time", () => {
    const root = tmpRoot();
    recordCall(root, GENERATE_MODEL, NOW, Math.ceil(limit * 0.9));
    const early = earlyStopModel(root, NOW);
    expect(early).not.toBeNull();
    expect(early?.model).toBe(GENERATE_MODEL);
    expect(early?.resumeAt).toBe("2026-12-03T00:00:00.000Z");
  });

  it("does not fire under the mark", () => {
    const root = tmpRoot();
    recordCall(root, GENERATE_MODEL, NOW, Math.floor(limit * 0.5));
    expect(earlyStopModel(root, NOW)).toBeNull();
  });

  it("uses the provider's limit once it named one", () => {
    const root = tmpRoot();
    reconcileProviderTruth(root, GENERATE_MODEL, NOW, {
      limitTokens: 200_000,
      usedTokens: 100_000,
    });
    expect(earlyStopModel(root, NOW)).toBeNull();
    recordCall(root, GENERATE_MODEL, NOW, 90_000);
    expect(earlyStopModel(root, NOW)).not.toBeNull();
  });

  it("checkDailyLimit stops against the provider's limit once it named one", () => {
    const root = tmpRoot();
    reconcileProviderTruth(root, GENERATE_MODEL, NOW, {
      limitTokens: 200_000,
      usedTokens: 179_000,
    });
    expect(() =>
      checkDailyLimit(root, GENERATE_MODEL, NOW, MODEL_CALL_TOKENS_ESTIMATE),
    ).toThrow(UsageDailyLimitError);
  });

  it("the early-stop message names the numbers and the resume time", () => {
    const reason = earlyStopReason({
      model: GENERATE_MODEL,
      used: 190_000,
      limit: 200_000,
      resumeAt: "2026-12-03T00:00:00.000Z",
    });
    expect(reason).toContain("about 190000 of 200000");
    expect(reason).toContain("90% early-stop mark");
    expect(reason).toContain("Resume at 2026-12-03T00:00:00.000Z");
    expect(earlyStopNextStep("2026-12-03T00:00:00.000Z")).toContain(
      "rerun the same command after 2026-12-03T00:00:00.000Z",
    );
  });
});
