import { existsSync, readFileSync } from "node:fs";
import { CategorySchema, type Day, DaySchema } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AttemptRecord,
  answerRepairFeedback,
  answersSystem,
  avoidTexts,
  countPrompts,
  DRAFT_ANSWERS_PER_PROMPT,
  extractJsonObject,
  generate,
  mergeTopUpAnswers,
  PROMPTS_SYSTEM,
  REDRAFT_PROMPT_SYSTEM,
  rangeFor,
  redraftPrompt,
  repairFeedback,
  TOP_UP_FACTOR,
  topUp,
  topUpTarget,
} from "./generate.ts";
import { contentHash } from "./hash.ts";
import { dirs, writeJsonInside } from "./paths.ts";
import {
  fixtureProvider,
  GENERATE_MODEL,
  MAX_COMPLETION_TOKENS,
  providerFromEnv,
  RECHECK_MAX_COMPLETION_TOKENS,
  RECHECK_MODEL,
  TruncatedError,
} from "./provider.ts";
import { sealReport } from "./report.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import {
  drawTopics,
  recordFailedSubject,
  subjectOfPrompt,
  TOPIC_POOL,
  usedSubjects,
  usedTopics,
} from "./topics.ts";
import type { VerifyReport } from "./verify.ts";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0001";

const chatBody = (content: string, finishReason = "stop") => ({
  choices: [{ message: { content }, finish_reason: finishReason }],
  usage: { prompt_tokens: 120, completion_tokens: 900, total_tokens: 1020 },
});

/** The prompts call's reply for a day, straight from the fixture provider. */
const goodPromptsReply = (dayId = ""): Promise<string> =>
  fixtureProvider().complete({
    task: "generate",
    system: PROMPTS_SYSTEM,
    user:
      dayId === "" ? "" : `Day ${dayId}. Topic seeds for the seven prompts:`,
  });

/** One prompt's answers reply, straight from the fixture provider (D-109). */
const goodAnswersReply = (promptText: string): Promise<string> =>
  fixtureProvider().complete({
    task: "generate",
    system: answersSystem(DRAFT_ANSWERS_PER_PROMPT),
    user: `Prompt: ${promptText}`,
  });

const replyWithPrompts = async (n: number): Promise<string> => {
  const obj = JSON.parse(await goodPromptsReply()) as { prompts: unknown[] };
  obj.prompts = obj.prompts.slice(0, n);
  return JSON.stringify(obj);
};

/** The prompt texts of a day's prompts reply, in order. */
const promptTextsOf = async (dayId: string): Promise<string[]> => {
  const obj = JSON.parse(await goodPromptsReply(dayId)) as {
    prompts: { text: string }[];
  };
  return obj.prompts.map((p) => p.text);
};

/** The bodies of one full day under the two-stage flow: prompts, then answers per prompt. */
const dayBodies = async (dayId: string): Promise<unknown[]> => {
  const texts = await promptTextsOf(dayId);
  const answers = await Promise.all(
    texts.map((t) => goodAnswersReply(t).then(chatBody)),
  );
  return [chatBody(await goodPromptsReply(dayId)), ...answers];
};

