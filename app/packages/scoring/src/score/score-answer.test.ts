import type { CachedScore, ScoreOutcome } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { ans, judgeOut, makeDeps, testPrompt } from "../testing";
import { scoreAnswer, scoreAnswerWith } from "./score-answer";

const prompt = testPrompt([
  ans("py", "Python", "baseline", ["py"]),
  ans("zig", "Zig", "frontier"),
  ans("gpt4", "GPT-4", "fine"),
  ans("pytorch", "PyTorch", "fine"),
]);
const run = (raw: string, deps = makeDeps({})) =>
  scoreAnswer({ prompt, rawAnswer: raw }, deps);

describe("scoreAnswer order and provenance", () => {
  it("exact", async () => {
    const o = await run("  PYTHON ");
    expect(o).toMatchObject({
      status: "scored",
      tier: "baseline",
      normalised: "python",
      provenance: { scoredBy: "exact", at: "2026-11-28T10:00:00.000Z" },
    });
  });
  it("alias", async () => {
    expect(await run("py")).toMatchObject({
      tier: "baseline",
      provenance: { scoredBy: "alias" },
    });
  });
  it("fuzzy", async () => {
    expect(await run("pyhton")).toMatchObject({
      tier: "baseline",
      provenance: { scoredBy: "fuzzy" },
    });
  });
  it("fuzzy runs before the judge", async () => {
    const deps = makeDeps({});
    await run("pyhton", deps);
    expect(deps.provider.calls).toHaveLength(0);
  });
  it("D-007: gpt-5 does not fuzz to gpt-4, and falls through to the judge", async () => {
    const deps = makeDeps({
      script: { "gpt-5": judgeOut({ tier: "frontier", confidence: 0.9 }) },
    });
    const o = await run("gpt-5", deps);
    expect(o).toMatchObject({
      tier: "emergent",
      matched: null,
      provenance: { scoredBy: "judge" },
    });
  });
  it("D-007 option off restores the old fuzzy match", async () => {
    const o = await scoreAnswerWith(
      { prompt, rawAnswer: "gpt-5" },
      makeDeps({}),
      { blockFuzzyOnDigitDifference: false },
    );
    expect(o).toMatchObject({
      tier: "fine",
      provenance: { scoredBy: "fuzzy" },
    });
  });
  it("D-007: exact and alias are not affected", async () => {
    expect(await run("gpt-4")).toMatchObject({
      provenance: { scoredBy: "exact" },
    });
  });

  it("cache comes after fuzzy and before the bank", async () => {
    const cache = new Map<string, CachedScore>();
    const cached = {
      status: "scored",
      tier: "slop",
      matched: null,
      normalised: "rust",
      provenance: {
        scoredBy: "judge",
        provider: "groq",
        model: "m",
        promptVersion: "judge-v1",
        at: "2026-11-27T10:00:00.000Z",
      },
    } as const;
    cache.set("p1|rust", {
      outcome: cached,
      createdAt: "2026-11-27T10:00:00.000Z",
    });
    const deps = makeDeps({
      cache,
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "rust",
          outcome: { kind: "scored", tier: "frontier", matchedAnswerId: null },
        }),
      },
    });
    const o = await run("rust", deps);
    expect(o).toMatchObject({
      tier: "slop",
      provenance: {
        scoredBy: "cache",
        provider: "groq",
        promptVersion: "judge-v1",
      },
    });
  });

  it("a malformed or throwing cache is a miss", async () => {
    const deps = makeDeps({ script: { rust: judgeOut() } });
    deps.cache = {
      get: async () =>
        ({ outcome: { status: "scored" } }) as unknown as CachedScore,
      put: async () => {
        throw new Error("write failed");
      },
    };
    expect(await run("rust", deps)).toMatchObject({
      provenance: { scoredBy: "judge" },
    });
    deps.cache.get = async () => {
      throw new Error("kv down");
    };
    expect(await run("rust", deps)).toMatchObject({ status: "scored" });
  });

  it("bank gives Frontier for an unlisted answer and skips the judge", async () => {
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "odin",
          outcome: { kind: "scored", tier: "frontier", matchedAnswerId: null },
        }),
      },
    });
    expect(await run("odin", deps)).toMatchObject({
      tier: "frontier",
      provenance: { scoredBy: "bank" },
    });
    expect(deps.provider.calls).toHaveLength(0);
  });
  it("bank entry resolves its matched answer, and a stale id is skipped", async () => {
    const mk = (id: string | null) =>
      makeDeps({
        script: { odin: judgeOut({ tier: "slop" }) },
        bank: {
          get: async () => ({
            promptId: "p1",
            norm: "odin",
            outcome: {
              kind: "scored" as const,
              tier: "fine" as const,
              matchedAnswerId: id,
            },
          }),
        },
      });
    expect(await run("odin", mk("zig"))).toMatchObject({
      matched: { id: "zig" },
      provenance: { scoredBy: "bank" },
    });
    expect(await run("odin", mk("gone"))).toMatchObject({
      provenance: { scoredBy: "judge" },
    });
  });
  it("a stale bank row stored above the day's current tier cannot lift the score (P2-40)", async () => {
    // The bank stores "frontier" for py, whose current tier is baseline: the
    // served tier is the lower of the two, the same cap the cache path applies.
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "odin",
          outcome: {
            kind: "scored" as const,
            tier: "frontier" as const,
            matchedAnswerId: "py",
          },
        }),
      },
    });
    expect(await run("odin", deps)).toMatchObject({
      tier: "baseline",
      matched: { id: "py" },
      provenance: { scoredBy: "bank" },
    });
    expect(deps.provider.calls).toHaveLength(0);
  });
  it("a bank row stored under the current tier still serves the stored tier", async () => {
    // The bank stores "fine" for zig, whose current tier is frontier: the
    // served tier is the lower of the two, so the stored one stands.
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "odin",
          outcome: {
            kind: "scored" as const,
            tier: "fine" as const,
            matchedAnswerId: "zig",
          },
        }),
      },
    });
    expect(await run("odin", deps)).toMatchObject({
      tier: "fine",
      matched: { id: "zig" },
      provenance: { scoredBy: "bank" },
    });
  });
  it("a no_signal bank entry is no_signal 'unrecognised'", async () => {
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "odin",
          outcome: { kind: "no_signal" },
        }),
      },
    });
    expect(await run("odin", deps)).toEqual({
      status: "no_signal",
      normalised: "odin",
      reason: "unrecognised",
    });
  });

  it("judge records provenance and caches the result", async () => {
    const cache = new Map<string, CachedScore>();
    const deps = makeDeps({
      cache,
      script: { odin: judgeOut({ tier: "fine" }) },
    });
    const o = await run("odin", deps);
    expect(o).toMatchObject({
      tier: "fine",
      provenance: {
        scoredBy: "judge",
        provider: "fixture",
        model: "fixture-v1",
        promptVersion: "judge-v2",
      },
    });
    expect(cache.get("p1|odin")?.outcome).toEqual(o);
    const again = await run("odin", deps);
    expect(again).toMatchObject({ provenance: { scoredBy: "cache" } });
    expect(deps.provider.calls).toHaveLength(1);
  });

  it("judge matchedDisplay is used only on an exact match with the list", async () => {
    const deps = makeDeps({
      script: {
        ziglang: judgeOut({ matchedDisplay: "Zig", tier: "slop" }),
        evil: judgeOut({ matchedDisplay: "zig", tier: "frontier" }),
      },
    });
    expect(await run("ziglang", deps)).toMatchObject({
      tier: "frontier",
      matched: { id: "zig" },
    });
    expect(await run("evil", deps)).toMatchObject({
      tier: "emergent",
      matched: null,
    });
  });
});

