import { existsSync, readFileSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dayPasses,
  FAILED_SUBJECT_TOPUP_ROUNDS,
  FAILED_SUBJECTS_PER_SLOT,
  FILL_MAX_CONSECUTIVE_FAILED,
  fill,
  fillRange,
  hebbelNumberOf,
  REDRAFT_MAX_PER_PROMPT,
  WEAK_ROUND_MIN,
} from "./fill.ts";
import {
  answersSystem,
  DRAFT_ANSWERS_PER_PROMPT,
  generate,
} from "./generate.ts";
import { contentHash } from "./hash.ts";
import { ContentError, dirs, writeJsonInside } from "./paths.ts";
import {
  DAILY_TOKEN_LIMITS,
  fixtureProvider,
  GENERATE_MODEL,
  providerFromEnv,
} from "./provider.ts";
import { sealReport } from "./report.ts";
import { tmpRoot } from "./testkit.ts";
import {
  drawTopics,
  loadFailedSubjects,
  recordFailedSubject,
  TOPIC_POOL,
  usedTopics,
} from "./topics.ts";
import { recordCall } from "./usage.ts";
import {
  type Issue,
  RecheckUnavailableError,
  type VerifyReport,
} from "./verify.ts";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0001";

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
 * A Groq provider whose replies come from the given list, in order. A 400
 * reply exercises the permanent-error path (the P2-20 class).
 */
const fakeGroq = (replies: Reply[]) => {
  const requests: Record<string, unknown>[] = [];
  const sleeps: number[] = [];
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
        sleeps.push(ms);
        fakeNow += ms;
      },
      now: () => fakeNow,
    },
  );
  if (!provider) throw new Error("no provider");
  return { provider, requests, sleeps };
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
 * The prefix keeps repeated redrafts of one slot textually distinct.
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
  /** Valid answers by prompt position. */
  valid: Record<number, number>;
  /** Extra fatal issues that keep the day failing despite the counts. */
  issues?: Issue[];
  /**
   * When set, the verify call throws a RecheckUnavailableError with this
   * message instead of returning a report: the provider-stop path (D-112).
   */
  error?: string;
}

/**
 * A verify stand-in wired the way the cli wires it: returns the scripted
 * counts and writes the sealed report to staging, so the skip check and the
 * top-up's staleness gate see it. A day's queue is reused from its last entry
 * once it runs out, so "always fails" is one entry.
 */