/** A Groq provider whose replies come from the given list, in order. */
const fakeGroq = (bodies: unknown[]) => {
  const requests: Record<string, unknown>[] = [];
  const sleeps: number[] = [];
  // A fake clock that only moves when the provider sleeps, so the rolling
  // token window drains on a wait instead of spinning on a no-op sleep.
  let fakeNow = Date.now();
  const provider = providerFromEnv(
    { GROQ_API_KEY: KEY },
    {
      fetch: async (_url, init) => {
        requests.push(
          JSON.parse(String(init?.body)) as Record<string, unknown>,
        );
        const body = bodies.shift();
        if (body === undefined) throw new Error("no fake reply left");
        return new Response(JSON.stringify(body), { status: 200 });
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

const printedLines = (spy: { mock: { calls: unknown[][] } }): string =>
  spy.mock.calls.map((c) => c.join(" ")).join("\n");

/** The user message of a captured request body, for the feedback assertions. */
const userText = (req: Record<string, unknown> | undefined): string => {
  const messages = req?.messages;
  if (!Array.isArray(messages)) return "";
  const user = messages[1];
  if (typeof user !== "object" || user === null) return "";
  const content = (user as { content?: unknown }).content;
  return typeof content === "string" ? content : "";
};

/** The system message of a captured request body. */
const systemText = (req: Record<string, unknown> | undefined): string => {
  const messages = req?.messages;
  if (!Array.isArray(messages)) return "";
  const system = messages[0];
  if (typeof system !== "object" || system === null) return "";
  const content = (system as { content?: unknown }).content;
  return typeof content === "string" ? content : "";
};

/**
 * The assigned topics of a prompts request: the numbered `n. topic (category:
 * c)` lines before the avoid list (D-110).
 */
const assignedTopics = (user: string): string[] =>
  [
    ...(user.split("Prompts already used")[0] ?? "").matchAll(
      /^\d+\. (.+) \(category: [a-z]+\)$/gm,
    ),
  ].map((m) => m[1] ?? "");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("two-stage drafting (D-109)", () => {
  it("makes one prompts call, then one answers call per prompt", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const texts = await promptTextsOf("2026-12-01");
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-01"));
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    const day = DaySchema.parse(
      JSON.parse(readFileSync(files[0] as string, "utf8")),
    );
    expect(day.prompts).toHaveLength(7);
    for (const p of day.prompts) {
      expect(p.answers.length).toBeGreaterThanOrEqual(12);
    }
    // eight calls: one for the texts, one per prompt for the answers
    expect(requests).toHaveLength(8);
    expect(systemText(requests[0])).toContain('{"prompts":[7 items]}');
    expect(systemText(requests[0])).not.toContain('"answers"');
    for (let i = 1; i < 8; i++) {
      expect(systemText(requests[i] as Record<string, unknown>)).toContain(
        "answers for exactly one prompt",
      );
      // no call asks for more than one prompt's answers
      expect(
        userText(requests[i] as Record<string, unknown>).split("Prompt: "),
      ).toHaveLength(2);
      expect(userText(requests[i] as Record<string, unknown>)).toContain(
        `Prompt: ${texts[i - 1]}`,
      );
    }
    expect(userText(requests[1])).toContain(texts[0]);
    expect(userText(requests[1])).not.toContain(texts[1]);
  });

  it("asks for 18 to 20 answers with canonical-page sources in the answers call", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-01"));
    await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const system = systemText(requests[1]);
    expect(system).toContain("Aim for 20 answers, at least 18");
    expect(system).toContain("canonical page");
    expect(system).toContain("never a guessed deep link");
    expect(system).toContain("the page must name the answer");
    expect(system).toContain("60 characters or fewer");
  });
});

describe("repair path", () => {
  it("repairs a five-prompt prompts reply into a valid staged day", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq([
      chatBody(await replyWithPrompts(5)),
      ...(await dayBodies("2026-12-01")),
    ]);
    const root = tmpRoot();
    const files = await generate(root, {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    const day = DaySchema.parse(
      JSON.parse(readFileSync(files[0] as string, "utf8")),
    );
    expect(day.prompts).toHaveLength(7);
    expect(requests).toHaveLength(9);
    const feedback = userText(requests[1]);
    expect(feedback).toContain("You returned 5 prompts");
    expect(feedback).toContain("return exactly 7");
    // per-attempt diagnostics: model, finish reason, usage, prompt count
    const printed = printedLines(spy);
    expect(printed).toContain(GENERATE_MODEL);
    expect(printed).toContain("finish_reason stop");
    expect(printed).toContain("prompts returned: 5");
    expect(printed).toContain("prompts returned: 7");
    expect(printed).not.toContain(KEY);
  });

  it("does not parse a truncated prompts reply, retries, and then succeeds", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const truncated = `${(await goodPromptsReply()).slice(0, 200)}...`;
    const { provider, requests } = fakeGroq([
      chatBody(truncated, "length"),
      ...(await dayBodies("2026-12-01")),
    ]);
    const root = tmpRoot();
    const files = await generate(root, {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(9);
    expect(printedLines(spy)).toContain("finish_reason length");
    const feedback = userText(requests[1]);
    expect(feedback).toContain("cut off");
  });

  it("parses a prompts reply with reasoning text around the JSON", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const wrapped = `Sure, here is the day you asked for:\n${await goodPromptsReply()}\nHope that helps!`;
    const { provider } = fakeGroq([
      chatBody(wrapped),
      ...(await dayBodies("2026-12-01")),
    ]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
  });

  it("gives a clear error after three prompt-stage repairs and stages nothing", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq([
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(6)),
      chatBody("not json at all"),
      chatBody(await replyWithPrompts(5)),
    ]);
    const root = tmpRoot();
    const err = (await generate(root, {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    }).catch((e: unknown) => e)) as Error;
    expect(requests).toHaveLength(4);
    // the failure message carries the same numbers as the per-attempt lines
    expect(err.message).toMatch(/failed after 4 attempts/);
    expect(err.message).toContain(GENERATE_MODEL);
    expect(err.message).toContain("finish_reason stop");
    expect(err.message).toContain(
      "tokens 120 prompt/900 completion/1020 total",
    );
    expect(err.message).toContain("prompts returned: 5");
    expect(err.message).not.toContain(KEY);
    // the per-attempt lines were printed too
    expect(printedLines(spy)).toContain("prompts returned: 6");
    // nothing in staging
    const d = dirs(root);
    expect(existsSync(d.stagingDays)).toBe(false);
  });

  it("never stages a partial day when a later day fails", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider } = fakeGroq([
      ...(await dayBodies("2026-12-01")),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
    ]);
    const root = tmpRoot();
    await expect(
      generate(root, {
        provider,
        from: "2026-12-01",
        days: 2,
        firstNumber: 1,
      }),
    ).rejects.toThrow(/2026-12-02 failed/);
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-01.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-02.json`)).toBe(false);
  });
});

describe("per-prompt repair (D-109)", () => {
  it("repairs one bad prompt without redrafting the day", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const texts = await promptTextsOf("2026-12-01");
    const { provider, requests } = fakeGroq([
      chatBody(await goodPromptsReply("2026-12-01")),
      chatBody("not json at all"),
      chatBody(await goodAnswersReply(texts[0] as string)),
      ...(await Promise.all(
        texts.slice(1).map((t) => goodAnswersReply(t).then(chatBody)),
      )),
    ]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    // nine calls: prompts, the bad answers try, its retry, then six answers
    expect(requests).toHaveLength(9);
    // the retry is for prompt 1 only, with named feedback
    const retryUser = userText(requests[2]);
    expect(retryUser).toContain(`Prompt: ${texts[0]}`);
    expect(retryUser).toContain('{"answers"');
    expect(retryUser).toContain("The check said:");
    // the later prompts were drafted once, in order
    expect(userText(requests[3])).toContain(`Prompt: ${texts[1]}`);
    expect(userText(requests[8])).toContain(`Prompt: ${texts[6]}`);
  });

  it.each([false, true])(
    "replaces one exhausted slot only (replacement fails: %s)",
    async (fails) => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const dayId = "2026-12-26";
      const texts = await promptTextsOf(dayId);
      const answers = JSON.parse(await goodAnswersReply(texts[1] as string));
      answers.answers[0].display = "x".repeat(61);
      const bad = chatBody(JSON.stringify(answers));
      const rejected = new Set(
        drawTopics(dayId, new Set()).map((p) => p.topic),
      );
      const [topic] = drawTopics(
        dayId,
        rejected,
        TOPIC_POOL,
        new Set(),
        texts,
        1,
      );
      if (!topic) throw new Error("missing test topic");
      const replacement = `Name a ${topic.topic}`;
      const { provider, requests } = fakeGroq([
        chatBody(await goodPromptsReply(dayId)),
        chatBody(await goodAnswersReply(texts[0] as string)),
        ...Array(4).fill(bad),
        chatBody(
          JSON.stringify({
            prompts: [
              {
                text: replacement,
                category: topic.category,
                accessible: true,
                evergreen: true,
                explanation: "Replacement explanation.",
              },
            ],
          }),
        ),
        ...(fails
          ? Array(4).fill(bad)
          : await Promise.all(
              [replacement, ...texts.slice(2)].map((t) =>
                goodAnswersReply(t).then(chatBody),
              ),
            )),
      ]);
      const root = tmpRoot();
      const draft = generate(root, {
        provider,
        from: dayId,
        days: 1,
        firstNumber: 25,
      });
      if (fails) {
        await expect(draft).rejects.toThrow(/failed after 4 attempts/);
        expect(existsSync(`${dirs(root).stagingDays}/${dayId}.json`)).toBe(
          false,
        );
        expect(requests).toHaveLength(11);
      } else {
        const [file] = await draft;
        const day = DaySchema.parse(
          JSON.parse(readFileSync(file as string, "utf8")),
        );
        expect(day.prompts.map((p) => p.text)).toEqual([
          texts[0],
          replacement,
          ...texts.slice(2),
        ]);
        expect(requests).toHaveLength(13);
      }
      expect(userText(requests[6])).toContain(
        `Assigned subject: ${topic.topic}`,
      );
    },
  );

  it("repairs answers that break the schema, naming the problem", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const texts = await promptTextsOf("2026-12-01");
    const tooFew = JSON.stringify({
      answers: [
        {
          display: "Only one",
          aliases: [],
          tier: "baseline",
          estShare: 0.5,
          sources: [{ url: "https://example.com/x", title: "x" }],
        },
      ],
    });
    const { provider, requests } = fakeGroq([
      chatBody(await goodPromptsReply("2026-12-01")),
      chatBody(tooFew),
      chatBody(await goodAnswersReply(texts[0] as string)),
      ...(await Promise.all(
        texts.slice(1).map((t) => goodAnswersReply(t).then(chatBody)),
      )),
    ]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(9);
    const feedback = userText(requests[2]);
    expect(feedback).toContain("Only 1 answers were returned");
    expect(feedback).toContain("return at least 12");
    expect(feedback).toContain("fails the content schema");
    expect(printedLines(spy)).toContain("answers returned: 1");
  });
});

describe("truncated answers (D-109)", () => {
  const truncatedAnswers = (promptText: string): unknown =>
    chatBody(`{"answers":[{"display":"${promptText.slice(0, 20)}`, "length");

  it("retries a truncated answers reply with a smaller request and never parses it", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const texts = await promptTextsOf("2026-12-01");
    const { provider, requests } = fakeGroq([
      chatBody(await goodPromptsReply("2026-12-01")),
      truncatedAnswers(texts[0] as string),
      chatBody(await goodAnswersReply(texts[0] as string)),
      ...(await Promise.all(
        texts.slice(1).map((t) => goodAnswersReply(t).then(chatBody)),
      )),
    ]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(9);
    // the cut-off reply was never parsed: the retry carries the truncation
    // feedback and asks for fewer answers (20 -> 16)
    const retryUser = userText(requests[2]);
    expect(retryUser).toContain("cut off");
    expect(retryUser).toContain("finish_reason length");
    expect(retryUser).toContain("aim for 16, at least 14");
    expect(systemText(requests[2])).toContain("Aim for 16 answers");
    expect(printedLines(spy)).toContain("finish_reason length");
  });

  it("stops a prompt that stays truncated, naming the cap and the prompt id", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const texts = await promptTextsOf("2026-12-01");
    const { provider, requests } = fakeGroq([
      chatBody(await goodPromptsReply("2026-12-01")),
      truncatedAnswers(texts[0] as string),
      truncatedAnswers(texts[0] as string),
      truncatedAnswers(texts[0] as string),
      truncatedAnswers(texts[0] as string),
    ]);
    const root = tmpRoot();
    const err = (await generate(root, {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    }).catch((e: unknown) => e)) as Error;
    expect(requests).toHaveLength(5);
    expect(err.message).toContain("2026-12-01-1");
    expect(err.message).toContain(
      `max_completion_tokens ${MAX_COMPLETION_TOKENS}`,
    );
    expect(err.message).toContain("completion cap");
    // never a raw provider 400 on the cut-off reply
    expect(err.message).not.toContain("HTTP 400");
    const d = dirs(root);
    expect(existsSync(d.stagingDays)).toBe(false);
    expect(printedLines(spy)).toContain("finish_reason length");
  });
});

describe("pacing (D-109)", () => {
  it("paces every call of the run through the generate token budget", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests, sleeps } = fakeGroq(
      await dayBodies("2026-12-01"),
    );
    await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(requests).toHaveLength(8);
    // every call after the first waited: the floor gap, or the token window
    expect(sleeps.length).toBeGreaterThanOrEqual(requests.length - 1);
    expect(Math.min(...sleeps)).toBeGreaterThanOrEqual(10_000);
  });
});

describe("defensive parsing", () => {
  it("extracts the first balanced JSON object", () => {
    expect(extractJsonObject('prose {"a":1} trailing')).toBe('{"a":1}');
    expect(extractJsonObject('{"a":"has } inside","b":{"c":2}}')).toBe(
      '{"a":"has } inside","b":{"c":2}}',
    );
    expect(extractJsonObject("no object here")).toBeNull();
    expect(extractJsonObject('{"cut":')).toBeNull();
  });

  it("counts prompts without throwing", async () => {
    expect(countPrompts(await goodPromptsReply())).toBe(7);
    expect(countPrompts(await replyWithPrompts(5))).toBe(5);
    expect(countPrompts("garbage")).toBeNull();
    expect(countPrompts('{"prompts":"seven"}')).toBeNull();
  });

  it("builds prompts feedback that names the problem", () => {
    const record: AttemptRecord = {
      attempt: 1,
      info: { model: GENERATE_MODEL, finishReason: "length", usage: null },
      promptCount: 5,
      error: "draft fails the content schema",
    };
    const feedback = repairFeedback(record);
    expect(feedback).toContain("finish_reason length");
    expect(feedback).toContain("You returned 5 prompts; return exactly 7");
    expect(feedback).toContain("draft fails the content schema");
  });

  it("builds answers feedback that names the problem", () => {
    const record: AttemptRecord = {
      attempt: 2,
      info: { model: GENERATE_MODEL, finishReason: "length", usage: null },
      promptCount: null,
      answerCount: 9,
      error: "prompt 2026-12-01-3 fails the content schema",
    };
    const feedback = answerRepairFeedback(record);
    expect(feedback).toContain("cut off");
    expect(feedback).toContain("Only 9 answers were returned");
    expect(feedback).toContain("return at least 12");
    expect(feedback).toContain("fails the content schema");
    expect(feedback).toContain('{"answers"');
  });
});

describe("resume", () => {
  it("skips staged days on a rerun without any model call", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const first = fakeGroq([
      ...(await dayBodies("2026-12-01")),
      ...(await dayBodies("2026-12-02")),
    ]);
    const staged = await generate(root, {
      provider: first.provider,
      from: "2026-12-01",
      days: 2,
      firstNumber: 1,
    });
    expect(staged).toHaveLength(2);
    // The rerun has no replies left: any model call would throw, so a pass
    // proves the staged days burned no tokens (D-102).
    const rerun = fakeGroq([]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 2,
      firstNumber: 1,
    });
    expect(rerun.requests).toHaveLength(0);
    expect(files).toHaveLength(0);
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-01.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-02.json`)).toBe(true);
    expect(printedLines(spy)).toContain("already staged and valid");
  });

  it("redrafts a staged day with --force", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await generate(root, {
      provider: fakeGroq(await dayBodies("2026-12-01")).provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const rerun = fakeGroq(await dayBodies("2026-12-01"));
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
      force: true,
    });
    expect(rerun.requests).toHaveLength(8);
    expect(files).toHaveLength(1);
  });

  it("redrafts a staged file that fails the schema", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await generate(root, {
      provider: fakeGroq(await dayBodies("2026-12-01")).provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, {
      prompts: "not a day",
    });
    const rerun = fakeGroq(await dayBodies("2026-12-01"));
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(rerun.requests).toHaveLength(8);
    expect(files).toHaveLength(1);
    expect(
      DaySchema.parse(JSON.parse(readFileSync(files[0] as string, "utf8")))
        .dayId,
    ).toBe("2026-12-01");
  });

  it("continues where a failed run stopped, keeping the staged day", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const failed = fakeGroq([
      ...(await dayBodies("2026-12-01")),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
      chatBody(await replyWithPrompts(5)),
    ]);
    await expect(
      generate(root, {
        provider: failed.provider,
        from: "2026-12-01",
        days: 2,
        firstNumber: 1,
      }),
    ).rejects.toThrow(/2026-12-02 failed/);
    const rerun = fakeGroq(await dayBodies("2026-12-02"));
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 2,
      firstNumber: 1,
    });
    expect(rerun.requests).toHaveLength(8);
    expect(files).toHaveLength(1);
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-01.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-02.json`)).toBe(true);
  });
});

