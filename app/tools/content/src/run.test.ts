import { existsSync, readFileSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FillStopError, fillOneDay } from "./fill.ts";
import {
  answersSystem,
  DRAFT_ANSWERS_PER_PROMPT,
  generate,
} from "./generate.ts";
import { contentHash } from "./hash.ts";
import { dirs, writeJsonInside } from "./paths.ts";
import {
  DAILY_TOKEN_LIMITS,
  DailyLimitError,
  fixtureProvider,
  GENERATE_MODEL,
  HttpError,
  providerFromEnv,
  RequestTooLargeError,
} from "./provider.ts";
import { sealReport } from "./report.ts";
import {
  classifyProviderStop,
  limitProbe,
  RUN_MAX_DAILY_WAITS,
  RUN_MAX_WAITS,
  RUN_MINUTE_WAIT_MS,
  run,
  waitMsFor,
} from "./run.ts";
import { tmpRoot } from "./testkit.ts";
import { drawTopics, TOPIC_POOL, usedTopics } from "./topics.ts";
import {
  limitFor,
  nextUtcMidnight,
  recordCall,
  trackingProvider,
  UsageDailyLimitError,
  usedTokensOn,
  utcDayKey,
} from "./usage.ts";
import {
  type Issue,
  RecheckUnavailableError,
  type VerifyReport,
} from "./verify.ts";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0003";

const chatBody = (content: string, finishReason = "stop") => ({
  choices: [{ message: { content }, finish_reason: finishReason }],
  usage: { prompt_tokens: 120, completion_tokens: 900, total_tokens: 1020 },
});

/** One queued provider reply: a 200 body unless a status says otherwise. */
interface Reply {
  status?: number;
  body: unknown;
}

/**
 * A Groq provider whose replies come from the given list, in order. The run
 * tests use it only for the generate calls a fresh day needs.
 */
const fakeGroq = (replies: Reply[]) => {
  const requests: Record<string, unknown>[] = [];
  let fakeNow = Date.now();
  const provider = providerFromEnv(
    { GROQ_API_KEY: KEY },
    {
      fetch: async (_url, init) => {
        requests.push(
          JSON.parse(String(init?.body)) as Record<string, unknown>,
        );
        const reply = replies.shift();
        if (reply === undefined) throw new Error("no fake reply left");
        return new Response(JSON.stringify(reply.body), {
          status: reply.status ?? 200,
        });
      },
      sleep: async (ms: number) => {
        fakeNow += ms;
      },
      now: () => fakeNow,
    },
  );
  if (!provider) throw new Error("no provider");
  return { provider, requests };
};

/** The prompts call's reply for a day, straight from the fixture provider. */
const goodPromptsReply = (dayId: string): Promise<string> =>
  fixtureProvider().complete({
    task: "generate",
    system: "prompts",
    user: `Day ${dayId}. Topic seeds for the seven prompts:`,
  });

/** One prompt's answers reply, straight from the fixture provider (D-109). */
const goodAnswersReply = (promptText: string): Promise<string> =>
  fixtureProvider().complete({
    task: "generate",
    system: answersSystem(DRAFT_ANSWERS_PER_PROMPT),
    user: `Prompt: ${promptText}`,
  });

/** The bodies of one full day under the two-stage flow, queued in call order. */
const dayBodies = async (dayId: string): Promise<Reply[]> => {
  const prompts = await goodPromptsReply(dayId);
  const texts = (
    JSON.parse(prompts) as { prompts: { text: string }[] }
  ).prompts.map((p) => p.text);
  const answers = await Promise.all(
    texts.map((t) => goodAnswersReply(t).then((c) => ({ body: chatBody(c) }))),
  );
  return [{ body: chatBody(prompts) }, ...answers];
};

/** A top-up reply with n genuinely new answers, tagged so rounds stay distinct. */
const topUpReply = (tag: string, n = 3): Reply => ({
  body: chatBody(
    JSON.stringify({
      answers: Array.from({ length: n }, (_, i) => ({
        display: `Fresh ${tag} answer ${i + 1}`,
        aliases: [`fresh-${tag}-${i + 1}`],
        tier: "baseline",
        estShare: 0.05,
        sources: [{ url: "https://example.com/fresh", title: "Fresh" }],
      })),
    }),
  ),
});