describe("every no_signal reason", () => {
  const expectReason = (o: ScoreOutcome, reason: string) =>
    expect(o).toMatchObject({ status: "no_signal", reason });

  it("empty", async () => expectReason(await run("   "), "empty"));
  it("too_long", async () =>
    expectReason(await run("a".repeat(61)), "too_long"));
  it("too_long against a stricter policy", async () => {
    const deps = makeDeps({});
    deps.policy = { ...deps.policy, maxAnswerLength: 5 };
    expectReason(await run("abcdefgh", deps), "too_long");
  });
  it("unrecognised (bank says no signal)", async () => {
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "x1",
          outcome: { kind: "no_signal" },
        }),
      },
    });
    expectReason(await run("x1", deps), "unrecognised");
  });
  it("low_confidence", async () => {
    const deps = makeDeps({ script: { odin: judgeOut({ confidence: 0.3 }) } });
    expectReason(await run("odin", deps), "low_confidence");
  });
  it("low_confidence for an invalid verdict between 0.6 and 0.8", async () => {
    const deps = makeDeps({
      script: { odin: judgeOut({ valid: false, tier: null, confidence: 0.7 }) },
    });
    expectReason(await run("odin", deps), "low_confidence");
  });
  it("judge_unavailable when the chain has nothing", async () => {
    expectReason(await run("odin", makeDeps({})), "judge_unavailable");
  });
  it("judge_unavailable when the chain throws", async () => {
    const deps = makeDeps({
      judge: {
        judge: async () => {
          throw new Error("x");
        },
      },
    });
    expectReason(await run("odin", deps), "judge_unavailable");
  });
  it("judge_unavailable when the chain returns a malformed output", async () => {
    const deps = makeDeps({
      judge: {
        judge: async () => ({
          final: {
            ok: true as const,
            // biome-ignore lint/suspicious/noExplicitAny: deliberately malformed
            output: { valid: true } as any,
            provider: "x",
            model: "y",
            latencyMs: 1,
          },
          attempts: [],
        }),
      },
    });
    expectReason(await run("odin", deps), "judge_unavailable");
  });
  it("budget_exhausted, and the judge is not called", async () => {
    const deps = makeDeps({
      script: { odin: judgeOut() },
      budget: { tryConsume: async () => false },
    });
    expectReason(await run("odin", deps), "budget_exhausted");
    expect(deps.provider.calls).toHaveLength(0);
  });
  it("budget_exhausted when the budget store throws", async () => {
    const deps = makeDeps({
      script: { odin: judgeOut() },
      budget: {
        tryConsume: async () => {
          throw new Error("down");
        },
      },
    });
    expectReason(await run("odin", deps), "budget_exhausted");
  });
  it("budget is not spent on exact, fuzzy, cache or bank hits", async () => {
    let n = 0;
    const deps = makeDeps({
      budget: {
        tryConsume: async () => {
          n++;
          return true;
        },
      },
    });
    await run("python", deps);
    await run("pyhton", deps);
    expect(n).toBe(0);
  });
});

