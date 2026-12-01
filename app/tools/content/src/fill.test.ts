import { existsSync, readFileSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dayPasses,
  FILL_MAX_CONSECUTIVE_FAILED,
  fill,
  fillRange,
  REDRAFT_MAX_PER_PROMPT,
} from "./fill.ts";
import {
  answersSystem,
  DRAFT_ANSWERS_PER_PROMPT,
  generate,
} from "./generate.ts";
import { contentHash } from "./hash.ts";
import { dirs, writeJsonInside } from "./paths.ts";
import { fixtureProvider, providerFromEnv } from "./provider.ts";
import { sealReport } from "./report.ts";
import { tmpRoot } from "./testkit.ts";
import { drawTopics, usedTopics } from "./topics.ts";
import type { Issue, VerifyReport } from "./verify.ts";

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

describe("fillRange (D-112)", () => {
  it("expands to n consecutive days, or only day k with --number", () => {
    expect(fillRange("2026-12-01", 3)).toEqual([
      { dayId: "2026-12-01", number: 1 },
      { dayId: "2026-12-02", number: 2 },
      { dayId: "2026-12-03", number: 3 },
    ]);
    expect(fillRange("2026-12-01", 3, 2)).toEqual([
      { dayId: "2026-12-02", number: 2 },
    ]);
  });

  it("rejects a bad range before any provider call", () => {
    expect(() => fillRange("12-01", 3)).toThrow(/--from/);
    expect(() => fillRange("2026-12-01", 0)).toThrow(/--days/);
    expect(() => fillRange("2026-12-01", 3, 4)).toThrow(/--number/);
    expect(() => fillRange("2026-12-01", 3, 0)).toThrow(/--number/);
  });
});