/** An answers reply for a redrafted prompt, n distinct answers. */
const redraftAnswersReply = (prefix: string, n = 18): Reply => ({
  body: chatBody(
    JSON.stringify({
      answers: Array.from({ length: n }, (_, i) => ({
        display: `${prefix} ${i + 1}`,
        aliases: [`${prefix.toLowerCase().replace(/\s+/g, "-")}-${i + 1}`],
        tier: "baseline",
        estShare: 0.05,
        sources: [{ url: "https://example.com/redraft", title: "Redraft" }],
      })),
    }),
  ),
});

/**
 * The two replies one redraft of the named day needs: the single-prompt text
 * call (about the topic the deterministic draw assigns) and its answers call.
 */
const redraftReplies = (
  root: string,
  dayId: string,
  prefix: string,
  finalRepair = false,
): Reply[] => {
  const pool = finalRepair
    ? TOPIC_POOL.filter(
        (t) => t.category === "software" || t.category === "tools",
      )
    : TOPIC_POOL;
  const topic = drawTopics(dayId, usedTopics(root), pool)[0];
  if (topic === undefined) throw new Error("fixture");
  return [
    {
      body: chatBody(
        JSON.stringify({
          prompts: [
            {
              text: `Name a fixture redraft zztone ${prefix}`,
              category: topic.category,
              evergreen: true,
              accessible: true,
            },
          ],
        }),
      ),
    },
    redraftAnswersReply(prefix),
  ];
};

/** Valid counts with every prompt at n. */
const allValid = (n = 12): Record<number, number> =>
  Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((p) => [p, n]));

/** Valid counts with only the named prompt under the 12 minimum. */
const thinAt = (position: number, valid: number): Record<number, number> => ({
  ...allValid(12),
  [position]: valid,
});

interface VerifyScript {
  /** Valid answers by prompt position; unused when the script throws instead. */
  valid?: Record<number, number>;
  /** Extra fatal issues that keep the day failing despite the counts. */
  issues?: Issue[];
  /** When set, the verify call throws this error instead of returning. */
  throwable?: unknown;
}

/**
 * A verify stand-in wired the way the cli wires it: returns the scripted
 * counts and writes the sealed report to staging. A day's queue is reused
 * from its last entry once it runs out.
 */
const verifyFake = (root: string, perDay: Record<string, VerifyScript[]>) => {
  const calls: { dayId: string; valid: Record<number, number> }[] = [];
  const verify = async (day: Day): Promise<VerifyReport> => {
    const queue = perDay[day.dayId] ?? [];
    const script = queue.length > 1 ? queue.shift() : queue[0];
    if (script === undefined) {
      throw new Error(`no verify script left for ${day.dayId}`);
    }
    if (script.throwable !== undefined) throw script.throwable;
    const valid = script.valid ?? {};
    const validAnswers: Record<string, number> = {};
    const issues: Issue[] = [...(script.issues ?? [])];
    for (const p of day.prompts) {
      const n = valid[p.position] ?? 0;
      validAnswers[p.id] = n;
      if (n < 12) {
        issues.push({
          code: "too_few_valid_answers",
          promptId: p.id,
          message: `${n} valid answers, need 12`,
        });
      }
    }
    const body = {
      dayId: day.dayId,
      contentVersion: day.contentVersion,
      contentHash: contentHash(day.prompts),
      passed: issues.length === 0,
      providers: ["fixture"],
      validAnswers,
      issues,
      dropped: [],
      loadedPages: {},
      verifiedAt: "2026-12-01T00:00:00.000Z",
    };
    const report = { ...body, seal: sealReport(body) };
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, report);
    calls.push({ dayId: day.dayId, valid });
    return report;
  };
  return { verify, calls };
};

/** Stages one fixture day with a plain generate call, before the run. */
const stageFixtureDay = async (root: string, dayId: string): Promise<Day> => {
  const run1 = fakeGroq(await dayBodies(dayId));
  await generate(root, {
    provider: run1.provider,
    from: dayId,
    days: 1,
    firstNumber: 1,
  });
  return DaySchema.parse(
    JSON.parse(readFileSync(`${dirs(root).stagingDays}/${dayId}.json`, "utf8")),
  );
};