describe("duplicate avoidance (D-103)", () => {
  const stageOneDay = async (root: string) => {
    await generate(root, {
      provider: fakeGroq(await dayBodies("2026-12-01")).provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const staged = JSON.parse(
      readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
    ) as { prompts: { text: string }[] };
    const first = staged.prompts[0];
    if (!first) throw new Error("fixture");
    return first.text;
  };

  it("carries the staged prompt texts into the prompts request as a list to avoid", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const stagedText = await stageOneDay(root);
    const rerun = fakeGroq(await dayBodies("2026-12-02"));
    await generate(root, {
      provider: rerun.provider,
      from: "2026-12-02",
      days: 1,
      firstNumber: 2,
    });
    const user = userText(rerun.requests[0]);
    expect(user).toContain("Do not repeat or closely paraphrase");
    expect(user).toContain(stagedText);
  });

  it("redrafts a prompts draft that repeats an earlier day's prompt instead of staging it", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const stagedText = await stageOneDay(root);
    const dup = JSON.parse(await goodPromptsReply()) as {
      prompts: { text: string }[];
    };
    const dupFirst = dup.prompts[0];
    if (!dupFirst) throw new Error("fixture");
    dupFirst.text = stagedText;
    const rerun = fakeGroq([
      chatBody(JSON.stringify(dup)),
      ...(await dayBodies("2026-12-02")),
    ]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-02",
      days: 1,
      firstNumber: 2,
    });
    expect(rerun.requests).toHaveLength(9);
    const feedback = userText(rerun.requests[1]);
    expect(feedback).toContain("repeats an earlier prompt");
    expect(feedback).toContain("listed to avoid");
    const out = DaySchema.parse(
      JSON.parse(readFileSync(files[0] as string, "utf8")),
    );
    expect(out.prompts[0]?.text).not.toBe(stagedText);
    expect(printedLines(spy)).toContain("repeats an earlier prompt");
  });

  it("excludes the day being redrafted from its own avoid list", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const stagedText = await stageOneDay(root);
    // the redraft repeats the day's own old first prompt; the old day is being
    // replaced, so it must not block the redraft
    const obj = JSON.parse(await goodPromptsReply()) as {
      prompts: { text: string }[];
    };
    const objFirst = obj.prompts[0];
    if (!objFirst) throw new Error("fixture");
    objFirst.text = stagedText;
    const rerun = fakeGroq([
      chatBody(JSON.stringify(obj)),
      chatBody(await goodAnswersReply(stagedText)),
      ...(await Promise.all(
        (
          await promptTextsOf("2026-12-01")
        )
          .slice(1)
          .map((t) => goodAnswersReply(t).then(chatBody)),
      )),
    ]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
      force: true,
    });
    expect(rerun.requests).toHaveLength(8);
    expect(files).toHaveLength(1);
  });
});