describe("hallucination", () => {
  it("scores hall only when the judge is sure", async () => {
    const deps = makeDeps({
      script: {
        banana: judgeOut({ valid: false, tier: null, confidence: 0.85 }),
      },
    });
    expect(await run("banana", deps)).toMatchObject({
      status: "scored",
      tier: "hall",
      matched: null,
    });
  });
  it("B-22: a plausible but unlisted answer at judge-v2's unsure confidence is no_signal, never hall", async () => {
    const deps = makeDeps({
      script: {
        // What judge-v2 asks for when the answer is real but the judge is unsure:
        // valid false, confidence below 0.6.
        "ibm as/400": judgeOut({
          valid: false,
          tier: null,
          confidence: 0.55,
          reason: "a real mainframe, but not in the accepted list",
        }),
      },
    });
    expect(await run("IBM AS/400", deps)).toMatchObject({
      status: "no_signal",
      reason: "low_confidence",
    });
  });
});

describe("B-22: the owner's typed plain form matches through an added alias", () => {
  const mainframe = testPrompt([
    ans("ibm-system-360-model-91", "IBM System/360 Model 91", "slop", [
      "System/360 Model 91",
      "IBM 360/91",
      "IBM System/360",
      "System/360",
    ]),
  ]);
  const runMainframe = (raw: string) =>
    scoreAnswer({ prompt: mainframe, rawAnswer: raw }, makeDeps({}));

  it("scores the exact typed answer from the bug report as an alias", async () => {
    expect(await runMainframe("IBM System/360")).toMatchObject({
      status: "scored",
      tier: "slop",
      normalised: "ibm system/360",
      provenance: { scoredBy: "alias" },
    });
  });
  it("scores the bare family form too", async () => {
    expect(await runMainframe("system/360")).toMatchObject({
      status: "scored",
      tier: "slop",
      provenance: { scoredBy: "alias" },
    });
  });
  it("still leaves a different family to the judge (failure path)", async () => {
    // No scripted reply: the chain has nothing, so the answer is no_signal, not a zero.
    expect(await runMainframe("IBM System/370")).toMatchObject({
      status: "no_signal",
    });
  });
});

