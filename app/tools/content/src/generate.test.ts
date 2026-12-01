import { existsSync, readFileSync } from "node:fs";
import { DaySchema } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AttemptRecord,
  countPrompts,
  extractJsonObject,
  generate,
  rangeFor,
  repairFeedback,
} from "./generate.ts";
import { dirs, writeJsonInside } from "./paths.ts";
import {
  fixtureProvider,
  GENERATE_MODEL,
  providerFromEnv,
  RECHECK_MAX_COMPLETION_TOKENS,
  RECHECK_MODEL,
  TruncatedError,
} from "./provider.ts";
import { tmpRoot } from "./testkit.ts";

// A fake key shape, only used to prove that it never reaches the output.
const KEY = "test-key-not-real-0001";

const chatBody = (content: string, finishReason = "stop") => ({
  choices: [{ message: { content }, finish_reason: finishReason }],
  usage: { prompt_tokens: 120, completion_tokens: 900, total_tokens: 1020 },
});

/**
 * A schema-valid seven-prompt reply, straight from the fixture provider. The
 * texts vary with the day id (D-103), so replies for different days never
 * collide in the generator's duplicate check.
 */
const goodReply = (dayId = ""): Promise<string> =>
  fixtureProvider().complete({
    task: "generate",
    system: "",
    user:
      dayId === "" ? "" : `Day ${dayId}. Topic seeds for the seven prompts:`,
  });

const replyWithPrompts = async (n: number): Promise<string> => {
  const obj = JSON.parse(await goodReply()) as { prompts: unknown[] };
  obj.prompts = obj.prompts.slice(0, n);
  return JSON.stringify(obj);
};

/** A Groq provider whose replies come from the given list, in order. */
const fakeGroq = (bodies: unknown[]) => {
  const requests: Record<string, unknown>[] = [];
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
      sleep: async () => {},
    },
  );
  if (!provider) throw new Error("no provider");
  return { provider, requests };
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("repair path", () => {
  it("repairs a five-prompt reply into a valid staged day", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq([
      chatBody(await replyWithPrompts(5)),
      chatBody(await goodReply()),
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
    expect(requests).toHaveLength(2);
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

  it("does not parse a truncated reply, retries, and then succeeds", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const truncated = `${(await goodReply()).slice(0, 200)}...`;
    const { provider, requests } = fakeGroq([
      chatBody(truncated, "length"),
      chatBody(await goodReply()),
    ]);
    const root = tmpRoot();
    const files = await generate(root, {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(printedLines(spy)).toContain("finish_reason length");
    const feedback = userText(requests[1]);
    expect(feedback).toContain("cut off");
  });

  it("parses a reply with reasoning text around the JSON", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const wrapped = `Sure, here is the day you asked for:\n${await goodReply()}\nHope that helps!`;
    const { provider } = fakeGroq([chatBody(wrapped)]);
    const files = await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(files).toHaveLength(1);
  });

  it("gives a clear error after three repairs and stages nothing", async () => {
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
      chatBody(await goodReply()),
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
    expect(countPrompts(await goodReply())).toBe(7);
    expect(countPrompts(await replyWithPrompts(5))).toBe(5);
    expect(countPrompts("garbage")).toBeNull();
    expect(countPrompts('{"prompts":"seven"}')).toBeNull();
  });

  it("builds feedback that names the problem", () => {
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
});

describe("resume", () => {
  it("skips staged days on a rerun without any model call", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const first = fakeGroq([
      chatBody(await goodReply("2026-12-01")),
      chatBody(await goodReply("2026-12-02")),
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
      provider: fakeGroq([chatBody(await goodReply())]).provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const rerun = fakeGroq([chatBody(await goodReply())]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
      force: true,
    });
    expect(rerun.requests).toHaveLength(1);
    expect(files).toHaveLength(1);
  });

  it("redrafts a staged file that fails the schema", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    await generate(root, {
      provider: fakeGroq([chatBody(await goodReply())]).provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, {
      prompts: "not a day",
    });
    const rerun = fakeGroq([chatBody(await goodReply())]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    expect(rerun.requests).toHaveLength(1);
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
      chatBody(await goodReply("2026-12-01")),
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
    const rerun = fakeGroq([chatBody(await goodReply("2026-12-02"))]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 2,
      firstNumber: 1,
    });
    expect(rerun.requests).toHaveLength(1);
    expect(files).toHaveLength(1);
    const d = dirs(root);
    expect(existsSync(`${d.stagingDays}/2026-12-01.json`)).toBe(true);
    expect(existsSync(`${d.stagingDays}/2026-12-02.json`)).toBe(true);
  });
});

describe("duplicate avoidance (D-103)", () => {
  const stageOneDay = async (root: string) => {
    await generate(root, {
      provider: fakeGroq([chatBody(await goodReply("2026-12-01"))]).provider,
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

  it("carries the staged prompt texts into the request as a list to avoid", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const stagedText = await stageOneDay(root);
    const rerun = fakeGroq([chatBody(await goodReply("2026-12-02"))]);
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

  it("redrafts a draft that repeats an earlier day's prompt instead of staging it", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = tmpRoot();
    const stagedText = await stageOneDay(root);
    const dup = JSON.parse(await goodReply()) as {
      prompts: { text: string }[];
    };
    const dupFirst = dup.prompts[0];
    if (!dupFirst) throw new Error("fixture");
    dupFirst.text = stagedText;
    const rerun = fakeGroq([
      chatBody(JSON.stringify(dup)),
      chatBody(await goodReply("2026-12-02")),
    ]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-02",
      days: 1,
      firstNumber: 2,
    });
    expect(rerun.requests).toHaveLength(2);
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
    const obj = JSON.parse(await goodReply()) as {
      prompts: { text: string }[];
    };
    const objFirst = obj.prompts[0];
    if (!objFirst) throw new Error("fixture");
    objFirst.text = stagedText;
    const rerun = fakeGroq([chatBody(JSON.stringify(obj))]);
    const files = await generate(root, {
      provider: rerun.provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
      force: true,
    });
    expect(rerun.requests).toHaveLength(1);
    expect(files).toHaveLength(1);
  });
});

describe("draft volume and --only (D-107)", () => {
  /** The system message of a captured request body. */
  const systemText = (req: Record<string, unknown> | undefined): string => {
    const messages = req?.messages;
    if (!Array.isArray(messages)) return "";
    const system = messages[0];
    if (typeof system !== "object" || system === null) return "";
    const content = (system as { content?: unknown }).content;
    return typeof content === "string" ? content : "";
  };

  it("asks for 18 to 20 answers per prompt with canonical-page sources", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { provider, requests } = fakeGroq([chatBody(await goodReply())]);
    await generate(tmpRoot(), {
      provider,
      from: "2026-12-01",
      days: 1,
      firstNumber: 1,
    });
    const system = systemText(requests[0]);
    expect(system).toContain("aim for 20, at least 18");
    expect(system).toContain("canonical page");
    expect(system).toContain("never a guessed deep link");
    expect(system).toContain("the page must name the answer");
  });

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