describe("prompt stage reliability (D-110)", () => {
  it("lists the contract's allowed categories in the prompts request", () => {
    for (const category of CategorySchema.options) {
      expect(PROMPTS_SYSTEM).toContain(category);
    }
    expect(PROMPTS_SYSTEM).toContain("never invent a category");
  });

  it("requires subjects with at least 20 well-known citable answers (D-114)", () => {
    for (const system of [PROMPTS_SYSTEM, REDRAFT_PROMPT_SYSTEM]) {
      expect(system).toContain(
        "at least 20 well-known, distinct, citable answers",
      );
      expect(system).toContain("do not narrow");
    }
  });

  it("seeds the prompts request with the day's seven assigned topics", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-01"));
    await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const user = userText(requests[0]);
    const assigned = assignedTopics(user);
    const expected = drawTopics("2026-12-01", new Set()).map((t) => t.topic);
    expect(assigned).toEqual(expected);
    expect(assigned).toHaveLength(7);
    expect(new Set(assigned).size).toBe(7);
    const pool = new Set(TOPIC_POOL.map((t) => t.topic));
    for (const topic of assigned) expect(pool.has(topic)).toBe(true);
    // the request also carries the category list and the avoid-list header
    expect(user).toContain("(category:");
    expect(systemText(requests[0])).toContain("one of: ai|software|tools");
  });

  it("skips the topics the staged days already use", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-02"));
    await generate(root, {
      provider,
      from: "2026-12-02",
      days: 1,
      firstNumber: 2,
    });
    const used = usedTopics(root);
    expect(used.size).toBeGreaterThanOrEqual(7);
    const assigned = assignedTopics(userText(requests[0]));
    expect(assigned).toEqual(
      drawTopics(
        "2026-12-02",
        used,
        TOPIC_POOL,
        new Set(),
        avoidTexts(root, "2026-12-02"),
      ).map((t) => t.topic),
    );
    for (const topic of used) expect(assigned).not.toContain(topic);
  });

  it("feeds an invalid category back with the allowed list, and the repaired reply passes", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const bad = JSON.parse(await goodPromptsReply()) as {
      prompts: { category: string }[];
    };
    const badPrompt = bad.prompts[6];
    if (!badPrompt) throw new Error("fixture");
    badPrompt.category = "cloud";
    const { provider, requests } = fakeGroq([
      chatBody(JSON.stringify(bad)),
      ...(await dayBodies("2026-12-01")),
    ]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    const day = DaySchema.parse(
      JSON.parse(readFileSync(files[0] as string, "utf8")),
    );
    expect(day.prompts).toHaveLength(7);
    expect(requests).toHaveLength(9);
    const feedback = userText(requests[1]);
    // the exact validation error, named
    expect(feedback).toContain("The check said:");
    expect(feedback).toContain("unknown category: cloud");
    // with the allowed list, so the same invention cannot recur blind
    expect(feedback).toContain("The only allowed categories are:");
    for (const category of CategorySchema.options) {
      expect(feedback).toContain(category);
    }
    // sanitised: the failed reply itself is never echoed back
    expect(feedback).not.toContain("fixture topic");
    expect(printedLines(spy)).toContain("unknown category: cloud");
  });
});