const cachedEntry = (
  over: Partial<Extract<ScoreOutcome, { status: "scored" }>>,
): CachedScore => ({
  outcome: {
    status: "scored",
    tier: "fine",
    matched: null,
    normalised: "rust",
    provenance: {
      scoredBy: "judge",
      provider: "groq",
      model: "m",
      promptVersion: "judge-v1",
      at: "2026-11-27T10:00:00.000Z",
    },
    ...over,
  },
  createdAt: "2026-11-27T10:00:00.000Z",
});

describe("cache hardening (D-012)", () => {
  it("a removed answer is a miss and goes to the judge", async () => {
    const gone = { ...ans("gone", "Gone", "frontier") };
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "frontier", matched: gone })],
    ]);
    const deps = makeDeps({
      cache,
      script: { rust: judgeOut({ tier: "slop" }) },
    });
    expect(await run("rust", deps)).toMatchObject({
      tier: "slop",
      provenance: { scoredBy: "judge" },
    });
    expect(deps.provider.calls).toHaveLength(1);
  });
  it("a changed tier uses the current curated tier, never the stored one", async () => {
    const stale = ans("zig", "Zig", "frontier");
    const current = testPrompt([ans("zig", "Zig", "slop")]);
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "frontier", matched: stale })],
    ]);
    const o = await scoreAnswer(
      { prompt: current, rawAnswer: "rust" },
      makeDeps({ cache }),
    );
    expect(o).toMatchObject({
      tier: "slop",
      matched: { id: "zig", tier: "slop" },
      provenance: { scoredBy: "cache" },
    });
  });
  it("a stored fine match whose answer was later lifted to frontier is a miss", async () => {
    const stored = ans("zig", "Zig", "fine");
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "fine", matched: stored })],
    ]);
    const deps = makeDeps({
      cache,
      script: { rust: judgeOut({ matchedDisplay: "Zig", tier: "slop" }) },
    });
    const o = await run("rust", deps); // prompt lists Zig as frontier
    expect(o).toMatchObject({ provenance: { scoredBy: "judge" } });
    expect(deps.provider.calls).toHaveLength(1);
  });
  it("a tier raised after caching is never served above the stored tier", async () => {
    const stored = ans("pytorch", "PyTorch", "slop");
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "slop", matched: stored })],
    ]); // current list has PyTorch at fine
    expect(await run("rust", makeDeps({ cache }))).toMatchObject({
      tier: "slop",
      provenance: { scoredBy: "cache" },
    });
  });
  it("a tier lowered after caching is served at the lower current tier", async () => {
    const stored = ans("zig", "Zig", "frontier");
    const p = testPrompt([ans("zig", "Zig", "slop")]);
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "frontier", matched: stored })],
    ]);
    const o = await scoreAnswer(
      { prompt: p, rawAnswer: "rust" },
      makeDeps({ cache }),
    );
    expect(o).toMatchObject({
      tier: "slop",
      provenance: { scoredBy: "cache" },
    });
  });
  it("a hit for another prompt (id not in this prompt) never counts", async () => {
    const other = ans("other-prompt-answer", "Odin", "frontier");
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "frontier", matched: other })],
    ]);
    const deps = makeDeps({
      cache,
      script: { rust: judgeOut({ tier: "fine" }) },
    });
    expect(await run("rust", deps)).toMatchObject({
      tier: "fine",
      provenance: { scoredBy: "judge" },
    });
  });
  it("a forged unlisted frontier entry is capped at the unlisted maximum", async () => {
    const cache = new Map([["p1|rust", cachedEntry({ tier: "frontier" })]]);
    expect(await run("rust", makeDeps({ cache }))).toMatchObject({
      tier: "emergent",
      matched: null,
      provenance: { scoredBy: "cache" },
    });
  });
  it("a cached hall and a low unlisted tier are kept", async () => {
    const cache = new Map([
      ["p1|rust", cachedEntry({ tier: "hall" })],
      ["p1|go", cachedEntry({ tier: "slop", normalised: "go" })],
    ]);
    const deps = makeDeps({ cache });
    expect(await run("rust", deps)).toMatchObject({ tier: "hall" });
    expect(await run("go", deps)).toMatchObject({ tier: "slop" });
  });
  it("a judge-claimed match above the cap is not cached; two players each get a judge call", async () => {
    const cache = new Map<string, CachedScore>();
    const deps = makeDeps({
      cache,
      script: { ziglang: judgeOut({ matchedDisplay: "Zig", tier: "slop" }) },
    });
    const a = await run("ziglang", deps);
    const b = await run("ziglang", deps);
    expect(a).toMatchObject({
      tier: "frontier",
      provenance: { scoredBy: "judge" },
    });
    expect(b).toMatchObject({
      tier: "frontier",
      provenance: { scoredBy: "judge" },
    });
    expect(deps.provider.calls).toHaveLength(2);
    expect(cache.size).toBe(0);
  });
  it("a confirmed entry (written by the review) is then served from the cache", async () => {
    const zig = prompt.answers.find((a) => a.id === "zig");
    if (!zig) throw new Error("fixture");
    const cache = new Map([
      [
        "p1|ziglang",
        cachedEntry({ tier: "frontier", matched: zig, normalised: "ziglang" }),
      ],
    ]);
    const deps = makeDeps({ cache });
    expect(await run("ziglang", deps)).toMatchObject({
      tier: "frontier",
      matched: { id: "zig" },
      provenance: { scoredBy: "cache" },
    });
    expect(deps.provider.calls).toHaveLength(0);
  });
  it("a judge-claimed match at or under the cap is still cached", async () => {
    const cache = new Map<string, CachedScore>();
    const deps = makeDeps({
      cache,
      script: {
        "gpt four": judgeOut({ matchedDisplay: "GPT-4", tier: "fine" }),
      },
    });
    expect(await run("gpt four", deps)).toMatchObject({
      tier: "fine",
      matched: { id: "gpt4" },
    });
    expect(cache.size).toBe(1);
    expect(await run("gpt four", deps)).toMatchObject({
      provenance: { scoredBy: "cache" },
    });
  });
  it("an invalid request spends no budget", async () => {
    let n = 0;
    const deps = makeDeps({
      script: { x: judgeOut() },
      budget: {
        tryConsume: async () => {
          n++;
          return true;
        },
      },
    });
    // 61 characters of mixed-row text: over the request's 60 limit, and not mash
    // (P2-37's guard would otherwise catch a single repeated character first).
    deps.normalise = () => ({ ok: true, norm: `${"a".repeat(60)}b` });
    deps.policy = { ...deps.policy, maxAnswerLength: 100 };
    expect(await run("x", deps)).toMatchObject({
      status: "no_signal",
      reason: "judge_unavailable",
    });
    expect(n).toBe(0);
    expect(deps.provider.calls).toHaveLength(0);
  });
});