/** A fake clock and sleep for the run: the sleep advances the clock. */
const fakeClock = () => {
  let t = 1_760_000_000_000;
  const sleeps: number[] = [];
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
    sleeps,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("classifyProviderStop (P2-43)", () => {
  const now = 1_760_000_000_000;

  it("classifies the local daily stop with its resume time", () => {
    const e = new UsageDailyLimitError(
      "daily token limit",
      new Date(now + 300_000).toISOString(),
      "qwen/qwen3.8-27b",
    );
    const stop = classifyProviderStop(e, now);
    expect(stop).toMatchObject({ kind: "daily", resumeAtMs: now + 300_000 });
    expect(stop?.label).toContain("qwen/qwen3.8-27b");
  });

  it("classifies the provider's daily 429, with and without an estimate", () => {
    const withEstimate = new DailyLimitError("daily limit reached");
    withEstimate.retryAfterMs = 5_000_000;
    expect(classifyProviderStop(withEstimate, now)).toMatchObject({
      kind: "daily",
      resumeAtMs: now + 5_000_000,
    });
    const without = new DailyLimitError("daily limit reached");
    without.retryAfterMs = null;
    expect(classifyProviderStop(without, now)).toMatchObject({
      kind: "daily",
      resumeAtMs: null,
    });
  });

  it("classifies a per-minute 429 and refuses the too-large class", () => {
    const perMinute = new HttpError(429, { retryAfterMs: 30_000 });
    expect(classifyProviderStop(perMinute, now)).toMatchObject({
      kind: "per-minute",
      resumeAtMs: now + 30_000,
    });
    expect(
      classifyProviderStop(new RequestTooLargeError("too large"), now),
    ).toBeNull();
    expect(classifyProviderStop(new HttpError(500), now)).toBeNull();
  });

  it("classifies the second-model stop: waitable when it names a time, a person stop when it does not", () => {
    const waitable = new RecheckUnavailableError(
      "the second-model check is unavailable at the provider. Resume after 2026-12-04T10:00:00.000Z",
      "2026-12-04T10:00:00.000Z",
    );
    expect(classifyProviderStop(waitable, now)).toMatchObject({
      kind: "per-minute",
    });
    const daily = new RecheckUnavailableError(
      "the second-model check is unavailable at the provider. Resume after the provider's daily reset",
      null,
    );
    expect(classifyProviderStop(daily, now)).toMatchObject({ kind: "daily" });
    const permanent = new RecheckUnavailableError(
      "the request itself must get smaller. There is nothing to wait for",
      null,
    );
    expect(classifyProviderStop(permanent, now)).toBeNull();
  });
});

describe("waitMsFor (P2-43)", () => {
  const now = 1_760_000_000_000;

  it("waits until the provider's estimate while it is still ahead of the clock", () => {
    expect(
      waitMsFor({ kind: "daily", resumeAtMs: now + 300_000, label: "x" }, now),
    ).toBe(300_000);
    expect(
      waitMsFor(
        { kind: "per-minute", resumeAtMs: now + 30_000, label: "x" },
        now,
      ),
    ).toBe(30_000);
  });

  it("falls back to the next UTC midnight for a daily limit past its estimate", () => {
    const midnight = nextUtcMidnight(new Date(now)).getTime();
    expect(
      waitMsFor({ kind: "daily", resumeAtMs: now - 1, label: "x" }, now),
    ).toBe(midnight - now);
    expect(
      waitMsFor({ kind: "daily", resumeAtMs: null, label: "x" }, now),
    ).toBe(midnight - now);
  });

  it("never waits past one UTC day for a daily reset (P2-53)", () => {
    expect(
      waitMsFor(
        { kind: "daily", resumeAtMs: now + 5 * 86_400_000, label: "x" },
        now,
      ),
    ).toBe(86_400_000);
  });

  it("falls back to one per-minute window when the provider gave no estimate", () => {
    expect(
      waitMsFor({ kind: "per-minute", resumeAtMs: now - 1, label: "x" }, now),
    ).toBe(RUN_MINUTE_WAIT_MS);
    expect(
      waitMsFor({ kind: "per-minute", resumeAtMs: null, label: "x" }, now),
    ).toBe(RUN_MINUTE_WAIT_MS);
  });
});

describe("limitProbe (P2-43)", () => {
  it("reports cleared when the tiny call succeeds", async () => {
    const probe = limitProbe({
      name: "fake",
      complete: async () => '{"ok":true}',
    });
    expect(await probe()).toBe(true);
  });

  it("reports still limited on a 429 or the local daily stop, cleared on anything else", async () => {
    const limited = limitProbe({
      name: "fake",
      complete: async () => {
        throw new HttpError(429);
      },
    });
    expect(await limited()).toBe(false);
    const daily = limitProbe({
      name: "fake",
      complete: async () => {
        throw new UsageDailyLimitError(
          "daily",
          "2026-12-05T00:00:00.000Z",
          "m",
        );
      },
    });
    expect(await daily()).toBe(false);
    const other = limitProbe({
      name: "fake",
      complete: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(await other()).toBe(true);
  });
});

describe("content:run (P2-43)", () => {
  it("runs the range: day 1 staged and passing, day 2 generated, both pass", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run1 = fakeGroq(await dayBodies("2026-12-03"));
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
      "2026-12-03": [{ valid: allValid(12) }],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.nextStep).toBeNull();
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toMatchObject({
      status: "passed",
      steps: ["verify"],
    });
    expect(result.results[1]).toMatchObject({
      dayId: "2026-12-03",
      status: "passed",
      steps: ["generate", "verify"],
    });
    expect(result.summary).toContain("Range finished.");
    expect(existsSync(`${dirs(root).staging}/run-summary.md`)).toBe(true);
  });

  it("numbers the days from the day id when the window starts mid-sequence (P2-69)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const g = fakeGroq([
      ...(await dayBodies("2026-12-21")),
      ...(await dayBodies("2026-12-22")),
    ]);
    const v = verifyFake(root, {
      "2026-12-21": [{ valid: allValid(12) }],
      "2026-12-22": [{ valid: allValid(12) }],
    });
    const result = await run(root, {
      provider: g.provider,
      from: "2026-12-21",
      days: 2,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    const staged = (dayId: string): Day =>
      DaySchema.parse(
        JSON.parse(
          readFileSync(`${dirs(root).stagingDays}/${dayId}.json`, "utf8"),
        ),
      );
    // 2026-12-21 is Hebbel number 20, not the first day of the window.
    expect(staged("2026-12-21").number).toBe(20);
    expect(staged("2026-12-22").number).toBe(21);
  });

  it("refuses a window that starts before the first Hebbel day, before any provider call (P2-69)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const g = fakeGroq([]);
    await expect(
      run(root, {
        provider: g.provider,
        from: "2026-12-01",
        days: 1,
        verify: verifyFake(root, {}).verify,
      }),
    ).rejects.toThrow(/2026-12-01/);
  });

  it("skips a passing day on a rerun, without provider calls or verify calls", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const first = fakeGroq([]);
    const v1 = verifyFake(root, { "2026-12-02": [{ valid: allValid(12) }] });
    await run(root, {
      provider: first.provider,
      from: "2026-12-02",
      days: 1,
      verify: v1.verify,
    });
    const rerun = fakeGroq([]);
    const v2 = verifyFake(root, {});
    const result = await run(root, {
      provider: rerun.provider,
      from: "2026-12-02",
      days: 1,
      verify: v2.verify,
    });
    expect(rerun.requests).toHaveLength(0);
    expect(v2.calls).toHaveLength(0);
    expect(result.results[0]).toMatchObject({ status: "skipped", steps: [] });
  });

  it("waits out the daily limit until the provider's estimate, re-probes and retries", async () => {
    const printed: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    const resumeAt = new Date(clock.now() + 300_000).toISOString();
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {
      "2026-12-02": [
        {
          throwable: new UsageDailyLimitError(
            "daily token limit for qwen/qwen3.8-27b",
            resumeAt,
            "qwen/qwen3.8-27b",
          ),
        },
        { valid: allValid(12) },
      ],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
      probe: async () => true,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(clock.sleeps).toEqual([300_000]);
    expect(result.waits).toBe(1);
    expect(result.results[0]).toMatchObject({ status: "passed" });
    const text = printed.join("\n");
    expect(text).toContain("daily");
    expect(text).toContain(resumeAt);
    expect(text).toContain("wait 1 of 20");
  });

  it("waits out a per-minute limit for the Retry-After the provider asked for", async () => {
    const printed: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a) => {
      printed.push(a.map(String).join(" "));
    });
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {
      "2026-12-02": [
        { throwable: new HttpError(429, { retryAfterMs: 30_000 }) },
        { valid: allValid(12) },
      ],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
      probe: async () => true,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(clock.sleeps).toEqual([30_000]);
    expect(result.waits).toBe(1);
    expect(result.results[0]).toMatchObject({ status: "passed" });
    expect(printed.join("\n")).toContain("per-minute");
    expect(printed.join("\n")).toContain("30s");
  });

  it("re-probes and waits again when the limit has not cleared yet", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {
      "2026-12-02": [
        { throwable: new HttpError(429, { retryAfterMs: 30_000 }) },
        { valid: allValid(12) },
      ],
    });
    let probeCalls = 0;
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
      probe: async () => {
        probeCalls += 1;
        return probeCalls > 1;
      },
      now: clock.now,
      sleep: clock.sleep,
    });
    // the estimate, then the fallback window once the estimate had passed
    expect(clock.sleeps).toEqual([30_000, RUN_MINUTE_WAIT_MS]);
    expect(result.waits).toBe(2);
    expect(result.results[0]).toMatchObject({ status: "passed" });
  });

  it("stops at the total wait cap when the limit never clears", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {
      "2026-12-02": [
        { throwable: new HttpError(429, { retryAfterMs: 1_000 }) },
      ],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
      probe: async () => false,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(clock.sleeps).toHaveLength(RUN_MAX_WAITS);
    expect(result.waits).toBe(RUN_MAX_WAITS);
    expect(result.stopped).toContain("did not clear after 20 waits");
    expect(result.nextStep).toContain("rerun the same command later");
    expect(result.results[0]).toMatchObject({ dayId: "2026-12-02" });
  });

  it("stops at the daily wait cap when the daily limit outlives its own estimate", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {
      "2026-12-02": [
        {
          throwable: new UsageDailyLimitError(
            "daily token limit",
            new Date(clock.now() + 300_000).toISOString(),
            "qwen/qwen3.8-27b",
          ),
        },
      ],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
      probe: async () => false,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(clock.sleeps).toHaveLength(RUN_MAX_DAILY_WAITS);
    expect(result.stopped).toContain("daily limit did not clear after 2 waits");
    expect(result.nextStep).toContain("rerun the same command later");
  });

  it("stops the whole run when a day fails after its budget, with one next step", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run1 = fakeGroq(await dayBodies("2026-12-02"));
    const dup: VerifyScript = {
      valid: allValid(12),
      issues: [
        { code: "duplicate_prompt", message: "same text as 2026-11-01-1" },
      ],
    };
    const v = verifyFake(root, { "2026-12-02": [dup] });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "failed",
    });
    expect(result.stopped).toContain(
      "still fails after its full repair budget",
    );
    expect(result.nextStep).toContain(
      "content/staging/reports/2026-12-02.json",
    );
    // day 2 never started: exactly one day of generate calls ran
    expect(run1.requests).toHaveLength(8);
    expect(result.summary).toContain("Next step:");
  });

  it("stops at the redraft cap with the manual redraft command as the next step", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run1 = fakeGroq([
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-02", "one"),
      topUpReply("two"),
      ...redraftReplies(root, "2026-12-02", "two", true),
      topUpReply("three"),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: thinAt(5, 7) }],
    });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.capped).toHaveLength(1);
    expect(result.stopped).toContain("used its 2 redrafts");
    expect(result.nextStep).toContain(
      "npm run content:generate -- --redraft-prompt 2026-12-02 5",
    );
    expect(run1.requests).toHaveLength(7);
  });

  it("stops on a guide clash in an already-staged day before spending a token", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root, "2026-12-02");
    const p = day.prompts[0];
    const a = p?.answers[0];
    if (!p || !a) throw new Error("fixture");
    a.display = "Pinecone";
    writeJsonInside(
      dirs(root).staging,
      `${dirs(root).stagingDays}/2026-12-02.json`,
      day,
    );
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {});
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    expect(v.calls).toHaveLength(0);
    expect(run1.requests).toHaveLength(0);
    expect(result.results).toHaveLength(0);
    expect(result.stopped).toContain("guide example panel");
    expect(result.stopped).toContain("Pinecone");
    expect(result.nextStep).toContain("redraft-prompt 2026-12-02");
  });

  it("stops on a guide clash in a freshly generated day after it passes", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const prompts = await goodPromptsReply("2026-12-02");
    const texts = (
      JSON.parse(prompts) as { prompts: { text: string }[] }
    ).prompts.map((p) => p.text);
    const clashAnswers = JSON.stringify({
      answers: Array.from({ length: 18 }, (_, i) => ({
        display: i === 0 ? "Pinecone" : `Clash answer ${i}`,
        aliases: [`clash-${i}`],
        tier: "baseline",
        estShare: 0.05,
        sources: [{ url: "https://example.com/clash", title: "Clash" }],
      })),
    });
    const otherAnswers = await Promise.all(
      texts.slice(1).map(async (t) => ({
        body: chatBody(await goodAnswersReply(t)),
      })),
    );
    const run1 = fakeGroq([
      { body: chatBody(prompts) },
      { body: chatBody(clashAnswers) },
      ...otherAnswers,
    ]);
    const v = verifyFake(root, { "2026-12-02": [{ valid: allValid(12) }] });
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({ status: "passed" });
    expect(result.stopped).toContain("guide example panel");
    expect(result.nextStep).toContain("redraft-prompt 2026-12-02");
  });

  it("never publishes: no content/days and no bank after a run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run1 = fakeGroq([]);
    const v = verifyFake(root, { "2026-12-02": [{ valid: allValid(12) }] });
    await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    const d = dirs(root);
    expect(existsSync(d.days)).toBe(false);
    expect(existsSync(d.bank)).toBe(false);
    expect(existsSync(d.stagingDays)).toBe(true);
  });

  it("carries the provider error on FillStopError so the run can classify it", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const original = new UsageDailyLimitError(
      "daily token limit",
      "2026-12-05T00:00:00.000Z",
      "qwen/qwen3.8-27b",
    );
    const v = verifyFake(root, { "2026-12-02": [{ throwable: original }] });
    let caught: unknown = null;
    try {
      await fillOneDay(root, "2026-12-02", 1, {
        provider: fakeGroq([]).provider,
        from: "2026-12-02",
        days: 1,
        verify: v.verify,
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(FillStopError);
    expect((caught as FillStopError).providerError).toBe(original);
  });

  it("stops before the first day when the tracked usage crosses the early-stop mark (P2-46)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const clock = fakeClock();
    const limit = DAILY_TOKEN_LIMITS[GENERATE_MODEL] as number;
    recordCall(
      root,
      GENERATE_MODEL,
      new Date(clock.now()),
      Math.ceil(limit * 0.95),
    );
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {});
    const result = await run(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
      now: clock.now,
      sleep: clock.sleep,
    });
    // the stop happened before any day started: no provider calls, no verify
    expect(run1.requests).toHaveLength(0);
    expect(v.calls).toHaveLength(0);
    expect(result.results).toHaveLength(0);
    expect(result.stopped).toContain("90% early-stop mark");
    expect(result.stopped).toContain(
      nextUtcMidnight(new Date(clock.now())).toISOString(),
    );
    expect(result.nextStep).toContain("rerun the same command after");
  });

  it("stops before a provider-limit wait when the provider's truth crosses the early-stop mark (P2-46)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const clock = fakeClock();
    // day 1 passes on its staged report; day 2's first call hits the
    // provider's daily 429, whose numbers reconcile the tracker past the
    // early-stop mark — so the run stops before waiting, not after 20 waits
    const run1 = fakeGroq([
      {
        status: 429,
        body: {
          error: {
            message:
              "Rate limit reached for model openai/gpt-oss-120b on tokens per day (TPD): Limit 200000, Used 199118",
          },
        },
      },
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
      "2026-12-03": [{ valid: allValid(12) }],
    });
    const tracked = trackingProvider(
      run1.provider,
      root,
      () => new Date(clock.now()),
    );
    const result = await run(root, {
      provider: tracked,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
      probe: async () => true,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toMatchObject({ status: "passed" });
    expect(result.stopped).toContain("90% early-stop mark");
    expect(result.stopped).toContain("Resume at");
    // no wait-retry cycle ran: the early stop came first
    expect(result.waits).toBe(0);
    // the provider's numbers won: the running count and the limit
    expect(
      usedTokensOn(root, GENERATE_MODEL, utcDayKey(new Date(clock.now()))),
    ).toBe(199118);
    expect(limitFor(root, GENERATE_MODEL)).toBe(200_000);
  });
});