describe("up-front exclusions (P2-47)", () => {
  it("excludes a published day's subject and another staged day's text before any provider call", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const d = dirs(root);
    // A published day (content/days): its seven subjects must be excluded
    // from the draw and named in the request.
    writeJsonInside(d.days, `${d.days}/2026-12-01.json`, testDay());
    // Another staged day whose text collides at text level: the subject set
    // does not hold the colliding topic ("deprecated programming language"),
    // only the text-level check does.
    const staged = testDay();
    const p = staged.prompts[0];
    if (!p) throw new Error("fixture");
    p.text = "Name a deprecated programming language today";
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-02.json`, staged);
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-03"));
    const files = await generate(root, {
      provider,
      from: "2026-12-03",
      days: 1,
      firstNumber: 3,
    });
    expect(files).toHaveLength(1);
    // One prompts call and seven answers calls: no draft was spent on a
    // collision and no repair ran.
    expect(requests).toHaveLength(8);
    const user = userText(requests[0]);
    const assigned = assignedTopics(user);
    // Nothing the published or the staged day uses is assigned...
    for (const subject of usedTopics(root)) {
      expect(assigned).not.toContain(subject);
    }
    // ...and the text-colliding topic is not assigned either.
    expect(assigned).not.toContain("deprecated programming language");
    // The request names the excluded subjects alongside the avoid list.
    expect(user).toContain(
      "Subjects already used by prompts on other days. Do not write about any of these subjects, not even from a new angle:",
    );
    const beforeAvoid = user.split("Prompts already used")[0] ?? "";
    expect(beforeAvoid).toContain("vector database");
    expect(beforeAvoid).toContain("programming language");
  });

  it("stops before any provider call when the pool cannot supply seven clear subjects", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    // Every topic but six is on the failed-subject list, so the plan step
    // cannot supply seven clear subjects.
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
        recordFailedSubject(root, t.topic, "2026-12-01", new Date(0));
    }
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-02"));
    await expect(
      generate(root, {
        provider,
        from: "2026-12-02",
        days: 1,
        firstNumber: 2,
      }),
    ).rejects.toThrow(/has 6 unused, unfailed topics left.*extend the pool/);
    // The stop happened at plan time: no call was spent, nothing was staged.
    expect(requests).toHaveLength(0);
    expect(existsSync(`${dirs(root).stagingDays}/2026-12-02.json`)).toBe(false);
  });
});

describe("draft volume and --only (D-107)", () => {
  it("rangeFor narrows the run to one day only with --only", () => {
    expect(rangeFor("2026-12-01", 14)).toEqual({
      from: "2026-12-01",
      days: 14,
    });
    expect(rangeFor("2026-12-01", 14, "2026-12-02")).toEqual({
      from: "2026-12-02",
      days: 1,
    });
  });

  it("drafts one day end to end through the single-day flow", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq(await dayBodies("2026-12-02"));
    // the cli narrows the range with --only before calling generate (D-107)
    const range = rangeFor("2026-12-01", 14, "2026-12-02");
    const files = await generate(tmpRoot(), {
      provider,
      from: range.from,
      days: range.days,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(8);
    expect(
      DaySchema.parse(JSON.parse(readFileSync(files[0] as string, "utf8")))
        .dayId,
    ).toBe("2026-12-02");
  });
});

describe("token limit", () => {
  it("sends the raised completion ceiling", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify(chatBody('{"supported":[]}')), {
        status: 200,
      });
    };
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, task: "recheck" },
    );
    await provider?.complete({ task: "recheck", system: "s", user: "u" });
    // the recheck role has its own, much smaller cap since D-104
    expect(bodies[0]?.max_completion_tokens).toBe(
      RECHECK_MAX_COMPLETION_TOKENS,
    );
  });

  it("fails a truncated recheck reply instead of parsing it", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify(chatBody('{"supported":["a"', "length")), {
        status: 200,
      });
    const provider = providerFromEnv(
      { GROQ_API_KEY: KEY },
      { fetch: fetchImpl, task: "recheck" },
    );
    const err = await provider
      ?.complete({ task: "recheck", system: "s", user: "u" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TruncatedError);
    expect((err as Error).message).toContain(RECHECK_MODEL);
    expect((err as Error).message).toContain("finish_reason length");
  });
});

/**
 * A sealed verify report body for the top-up tests: the hash and version come
 * from the staged day, so topUp's staleness gate accepts it.
 */
const reportBody = (
  day: Day,
  validAnswers: Record<string, number>,
  loadedPages: Record<string, string[]> = {},
): Omit<VerifyReport, "seal"> => ({
  dayId: day.dayId,
  contentVersion: day.contentVersion,
  contentHash: contentHash(day.prompts),
  passed: false,
  providers: ["fixture"],
  validAnswers,
  issues: [],
  dropped: [],
  loadedPages,
  verifiedAt: "2026-12-01T00:00:00.000Z",
});

const writeReport = (
  root: string,
  day: Day,
  validAnswers: Record<string, number>,
  loadedPages: Record<string, string[]> = {},
) => {
  const d = dirs(root);
  const body = reportBody(day, validAnswers, loadedPages);
  writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, {
    ...body,
    seal: sealReport(body),
  });
};

/** A verify stand-in for the top-up loop: returns the given counts, writes nothing. */
const fakeVerify =
  (validAnswers: Record<string, number>) =>
  async (day: Day): Promise<VerifyReport> => {
    const body = reportBody(day, validAnswers);
    return { ...body, seal: sealReport(body) };
  };

/** A top-up reply with n genuinely new answers, tagged so rounds stay distinct. */
const topUpReply = (tag: string, n = 3) =>
  chatBody(
    JSON.stringify({
      answers: Array.from({ length: n }, (_, i) => ({
        display: `Fresh ${tag} answer ${i + 1}`,
        aliases: [`fresh-${tag}-${i + 1}`],
        tier: "baseline",
        estShare: 0.05,
        sources: [{ url: "https://example.com/fresh", title: "Fresh" }],
      })),
    }),
  );

/** Stages one fixture day and returns it as parsed from disk. */
const stageFixtureDay = async (root: string): Promise<Day> => {
  await generate(root, {
    provider: fakeGroq(await dayBodies("2026-12-01")).provider,
    from: "2026-12-01",
    days: 1,
    firstNumber: 1,
  });
  return DaySchema.parse(
    JSON.parse(
      readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
    ),
  );
};

/** Valid counts with only the named prompt under the 12 minimum. */
const thinCounts = (valid: number): Record<string, number> => ({
  "2026-12-01-1": valid,
  "2026-12-01-2": 12,
  "2026-12-01-3": 12,
  "2026-12-01-4": 12,
  "2026-12-01-5": 12,
  "2026-12-01-6": 12,
  "2026-12-01-7": 12,
});

describe("top-up (D-111)", () => {
  it("asks shortfall x 2.5 per thin prompt, avoids drafted answers, names the loaded pages, one prompt per call", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    writeReport(root, day, thinCounts(10), {
      "2026-12-01-1": [
        "https://example.com/loaded-a",
        "https://example.com/loaded-b",
      ],
    });
    const run = fakeGroq([topUpReply("one")]);
    const verified: number[] = [];
    const result = await topUp(root, {
      provider: run.provider,
      dayId: "2026-12-01",
      verify: async (d) => {
        verified.push(d.prompts[0]?.answers.length ?? 0);
        return fakeVerify({ ...thinCounts(12) })(d);
      },
    });
    // one call, for the one thin prompt
    expect(run.requests).toHaveLength(1);
    const req = run.requests[0] as Record<string, unknown>;
    // shortfall 2 x 2.5 = 5 more answers
    expect(systemText(req)).toContain('{"answers":[5 items]}');
    expect(systemText(req)).toContain("Aim for 5 new answers");
    const user = userText(req);
    expect(user).toContain(`Prompt: ${day.prompts[0]?.text}`);
    expect(user.split("Prompt: ")).toHaveLength(2);
    // the avoid list carries the drafted answers
    expect(user).toContain("1. Fixture 21 answer a");
    // the loaded pages are named
    expect(user).toContain("- https://example.com/loaded-a");
    expect(user).toContain("- https://example.com/loaded-b");
    // the new answers are merged into the staged prompt only
    const after = DaySchema.parse(
      JSON.parse(
        readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
      ),
    );
    expect(after.prompts[0]?.answers).toHaveLength(21);
    expect(after.prompts[1]?.answers).toHaveLength(18);
    expect(after.contentVersion).not.toBe(day.contentVersion);
    expect(result.rounds).toBe(1);
    expect(verified).toEqual([21]);
    expect(printedLines(vi.mocked(console.log))).toContain(
      "top-up 2026-12-01: every prompt is at 12+ valid answers after 1 round(s)",
    );
  });

  it("caps at 2 rounds and reports prompts still under 12 with their counts and commands", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    writeReport(root, day, thinCounts(10));
    const run = fakeGroq([topUpReply("one"), topUpReply("two")]);
    const result = await topUp(root, {
      provider: run.provider,
      dayId: "2026-12-01",
      verify: fakeVerify(thinCounts(10)),
    });
    // exactly two rounds, no third call
    expect(run.requests).toHaveLength(2);
    expect(result.rounds).toBe(2);
    // both rounds merged
    const after = DaySchema.parse(
      JSON.parse(
        readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
      ),
    );
    expect(after.prompts[0]?.answers).toHaveLength(24);
    const printed = printedLines(spy);
    expect(printed).toContain(
      "top-up 2026-12-01: 2 of 2 round(s) used; 1 prompt(s) still under 12:",
    );
    expect(printed).toContain(
      "2026-12-01-1: 10 valid — npm run content:generate -- --top-up 2026-12-01",
    );
  });

  it("reports a prompt whose top-up replies all collide and leaves the day as it is", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    writeReport(root, day, thinCounts(10));
    const colliding = chatBody(
      JSON.stringify({
        answers: [
          {
            display: "Fixture 21 answer a",
            aliases: [],
            tier: "baseline",
            estShare: 0.05,
            sources: [{ url: "https://example.com/x", title: "x" }],
          },
        ],
      }),
    );
    // both rounds burn their repair budget on colliding replies: 4 attempts
    // per round, then the prompt is reported, never silently accepted
    const run = fakeGroq(Array.from({ length: 8 }, () => colliding));
    const result = await topUp(root, {
      provider: run.provider,
      dayId: "2026-12-01",
      verify: fakeVerify(thinCounts(10)),
    });
    expect(run.requests).toHaveLength(8);
    expect(result.rounds).toBe(2);
    const after = DaySchema.parse(
      JSON.parse(
        readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
      ),
    );
    expect(after.prompts[0]?.answers).toHaveLength(18);
    const printed = printedLines(spy);
    expect(printed).toContain("no top-up merged after 4 attempt(s)");
    expect(printed).toContain(
      "2026-12-01-1: 10 valid — npm run content:generate -- --top-up 2026-12-01",
    );
    expect(result.day.prompts[0]?.answers).toHaveLength(18);
  });

  it("fails with the recovery path when there is no verify report", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root);
    const run = fakeGroq([]);
    await expect(
      topUp(root, {
        provider: run.provider,
        dayId: "2026-12-01",
        verify: fakeVerify(thinCounts(12)),
      }),
    ).rejects.toThrow(/no verify report for 2026-12-01/);
    expect(run.requests).toHaveLength(0);
  });

  it("fails when the report is older than the staged day", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    const d = dirs(root);
    const body = {
      ...reportBody(day, thinCounts(10)),
      contentHash: "00000000000",
      contentVersion: "h00000000000",
    };
    writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, {
      ...body,
      seal: sealReport(body),
    });
    const run = fakeGroq([]);
    await expect(
      topUp(root, {
        provider: run.provider,
        dayId: "2026-12-01",
        verify: fakeVerify(thinCounts(12)),
      }),
    ).rejects.toThrow(/older than the staged day/);
    expect(run.requests).toHaveLength(0);
  });

  it("computes the target from the shortfall", () => {
    expect(TOP_UP_FACTOR).toBe(2.5);
    expect(topUpTarget(10)).toBe(5);
    expect(topUpTarget(2)).toBe(25);
    expect(topUpTarget(0)).toBe(30);
    expect(topUpTarget(12)).toBe(0);
    expect(topUpTarget(16)).toBe(0);
  });

  it("merges only genuinely new answers", () => {
    const existing = [
      { display: "Qdrant", aliases: ["qdrant db"] },
      { display: "Weaviate", aliases: [] },
    ];
    const incoming = [
      { display: "Milvus", aliases: [] }, // new: kept
      { display: "qdrant", aliases: [] }, // collides with a drafted display
      { display: "Qdrant DB", aliases: [] }, // collides with a drafted alias
      { display: "Weaviate", aliases: ["wv"] }, // collides with a drafted display
      { display: "Chroma", aliases: ["chroma"] }, // collides with itself
      { display: "  ", aliases: [] }, // no usable display
      { display: "Vespa", aliases: ["vespa ai"] }, // new: kept
    ];
    const merged = mergeTopUpAnswers(existing, incoming);
    expect(merged.map((a) => a?.display)).toEqual(["Milvus", "Vespa"]);
  });
});

describe("redraft-prompt (D-111)", () => {
  it.each([false, true])(
    "redrafts only the named prompt (prefer projects: %s)",
    async (preferProjectTopics) => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const root = tmpRoot();
      const day = await stageFixtureDay(root);
      const position = 5;
      // the same deterministic draw the command uses
      const topic = preferProjectTopics
        ? drawTopics(
            day.dayId,
            usedSubjects(root),
            TOPIC_POOL.filter(
              (t) => t.category === "software" || t.category === "tools",
            ),
            new Set(),
            day.prompts
              .filter((p) => p.position !== position)
              .map((p) => p.text),
            1,
          )[0]
        : drawTopics(day.dayId, usedSubjects(root))[0];
      if (topic === undefined) throw new Error("fixture");
      const single = chatBody(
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
      );
      const answers = await goodAnswersReply(
        "Name a fixture redraft prompt",
      ).then(chatBody);
      const run = fakeGroq([single, answers]);
      const updated = await redraftPrompt(root, {
        provider: run.provider,
        dayId: day.dayId,
        position,
        preferProjectTopics,
      });
      // two calls: the single-prompt text call, then its answers call
      expect(run.requests).toHaveLength(2);
      expect(systemText(run.requests[0] as Record<string, unknown>)).toContain(
        '{"prompts":[1 item]}',
      );
      expect(userText(run.requests[0] as Record<string, unknown>)).toContain(
        `Assigned subject: ${topic.topic}`,
      );
      expect(userText(run.requests[1] as Record<string, unknown>)).toContain(
        "Prompt: Name a fixture redraft prompt",
      );
      // only prompt 5 changed; the other six keep text and answers
      expect(updated.prompts[4]?.text).toBe("Name a fixture redraft prompt");
      expect(updated.prompts[4]?.answers).toHaveLength(18);
      for (const i of [0, 1, 2, 3, 5, 6]) {
        expect(updated.prompts[i]?.text).toBe(day.prompts[i]?.text);
        expect(updated.prompts[i]?.answers).toHaveLength(18);
      }
      // staged with a new content version
      const staged = DaySchema.parse(
        JSON.parse(
          readFileSync(`${dirs(root).stagingDays}/2026-12-01.json`, "utf8"),
        ),
      );
      expect(staged.prompts[4]?.text).toBe("Name a fixture redraft prompt");
      expect(staged.contentVersion).not.toBe(day.contentVersion);
      expect(printedLines(spy)).toContain(`new subject "${topic.topic}"`);
      expect(printedLines(spy)).toContain(
        "run content:verify --only 2026-12-01 --force",
      );
    },
  );

  it.each([false, true])(
    "tries one alternate after repeated duplicate aliases (alternate fails: %s)",
    async (fails) => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const root = tmpRoot();
      const day = await stageFixtureDay(root);
      const used = usedSubjects(root);
      const [first] = drawTopics(day.dayId, used);
      if (!first) throw new Error("fixture");
      used.add(first.topic);
      const firstText = `Name a ${first.topic}`;
      used.add(subjectOfPrompt(firstText));
      const avoid = [
        ...day.prompts.filter((p) => p.position !== 5).map((p) => p.text),
        firstText,
      ];
      const [alt] = drawTopics(
        day.dayId,
        used,
        TOPIC_POOL,
        new Set(),
        avoid,
        1,
      );
      if (!alt) throw new Error("fixture");
      const textReply = (topic: NonNullable<typeof first>) =>
        chatBody(
          JSON.stringify({
            prompts: [
              {
                text: `Name a ${topic.topic}`,
                category: topic.category,
                evergreen: true,
                accessible: true,
              },
            ],
          }),
        );
      const good = await goodAnswersReply(firstText);
      const bad = JSON.parse(good);
      bad.answers[1].aliases = bad.answers[0].aliases;
      const badAttempts = Array(4).fill(chatBody(JSON.stringify(bad)));
      const run = fakeGroq([
        textReply(first),
        ...badAttempts,
        textReply(alt),
        ...(fails ? badAttempts : [chatBody(good)]),
      ]);
      const path = `${dirs(root).stagingDays}/${day.dayId}.json`;
      const before = readFileSync(path, "utf8");
      const result = redraftPrompt(root, {
        provider: run.provider,
        dayId: day.dayId,
        position: 5,
      });
      if (fails) {
        await expect(result).rejects.toThrow(/alias not unique/);
        expect(readFileSync(path, "utf8")).toBe(before);
        expect(run.requests).toHaveLength(10);
      } else {
        const updated = await result;
        expect(updated.prompts[4]?.text).toBe(`Name a ${alt.topic}`);
        expect(updated.prompts.filter((p) => p.position !== 5)).toEqual(
          day.prompts.filter((p) => p.position !== 5),
        );
        expect(run.requests).toHaveLength(7);
      }
      expect(userText(run.requests[5])).toContain(
        `Assigned subject: ${alt.topic}`,
      );
    },
  );

  it("repairs a redraft that repeats a kept prompt, naming the collision", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    const topic = drawTopics(day.dayId, usedSubjects(root))[0];
    if (topic === undefined) throw new Error("fixture");
    const dupText = day.prompts[0]?.text;
    if (dupText === undefined) throw new Error("fixture");
    const dup = chatBody(
      JSON.stringify({
        prompts: [
          {
            text: dupText,
            category: topic.category,
            evergreen: true,
            accessible: true,
          },
        ],
      }),
    );
    const good = chatBody(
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
    );
    const answers = await goodAnswersReply(
      "Name a fixture redraft prompt",
    ).then(chatBody);
    const run = fakeGroq([dup, good, answers]);
    const updated = await redraftPrompt(root, {
      provider: run.provider,
      dayId: day.dayId,
      position: 5,
    });
    expect(run.requests).toHaveLength(3);
    const feedback = userText(run.requests[1] as Record<string, unknown>);
    expect(feedback).toContain("repeats an earlier prompt");
    expect(feedback).toContain("different angle on the assigned subject");
    expect(updated.prompts[4]?.text).toBe("Name a fixture redraft prompt");
  });

  it("refuses a position outside 1..7", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root);
    const run = fakeGroq([]);
    await expect(
      redraftPrompt(root, {
        provider: run.provider,
        dayId: "2026-12-01",
        position: 9,
      }),
    ).rejects.toThrow(/position must be 1\.\.7/);
    expect(run.requests).toHaveLength(0);
  });
});

describe("redraft subject exclusions (P2-40)", () => {
  it("names the used subjects in the request and draws none of them", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    // The fixture provider's prompt texts name no pool subject, so stage one
    // that does: its seven subjects must land in the exclusion list.
    const extra = testDay();
    extra.dayId = "2026-11-30";
    for (const p of extra.prompts) p.dayId = "2026-11-30";
    writeJsonInside(
      dirs(root).staging,
      `${dirs(root).stagingDays}/2026-11-30.json`,
      extra,
    );
    const used = usedSubjects(root);
    expect(used.size).toBeGreaterThan(0);
    const topic = drawTopics(day.dayId, used)[0];
    if (topic === undefined) throw new Error("fixture");
    const single = chatBody(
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
    );
    const answers = await goodAnswersReply(
      "Name a fixture redraft prompt",
    ).then(chatBody);
    const run = fakeGroq([single, answers]);
    await redraftPrompt(root, {
      provider: run.provider,
      dayId: day.dayId,
      position: 5,
    });
    const user = userText(run.requests[0] as Record<string, unknown>);
    // the exclusion list is in the request, with a used subject on it
    expect(user).toContain("Subjects already used by prompts on other days");
    expect(user).toContain("vector database");
    // the assigned subject is not one of the used ones
    expect(used.has(topic.topic)).toBe(false);
  });

  it("rejects a duplicate subject before any model call is spent", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await stageFixtureDay(root);
    // Stage enough days to name every pool topic, so the draw has nothing
    // fresh left: the redraft must stop before the provider is called.
    const d = dirs(root);
    // Enough staged days to name every pool topic (wrapping around), so the
    // draw has nothing fresh left: the redraft must stop before the provider
    // is called. Pool-size independent: the count follows TOPIC_POOL.length.
    const daysNeeded = Math.ceil(TOPIC_POOL.length / 7) + 1;
    for (let i = 0; i < daysNeeded; i++) {
      const day = testDay();
      // Date-valid ids: November holds 30 days, then October. An invalid
      // date (2026-11-31 and later) would be skipped by the loader and its
      // topics would never join the used set.
      const month = i < 30 ? "11" : "10";
      const dom = i < 30 ? i + 1 : i - 29;
      const dayId = `2026-${month}-${String(dom).padStart(2, "0")}`;
      day.dayId = dayId;
      day.prompts.forEach((p, j) => {
        const t = TOPIC_POOL[(i * 7 + j) % TOPIC_POOL.length];
        if (t === undefined) throw new Error("fixture");
        // The stem, not the topic name: a match field like "no longer" is
        // what the matcher looks for, so the text must carry it.
        p.dayId = dayId;
        p.text = `Name a ${t.match ?? t.topic}`;
      });
      writeJsonInside(d.staging, `${d.stagingDays}/${dayId}.json`, day);
    }
    const run = fakeGroq([]);
    await expect(
      redraftPrompt(root, {
        provider: run.provider,
        dayId: "2026-12-01",
        position: 5,
      }),
    ).rejects.toThrow(/unused, unfailed topics left/);
    expect(run.requests).toHaveLength(0);
  });
});

describe("redraft subject drift (P2-41)", () => {
  it("repairs a redraft that drifts onto a used subject, naming the collision", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    // The fixture provider's prompt texts name no pool subject, so stage one
    // that does: "vector database" must be in the used set the check works
    // against.
    const extra = testDay();
    extra.dayId = "2026-11-30";
    for (const p of extra.prompts) p.dayId = "2026-11-30";
    writeJsonInside(
      dirs(root).staging,
      `${dirs(root).stagingDays}/2026-11-30.json`,
      extra,
    );
    const topic = drawTopics(day.dayId, usedSubjects(root))[0];
    if (topic === undefined) throw new Error("fixture");
    // A prompt phrased off-stem about a subject the fixture day already uses
    // ("vector database"): not a text duplicate, so only the subject check
    // can catch it — the 12-08 shape, where the model drifted onto a subject
    // the exclusion list should have kept out.
    const drift = chatBody(
      JSON.stringify({
        prompts: [
          {
            text: "Name a database built for vector search workloads",
            category: topic.category,
            evergreen: true,
            accessible: true,
          },
        ],
      }),
    );
    const good = chatBody(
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
    );
    const answers = await goodAnswersReply(
      "Name a fixture redraft prompt",
    ).then(chatBody);
    const run = fakeGroq([drift, good, answers]);
    const updated = await redraftPrompt(root, {
      provider: run.provider,
      dayId: day.dayId,
      position: 5,
    });
    expect(run.requests).toHaveLength(3);
    const feedback = userText(run.requests[1] as Record<string, unknown>);
    expect(feedback).toContain("which another prompt already uses");
    expect(feedback).toContain("Stay on the assigned subject");
    expect(updated.prompts[4]?.text).toBe("Name a fixture redraft prompt");
  });

  it("rejects a redraft that returns its own slot's old prompt", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const day = await stageFixtureDay(root);
    const topic = drawTopics(day.dayId, usedSubjects(root))[0];
    if (topic === undefined) throw new Error("fixture");
    // The slot's own old text is not in the avoid list (the slot is being
    // replaced), so the duplicate check passes it; the subject check must
    // still refuse it, because the staged day still names that subject.
    const oldText = day.prompts[4]?.text;
    if (oldText === undefined) throw new Error("fixture");
    const self = chatBody(
      JSON.stringify({
        prompts: [
          {
            text: oldText,
            category: topic.category,
            evergreen: true,
            accessible: true,
          },
        ],
      }),
    );
    const good = chatBody(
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
    );
    const answers = await goodAnswersReply(
      "Name a fixture redraft prompt",
    ).then(chatBody);
    const run = fakeGroq([self, good, answers]);
    const updated = await redraftPrompt(root, {
      provider: run.provider,
      dayId: day.dayId,
      position: 5,
    });
    expect(run.requests).toHaveLength(3);
    expect(userText(run.requests[1] as Record<string, unknown>)).toContain(
      "which another prompt already uses",
    );
    expect(updated.prompts[4]?.text).toBe("Name a fixture redraft prompt");
  });
});