const verifyFake = (root: string, perDay: Record<string, VerifyScript[]>) => {
  const calls: { dayId: string; valid: Record<number, number> }[] = [];
  const verify = async (day: Day): Promise<VerifyReport> => {
    const queue = perDay[day.dayId] ?? [];
    const script = queue.length > 1 ? queue.shift() : queue[0];
    if (script === undefined) {
      throw new Error(`no verify script left for ${day.dayId}`);
    }
    if (script.error !== undefined) {
      throw new RecheckUnavailableError(script.error, null);
    }
    const validAnswers: Record<string, number> = {};
    const issues: Issue[] = [...(script.issues ?? [])];
    for (const p of day.prompts) {
      const valid = script.valid[p.position] ?? 0;
      validAnswers[p.id] = valid;
      if (valid < 12) {
        issues.push({
          code: "too_few_valid_answers",
          promptId: p.id,
          message: `${valid} valid answers, need 12`,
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
    calls.push({ dayId: day.dayId, valid: script.valid });
    return report;
  };
  return { verify, calls };
};

/** Stages one fixture day with a plain generate call, before the fill run. */
const stageFixtureDay = async (root: string, dayId: string): Promise<Day> => {
  const run = fakeGroq(await dayBodies(dayId));
  await generate(root, {
    provider: run.provider,
    from: dayId,
    days: 1,
    firstNumber: 1,
  });
  return DaySchema.parse(
    JSON.parse(readFileSync(`${dirs(root).stagingDays}/${dayId}.json`, "utf8")),
  );
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hebbelNumberOf (P2-69)", () => {
  it("counts whole days from 2026-12-01, so 2026-12-02 is number 1", () => {
    expect(hebbelNumberOf("2026-12-02")).toBe(1);
    expect(hebbelNumberOf("2026-12-15")).toBe(14);
    expect(hebbelNumberOf("2026-12-20")).toBe(19);
    expect(hebbelNumberOf("2026-12-21")).toBe(20);
    // Across the month and year ends.
    expect(hebbelNumberOf("2027-01-01")).toBe(31);
    expect(hebbelNumberOf("2027-03-01")).toBe(31 + 31 + 28);
  });

  it("refuses a day before 2026-12-02 and names it", () => {
    expect(() => hebbelNumberOf("2026-12-01")).toThrow(ContentError);
    expect(() => hebbelNumberOf("2026-12-01")).toThrow(/2026-12-01/);
    expect(() => hebbelNumberOf("2026-11-30")).toThrow(/2026-11-30/);
  });

  it("refuses a malformed day id", () => {
    expect(() => hebbelNumberOf("12-02")).toThrow(ContentError);
  });
});

describe("fillRange (D-112)", () => {
  it("expands to n consecutive days, or only day k with --number", () => {
    expect(fillRange("2026-12-02", 3)).toEqual([
      { dayId: "2026-12-02", number: 1 },
      { dayId: "2026-12-03", number: 2 },
      { dayId: "2026-12-04", number: 3 },
    ]);
    expect(fillRange("2026-12-02", 3, 2)).toEqual([
      { dayId: "2026-12-03", number: 2 },
    ]);
  });

  it("numbers a window that resumes mid-sequence from the day id, not from 1 (P2-69)", () => {
    expect(fillRange("2026-12-21", 3)).toEqual([
      { dayId: "2026-12-21", number: 20 },
      { dayId: "2026-12-22", number: 21 },
      { dayId: "2026-12-23", number: 22 },
    ]);
  });

  it("keeps --number k as the position in the window, stamping the day's own number (P2-69)", () => {
    expect(fillRange("2026-12-18", 4, 3)).toEqual([
      { dayId: "2026-12-20", number: 19 },
    ]);
  });

  it("rejects a bad range before any provider call", () => {
    expect(() => fillRange("12-01", 3)).toThrow(/--from/);
    expect(() => fillRange("2026-12-02", 0)).toThrow(/--days/);
    expect(() => fillRange("2026-12-02", 3, 4)).toThrow(/--number/);
    expect(() => fillRange("2026-12-02", 3, 0)).toThrow(/--number/);
  });

  it("refuses a window that starts before the first Hebbel day, naming it (P2-69)", () => {
    expect(() => fillRange("2026-12-01", 3)).toThrow(/2026-12-01/);
    expect(() => fillRange("2026-11-30", 1)).toThrow(ContentError);
  });
});

describe("dayPasses (D-112)", () => {
  // Only the two fields dayPasses reads; the rest of the report is irrelevant
  // to the skip decision, so the cast goes through unknown.
  const report = (valid: number, passed = true) =>
    ({
      passed,
      validAnswers: { "2026-12-02-1": valid },
    }) as unknown as VerifyReport;

  it("needs the sealed report to pass and every prompt at 12", () => {
    expect(dayPasses(report(12))).toBe(true);
    expect(dayPasses(report(11))).toBe(false);
    expect(dayPasses(report(12, false))).toBe(false);
  });
});

describe("content:fill (D-112)", () => {
  it("runs the full chain for a fresh day: generate, verify, pass", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq(await dayBodies("2026-12-02"));
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "passed",
      steps: ["generate", "verify"],
    });
    expect(run.requests).toHaveLength(8);
    expect(v.calls).toHaveLength(1);
    expect(existsSync(`${dirs(root).stagingDays}/2026-12-02.json`)).toBe(true);
    expect(existsSync(`${dirs(root).stagingReports}/2026-12-02.json`)).toBe(
      true,
    );
  });

  it("skips a day whose sealed report already passes, without provider calls", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const first = fakeGroq(await dayBodies("2026-12-02"));
    const v1 = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
    });
    await fill(root, {
      provider: first.provider,
      from: "2026-12-02",
      days: 1,
      verify: v1.verify,
    });
    // The rerun has no replies left and the verify fake throws if called: a
    // pass proves the skipped day burned no model call and no source read.
    const rerun = fakeGroq([]);
    const v2 = verifyFake(root, {});
    const result = await fill(root, {
      provider: rerun.provider,
      from: "2026-12-02",
      days: 1,
      verify: v2.verify,
    });
    expect(rerun.requests).toHaveLength(0);
    expect(v2.calls).toHaveLength(0);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "skipped",
      steps: [],
    });
    expect(result.results[0]?.valid[0]).toEqual({ position: 1, valid: 12 });
  });

  it("with --number k processes only day k of the window and stamps the day's own number (P2-69)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq(await dayBodies("2026-12-20"));
    const v = verifyFake(root, {
      "2026-12-20": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-18",
      days: 4,
      number: 3,
      verify: v.verify,
    });
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.dayId).toBe("2026-12-20");
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-18.json`)).toBe(false);
    expect(existsSync(`${d.stagingDays}/2026-12-20.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-21.json`)).toBe(false);
    const staged = DaySchema.parse(
      JSON.parse(readFileSync(`${d.stagingDays}/2026-12-20.json`, "utf8")),
    );
    // The day carries its Hebbel number; the resume hint keeps the window
    // position, so the same command reproduces the same single day.
    expect(staged.number).toBe(19);
    expect(result.number).toBe(3);
    expect(result.summary).toContain(
      "Run: --from 2026-12-18 --days 4 --number 3",
    );
  });

  it("redrafts at once after a top-up round that gains fewer than 3 valid answers, and passes after the re-verify", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root, "2026-12-02");
    const run = fakeGroq([
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-02", "one"),
    ]);
    // verify calls: initial, after the top-up (still 2 valid: the round gained
    // nothing, so it is weak), after the redraft (passes)
    const v = verifyFake(root, {
      "2026-12-02": [
        { valid: thinAt(5, 2) },
        { valid: thinAt(5, 2) },
        { valid: allValid(12) },
      ],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "passed",
      steps: ["verify", "top-up p5 x1", "verify", "redraft p5 x1", "verify"],
    });
    // one top-up call, then the redraft's two calls: no second top-up round
    expect(run.requests).toHaveLength(3);
    const staged = DaySchema.parse(
      JSON.parse(
        readFileSync(`${dirs(root).stagingDays}/2026-12-02.json`, "utf8"),
      ),
    );
    expect(staged.prompts[4]?.text).toBe("Name a fixture redraft zztone one");
    // the other six prompts are untouched
    expect(staged.prompts[0]?.text).toBe(day.prompts[0]?.text);
  });

  it("redrafts at once after a round that merges fewer than 3 new distinct answers, instead of a second top-up round", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run = fakeGroq([
      topUpReply("one", 2),
      ...redraftReplies(root, "2026-12-02", "one"),
    ]);
    // verify calls: initial, after the top-up (the two merged answers did not
    // lift the prompt: the round is weak), after the redraft
    const v = verifyFake(root, {
      "2026-12-02": [
        { valid: thinAt(1, 10) },
        { valid: thinAt(1, 10) },
        { valid: allValid(12) },
      ],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "passed",
      steps: ["verify", "top-up p1 x1", "verify", "redraft p1 x1", "verify"],
    });
    expect(v.calls).toHaveLength(3);
    // one top-up call, then the redraft's two calls: no second top-up round
    expect(run.requests).toHaveLength(3);
  });

  it("does not redraft after a strong top-up round", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run = fakeGroq([topUpReply("one")]);
    const v = verifyFake(root, {
      "2026-12-02": [
        { valid: thinAt(1, 10) },
        { valid: { ...allValid(12), 1: 13 } },
      ],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "passed",
      steps: ["verify", "top-up p1 x1", "verify"],
    });
    expect(run.requests).toHaveLength(1);
  });

  it("records a day that fails after its full budget and runs the next days", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq([
      ...(await dayBodies("2026-12-02")),
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-02", "one"),
      topUpReply("two"),
      ...redraftReplies(root, "2026-12-02", "two"),
      ...(await dayBodies("2026-12-03")),
      ...(await dayBodies("2026-12-04")),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: thinAt(5, 2) }],
      "2026-12-03": [{ valid: allValid(12) }],
      "2026-12-04": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 3,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "failed",
      // D-116: the redrafted subject gets one top-up round; still under the
      // hopeless bar, it is the slot's second failed subject, so the day ends
      steps: [
        "generate",
        "verify",
        "top-up p5 x1",
        "verify",
        "redraft p5 x1",
        "verify",
        "top-up p5 x2",
        "verify",
      ],
    });
    expect(result.results[0]?.reason).toContain("two failed subjects");
    expect(result.results[1]).toMatchObject({
      dayId: "2026-12-03",
      status: "passed",
    });
    expect(result.results[2]).toMatchObject({
      dayId: "2026-12-04",
      status: "passed",
    });
    expect(result.summary).toContain(
      "npm run content:generate -- --redraft-prompt 2026-12-02 5",
    );
  });

  it("fails the day after two failed subjects in one slot, and records both (D-116)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root, "2026-12-02");
    // give the slot a pool-topic subject so the failures can be recorded
    const p = day.prompts[4];
    if (!p) throw new Error("fixture");
    p.text = "Name a query language";
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-02.json`, day);
    const run = fakeGroq([
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-02", "one"),
      topUpReply("two"),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: thinAt(5, 2) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "failed",
      steps: [
        "verify",
        "top-up p5 x1",
        "verify",
        "redraft p5 x1",
        "verify",
        "top-up p5 x2",
        "verify",
      ],
    });
    expect(result.results[0]?.reason).toContain("two failed subjects");
    // one top-up call, the redraft's two calls, one more top-up: no second
    // redraft once two subjects have failed
    expect(run.requests).toHaveLength(4);
    expect(result.summary).toContain(
      "npm run content:generate -- --redraft-prompt 2026-12-02 5",
    );
    // both subjects are on the git-ignored failed list
    const failed = loadFailedSubjects(root);
    expect(failed.map((f) => f.topic)).toContain("query language");
    // the pool never offers a failed subject again: nothing else would stop
    // the draw from picking it here (the used set is empty)
    const drawn = drawTopics(
      "2026-12-10",
      new Set(),
      TOPIC_POOL,
      new Set(failed.map((f) => f.topic)),
    );
    expect(drawn.some((t) => t.topic === "query language")).toBe(false);
  });

  it("stops after the daily cap of consecutive failed days", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    // Every day verifies with 12 valid everywhere but a duplicate-prompt
    // issue: no top-up, no redraft, an immediate failure per day.
    const dup: VerifyScript = {
      valid: allValid(12),
      issues: [
        { code: "duplicate_prompt", message: "same text as 2026-11-01-1" },
      ],
    };
    const run = fakeGroq([
      ...(await dayBodies("2026-12-02")),
      ...(await dayBodies("2026-12-03")),
      ...(await dayBodies("2026-12-04")),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [dup],
      "2026-12-03": [dup],
      "2026-12-04": [dup],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 4,
      verify: v.verify,
    });
    expect(result.results).toHaveLength(FILL_MAX_CONSECUTIVE_FAILED);
    for (const r of result.results) expect(r.status).toBe("failed");
    expect(result.stopped).toContain("consecutive days failed");
    // day 4 never started: exactly three days of generate calls ran
    expect(run.requests).toHaveLength(24);
  });

  it("stops on a permanent provider error and does not start the next day", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq([
      { status: 400, body: { error: { message: "bad request" } } },
    ]);
    const v = verifyFake(root, {});
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    expect(run.requests).toHaveLength(1);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "failed",
      steps: [],
    });
    expect(result.stopped).toContain("do not just rerun");
    expect(result.summary).toContain("Stopped before the range finished");
    expect(v.calls).toHaveLength(0);
    expect(spy).toHaveBeenCalled();
  });

  it("prints one summary table and writes content/staging/fill-summary.md", async () => {
    const printed: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      printed.push(a.map(String).join(" "));
    });
    const root = tmpRoot();
    const run = fakeGroq([
      ...(await dayBodies("2026-12-02")),
      ...(await dayBodies("2026-12-03")),
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-03", "one"),
      topUpReply("two"),
      ...redraftReplies(root, "2026-12-03", "two", true),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
      "2026-12-03": [{ valid: thinAt(1, 10) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    const text = printed.join("\n");
    expect(text).toContain(
      "| day | status | steps | valid answers per prompt |",
    );
    expect(text).toContain("| 2026-12-02 | passed |");
    expect(text).toContain("| 2026-12-03 | failed |");
    expect(text).toContain(
      "generate, verify, top-up p1 x1, verify, redraft p1 x1, verify, top-up p1 x2, verify, redraft p1 x2, verify",
    );
    expect(text).toContain("Follow-up commands:");
    expect(text).toContain("npm run content:generate -- --top-up 2026-12-03");
    const path = `${dirs(root).staging}/fill-summary.md`;
    expect(existsSync(path)).toBe(true);
    const written = readFileSync(path, "utf8");
    expect(written).toBe(result.summary);
    expect(written).toContain("| 2026-12-03 | failed |");
    expect(written).toContain("1: 10");
  });

  it("writes the summary from the last verified state when the run stops mid-day", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    const run = fakeGroq([topUpReply("one")]);
    const v = verifyFake(root, {
      "2026-12-02": [
        { valid: thinAt(3, 4) },
        {
          // never read: this call throws at the provider
          valid: {},
          error:
            "the second-model check is unavailable at the provider (rate limited)",
        },
      ],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    // the run stopped at the provider after the top-up, on the day's last
    // verified counts, and day 2 never started
    expect(result.stopped).toContain("second-model check is unavailable");
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-02",
      status: "failed",
      steps: ["verify", "top-up p3 x1"],
    });
    expect(result.results[0]?.valid).toContainEqual({ position: 3, valid: 4 });
    const written = readFileSync(
      `${dirs(root).staging}/fill-summary.md`,
      "utf8",
    );
    expect(written).toContain("| 2026-12-02 | failed |");
    expect(written).toContain("3: 4");
    expect(written).toContain("Stopped before the range finished");
  });

  it("never publishes: no content/days and no bank after a run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq(await dayBodies("2026-12-02"));
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
    });
    await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    const d = dirs(root);
    expect(existsSync(d.days)).toBe(false);
    expect(existsSync(d.bank)).toBe(false);
    expect(existsSync(d.stagingDays)).toBe(true);
  });

  it("keeps the redraft budget at two, the daily stop at three, the weak-round bar at three and the failed-subject rule at two", () => {
    expect(REDRAFT_MAX_PER_PROMPT).toBe(2);
    expect(FILL_MAX_CONSECUTIVE_FAILED).toBe(3);
    expect(WEAK_ROUND_MIN).toBe(3);
    expect(FAILED_SUBJECT_TOPUP_ROUNDS).toBe(1);
    expect(FAILED_SUBJECTS_PER_SLOT).toBe(2);
  });

  it("stops at the redraft cap with a clear follow-up line instead of drifting (P2-40)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root, "2026-12-02");
    // The slot sits at 7 valid: above the hopeless bar, so no subject is ever
    // marked failed, and every top-up round is weak, so each one redrafts.
    // After the second redraft the cap stops the loop.
    const run = fakeGroq([
      topUpReply("one"),
      ...redraftReplies(root, "2026-12-02", "one"),
      topUpReply("two"),
      ...redraftReplies(root, "2026-12-02", "two", true),
      topUpReply("three"),
    ]);
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: thinAt(5, 7) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-02",
      days: 1,
      verify: v.verify,
    });
    const day = result.results[0];
    expect(day?.status).toBe("failed");
    expect(day?.capped).toHaveLength(1);
    expect(day?.capped[0]).toMatchObject({
      promptId: "2026-12-02-5",
      position: 5,
      valid: 7,
      command: "npm run content:generate -- --redraft-prompt 2026-12-02 5",
    });
    // exactly the budgeted calls: three top-ups, two redrafts (two calls each)
    expect(run.requests).toHaveLength(7);
    expect(result.summary).toContain(
      `Redraft cap reached (${REDRAFT_MAX_PER_PROMPT} redrafts per prompt this run)`,
    );
    expect(result.summary).toContain(
      "2026-12-02-5 (prompt 5, 7 valid) used its 2 redrafts this run and still fails: npm run content:generate -- --redraft-prompt 2026-12-02 5",
    );
  });

  it("stops before the first day when the tracked usage crosses the early-stop mark (P2-46)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const limit = DAILY_TOKEN_LIMITS[GENERATE_MODEL] as number;
    recordCall(root, GENERATE_MODEL, new Date(), Math.ceil(limit * 0.95));
    const run1 = fakeGroq([]);
    const v = verifyFake(root, {});
    const result = await fill(root, {
      provider: run1.provider,
      from: "2026-12-02",
      days: 2,
      verify: v.verify,
    });
    // the stop happened before any day started: no provider calls, no verify
    expect(run1.requests).toHaveLength(0);
    expect(v.calls).toHaveLength(0);
    expect(result.results).toHaveLength(0);
    expect(result.stopped).toContain("90% early-stop mark");
    expect(result.stopped).toContain("Resume at");
    expect(result.summary).toContain("Stopped before the range finished");
  });

  it("stops the run with the extend-the-pool message when the plan step cannot supply seven clear subjects (P2-47)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    // Every topic but six is on the failed-subject list, so the plan step for
    // the first day cannot supply seven clear subjects.
    const keep = new Set([
      "game engine",
      "compiler",
      "debugger",
      "linter",
      "text editor",
      "web browser",
    ]);
    for (const t of TOPIC_POOL) {
      if (!keep.has(t.topic))
        recordFailedSubject(root, t.topic, "2026-12-02", new Date(0));
    }
    // No replies queued: any provider call would fail the test.
    const run = fakeGroq([]);
    const v = verifyFake(root, {});
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-03",
      days: 2,
      verify: v.verify,
    });
    // The stop names how many subjects remain and the fix.
    expect(result.stopped).toMatch(/has 6 unused, unfailed topics left/);
    expect(result.stopped).toContain("extend the pool");
    // The run stopped at the first day; the second never started, and no
    // provider call was spent.
    expect(run.requests).toHaveLength(0);
    expect(v.calls).toHaveLength(0);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.status).toBe("failed");
    expect(result.summary).toContain("Stopped before the range finished");
  });
});