describe("the deterministic mash guard (P2-37, B-24 follow-up 2)", () => {
  it("routes keyboard mash to no_signal with zero judge calls and zero budget", async () => {
    let spent = 0;
    const deps = makeDeps({
      script: { asdfgh: judgeOut({ valid: false, confidence: 0.95 }) },
      budget: {
        tryConsume: async () => {
          spent++;
          return true;
        },
      },
    });
    for (const mash of ["asdfgh", "qwerty", "zzzz", "qqqqq", "asdfghjkl"]) {
      expect(await run(mash, deps)).toEqual({
        status: "no_signal",
        normalised: mash,
        reason: "low_confidence",
      });
    }
    expect(deps.provider.calls).toHaveLength(0);
    expect(spent).toBe(0);
  });

  it("a listed single-row answer is matched before the guard", async () => {
    const keyboard = testPrompt([ans("qwerty", "QWERTY", "fine")]);
    const o = await scoreAnswer(
      { prompt: keyboard, rawAnswer: "qwerty" },
      makeDeps({}),
    );
    expect(o).toMatchObject({
      status: "scored",
      tier: "fine",
      provenance: { scoredBy: "exact" },
    });
  });

  it("a bank-listed single-row answer is matched before the guard", async () => {
    const deps = makeDeps({
      bank: {
        get: async () => ({
          promptId: "p1",
          norm: "qwerty",
          outcome: { kind: "scored", tier: "fine", matchedAnswerId: null },
        }),
      },
    });
    expect(await run("qwerty", deps)).toMatchObject({
      status: "scored",
      provenance: { scoredBy: "bank" },
    });
  });

  it("failure path: a near-mash string with one off-row letter still reaches the judge", async () => {
    const deps = makeDeps({
      script: { asdfgx: judgeOut({ valid: false, confidence: 0.95 }) },
    });
    expect(await run("asdfgx", deps)).toMatchObject({
      status: "scored",
      tier: "hall",
      provenance: { scoredBy: "judge" },
    });
    expect(deps.provider.calls).toHaveLength(1);
  });

  it("failure path: real answers are never guarded and still reach the judge", async () => {
    const deps = makeDeps({
      script: {
        npm: judgeOut({ tier: "slop" }),
        btrfs: judgeOut({ tier: "fine" }),
      },
    });
    expect(await run("npm", deps)).toMatchObject({
      tier: "slop",
      provenance: { scoredBy: "judge" },
    });
    expect(await run("btrfs", deps)).toMatchObject({
      tier: "fine",
      provenance: { scoredBy: "judge" },
    });
    expect(deps.provider.calls).toHaveLength(2);
  });
});

describe("bank failure paths and alias digits (P1-06 review)", () => {
  it("a bank that throws is a miss", async () => {
    const deps = makeDeps({
      script: { odin: judgeOut({ tier: "slop" }) },
      bank: {
        get: async () => {
          throw new Error("bank down");
        },
      },
    });
    expect(await run("odin", deps)).toMatchObject({
      provenance: { scoredBy: "judge" },
    });
  });
  it("a bank entry that fails the schema is a miss", async () => {
    const deps = makeDeps({
      script: { odin: judgeOut({ tier: "slop" }) },
      bank: {
        get: async () => ({ nonsense: true }) as unknown as never,
      },
    });
    expect(await run("odin", deps)).toMatchObject({
      provenance: { scoredBy: "judge" },
    });
  });
  it("an exact alias match with digits is unaffected by the fuzzy guard", async () => {
    const p = testPrompt([ans("gpt4", "GPT-4", "fine", ["gpt4"])]);
    const o = await scoreAnswer({ prompt: p, rawAnswer: "GPT4" }, makeDeps({}));
    expect(o).toMatchObject({
      tier: "fine",
      provenance: { scoredBy: "alias" },
    });
  });
});