describe("dayPasses (D-112)", () => {
  // Only the two fields dayPasses reads; the rest of the report is irrelevant
  // to the skip decision, so the cast goes through unknown.
  const report = (valid: number, passed = true) =>
    ({
      passed,
      validAnswers: { "2026-12-01-1": valid },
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
    const run = fakeGroq(await dayBodies("2026-12-01"));
    const v = verifyFake(root, {
      "2026-12-01": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 1,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
      status: "passed",
      steps: ["generate", "verify"],
    });
    expect(run.requests).toHaveLength(8);
    expect(v.calls).toHaveLength(1);
    expect(existsSync(`${dirs(root).stagingDays}/2026-12-01.json`)).toBe(true);
    expect(existsSync(`${dirs(root).stagingReports}/2026-12-01.json`)).toBe(
      true,
    );
  });

  it("skips a day whose sealed report already passes, without provider calls", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const first = fakeGroq(await dayBodies("2026-12-01"));
    const v1 = verifyFake(root, {
      "2026-12-01": [{ valid: allValid(12) }],
    });
    await fill(root, {
      provider: first.provider,
      from: "2026-12-01",
      days: 1,
      verify: v1.verify,
    });
    // The rerun has no replies left and the verify fake throws if called: a
    // pass proves the skipped day burned no model call and no source read.
    const rerun = fakeGroq([]);
    const v2 = verifyFake(root, {});
    const result = await fill(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      verify: v2.verify,
    });
    expect(rerun.requests).toHaveLength(0);
    expect(v2.calls).toHaveLength(0);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
      status: "skipped",
      steps: [],
    });
    expect(result.results[0]?.valid[0]).toEqual({ position: 1, valid: 12 });
  });

  it("with --number k processes only day k of the range, with its number", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq(await dayBodies("2026-12-02"));
    const v = verifyFake(root, {
      "2026-12-02": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 3,
      number: 2,
      verify: v.verify,
    });
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.dayId).toBe("2026-12-02");
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-01.json`)).toBe(false);
    expect(existsSync(`${d.stagingDays}/2026-12-02.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-03.json`)).toBe(false);
    const staged = DaySchema.parse(
      JSON.parse(readFileSync(`${d.stagingDays}/2026-12-02.json`, "utf8")),
    );
    expect(staged.number).toBe(2);
  });

  it("tops a thin prompt up twice, fails the day, and continues with the next", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq([
      ...(await dayBodies("2026-12-01")),
      topUpReply("one"),
      topUpReply("two"),
      ...(await dayBodies("2026-12-02")),
    ]);
    const v = verifyFake(root, {
      "2026-12-01": [{ valid: thinAt(1, 10) }],
      "2026-12-02": [{ valid: allValid(12) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 2,
      verify: v.verify,
    });
    expect(result.stopped).toBeNull();
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
      status: "failed",
      steps: ["generate", "verify", "top-up x2"],
    });
    expect(result.results[1]).toMatchObject({
      dayId: "2026-12-02",
      status: "passed",
    });
    // the follow-up command for the prompt still under 12
    expect(result.summary).toContain(
      "npm run content:generate -- --top-up 2026-12-01",
    );
  });

  it("redrafts a prompt under 6 valid once and passes after the re-verify", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root, "2026-12-01");
    const topic = drawTopics(day.dayId, usedTopics(root))[0];
    if (topic === undefined) throw new Error("fixture");
    const run = fakeGroq([
      topUpReply("one"),
      topUpReply("two"),
      {
        body: chatBody(
          JSON.stringify({
            prompts: [
              {
                text: "Name a fixture redraft prompt",
                category: topic.category,
                evergreen: true,
                accessible: true,
                explanation: "Fresh subject.",
              },
            ],
          }),
        ),
      },
      redraftAnswersReply("Redraft one"),
    ]);
    // verify calls: initial, top-up round 1, top-up round 2, after redraft
    const v = verifyFake(root, {
      "2026-12-01": [
        { valid: thinAt(5, 2) },
        { valid: thinAt(5, 2) },
        { valid: thinAt(5, 2) },
        { valid: allValid(12) },
      ],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
      status: "passed",
      steps: ["verify", "top-up x2", "redraft p5 x1", "verify"],
    });
    const staged = DaySchema.parse(
      JSON.parse(
        readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
      ),
    );
    expect(staged.prompts[4]?.text).toBe("Name a fixture redraft prompt");
    // the other six prompts are untouched
    expect(staged.prompts[0]?.text).toBe(day.prompts[0]?.text);
  });

  it("caps a hopeless prompt at two redrafts, then records the day as failed", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root, "2026-12-01");
    const topic = drawTopics(day.dayId, usedTopics(root))[0];
    if (topic === undefined) throw new Error("fixture");
    const single = {
      body: chatBody(
        JSON.stringify({
          prompts: [
            {
              text: "Name a fixture redraft prompt",
              category: topic.category,
              evergreen: true,
              accessible: true,
            },
          ],
        }),
      ),
    };
    const run = fakeGroq([
      topUpReply("one"),
      topUpReply("two"),
      single,
      redraftAnswersReply("Redraft one"),
      single,
      redraftAnswersReply("Redraft two"),
    ]);
    const v = verifyFake(root, {
      "2026-12-01": [{ valid: thinAt(5, 2) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 1,
      verify: v.verify,
    });
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
      status: "failed",
      steps: [
        "verify",
        "top-up x2",
        "redraft p5 x1",
        "verify",
        "redraft p5 x2",
        "verify",
      ],
    });
    expect(run.requests).toHaveLength(6);
    expect(result.summary).toContain(
      "npm run content:generate -- --redraft-prompt 2026-12-01 5",
    );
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
      ...(await dayBodies("2026-12-01")),
      ...(await dayBodies("2026-12-02")),
      ...(await dayBodies("2026-12-03")),
    ]);
    const v = verifyFake(root, {
      "2026-12-01": [dup],
      "2026-12-02": [dup],
      "2026-12-03": [dup],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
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
      from: "2026-12-01",
      days: 2,
      verify: v.verify,
    });
    expect(run.requests).toHaveLength(1);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      dayId: "2026-12-01",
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
      ...(await dayBodies("2026-12-01")),
      ...(await dayBodies("2026-12-02")),
      topUpReply("one"),
      topUpReply("two"),
    ]);
    const v = verifyFake(root, {
      "2026-12-01": [{ valid: allValid(12) }],
      "2026-12-02": [{ valid: thinAt(1, 10) }],
    });
    const result = await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 2,
      verify: v.verify,
    });
    const text = printed.join("\n");
    expect(text).toContain(
      "| day | status | steps | valid answers per prompt |",
    );
    expect(text).toContain("| 2026-12-01 | passed |");
    expect(text).toContain("| 2026-12-02 | failed |");
    expect(text).toContain("generate, verify, top-up x2");
    expect(text).toContain("Follow-up commands:");
    expect(text).toContain("npm run content:generate -- --top-up 2026-12-02");
    const path = `${dirs(root).staging}/fill-summary.md`;
    expect(existsSync(path)).toBe(true);
    const written = readFileSync(path, "utf8");
    expect(written).toBe(result.summary);
    expect(written).toContain("| 2026-12-02 | failed |");
    expect(written).toContain("1: 10");
  });

  it("never publishes: no content/days and no bank after a run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const run = fakeGroq(await dayBodies("2026-12-01"));
    const v = verifyFake(root, {
      "2026-12-01": [{ valid: allValid(12) }],
    });
    await fill(root, {
      provider: run.provider,
      from: "2026-12-01",
      days: 1,
      verify: v.verify,
    });
    const d = dirs(root);
    expect(existsSync(d.days)).toBe(false);
    expect(existsSync(d.bank)).toBe(false);
    expect(existsSync(d.stagingDays)).toBe(true);
  });

  it("keeps the redraft budget at two and the daily stop at three", () => {
    expect(REDRAFT_MAX_PER_PROMPT).toBe(2);
    expect(FILL_MAX_CONSECUTIVE_FAILED).toBe(3);
  });
});
