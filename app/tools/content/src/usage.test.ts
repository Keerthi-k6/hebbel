import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dirs } from "./paths.ts";
import {
  DAILY_TOKEN_LIMITS,
  RECHECK_MAX_COMPLETION_TOKENS,
  RECHECK_MODEL,
} from "./provider.ts";
import { tmpRoot } from "./testkit.ts";
import {
  checkDailyLimit,
  loadUsage,
  nextUtcMidnight,
  recordCall,
  trackingProvider,
  UsageDailyLimitError,
  usageLine,
  usedTokensOn,
  utcDayKey,
} from "./usage.ts";

const NOW = new Date("2026-12-02T10:00:00.000Z");
const DAY = "2026-12-02";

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

  it("lets a call through that fits the limit", () => {
    const root = tmpRoot();
    recordCall(root, RECHECK_MODEL, NOW, limit - RECHECK_MAX_COMPLETION_TOKENS);
    expect(() =>
      checkDailyLimit(root, RECHECK_MODEL, NOW, RECHECK_MAX_COMPLETION_TOKENS),
    ).not.toThrow();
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
