import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// Tests only, never shipped: the Worker's dev stub is the parity reference (P1-84).
// devstub.ts is imported, not judge.ts: judge.ts pulls in api/src/env.ts, whose
// D1Database type needs the workers types the web tsconfig deliberately does not
// load. The scripted replies are pinned by the unit tests above, which mirror the
// outcomes app/api/src/devstub.test.ts asserts through the real Worker app.
import {
  devStubShare,
  devStubTier,
  closestAnswerSuggestion as workerClosestAnswerSuggestion,
  matchTypoLoose as workerMatchTypoLoose,
} from "@hebbel/api/src/devstub";
import { uuid } from "@hebbel/contracts/src/fixtures";
import { normalise as workerNormalise } from "@hebbel/scoring";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./errors";
import {
  closestAnswer,
  createStaticDemoClient,
  DEV_STUB_NOTE,
  digitsOf,
  editDistance,
  matchTypoLoose,
  normalise,
  stubShare,
  stubTier,
} from "./static-demo";

const DAY = "2026-12-01";
const client = () => createStaticDemoClient({ sessionId: uuid });

const answer = (prompt: number, text: string, attempt: 1 | 2 | 3 = 1) =>
  client().answer({
    dayId: DAY,
    promptId: `${DAY}-${prompt}`,
    answer: text,
    attempt,
  });

const isApiError = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error("expected a rejection");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fixture day reads", () => {
  it("getToday returns the fixture day as a public day", async () => {
    const res = await client().getToday();
    expect(res.dayId).toBe(DAY);
    expect(res.prompts).toHaveLength(7);
    expect(res.timerSeconds).toBe(25);
    const json = JSON.stringify(res);
    expect(json).not.toContain('"answers"');
    expect(json).not.toContain('"aliases"');
    expect(json).not.toContain('"tier"');
    expect(json).not.toContain("estShare");
  });

  it("getDay serves the fixture day and rejects other ids", async () => {
    expect((await client().getDay(DAY)).dayId).toBe(DAY);
    expect((await isApiError(client().getDay("2026-12-02"))).kind).toBe(
      "not_found",
    );
    expect((await isApiError(client().getDay("../../etc"))).kind).toBe(
      "bad_request",
    );
  });

  it("health is ok and names the fixture provider", async () => {
    const h = await client().health();
    expect(h.ok).toBe(true);
    expect(h.contentVersion).toBe("fixture-1");
    expect(h.judge).toEqual([{ provider: "fixture", healthy: true }]);
  });
});

describe("scoring", () => {
  it("scores a listed answer exactly, with its display and tier", async () => {
    const res = await answer(1, "  PYTHON ");
    expect(res).toMatchObject({
      kind: "scored",
      tier: "slop",
      display: "Python",
      scoredBy: "exact",
    });
    expect(res.kind === "scored" && res.rarity.estimated).toBe(true);
  });

  it("scores an alias", async () => {
    const res = await answer(1, "py");
    expect(res).toMatchObject({
      kind: "scored",
      tier: "slop",
      display: "Python",
      scoredBy: "alias",
    });
  });

  it("keeps the scripted replies: bananas hall, elixir fine, asdfgh no signal", async () => {
    expect(await answer(1, "bananas")).toMatchObject({
      kind: "scored",
      tier: "hall",
      display: null,
    });
    expect(await answer(1, "elixir")).toMatchObject({
      kind: "scored",
      tier: "fine",
      display: null,
    });
    expect(await answer(1, "asdfgh")).toMatchObject({
      kind: "no_signal",
      reason: "low_confidence",
      attemptsLeft: 2,
    });
  });

  it("applies the loose typo match and marks the estimate", async () => {
    const res = await answer(4, "nevdia");
    expect(res).toMatchObject({
      kind: "scored",
      tier: "slop",
      display: "Nvidia",
      scoredBy: "judge",
    });
    expect(
      res.kind === "scored" && res.explanation?.endsWith(DEV_STUB_NOTE),
    ).toBe(true);
    expect(res.kind === "scored" && res.rarity.estimated).toBe(true);
  });

  it("scores an unlisted answer with a hash tier and the hash share", async () => {
    const res = await answer(1, "fortranish99");
    expect(res.kind).toBe("scored");
    if (res.kind !== "scored") return;
    expect(["slop", "baseline", "fine", "emergent"]).toContain(res.tier);
    expect(res.display).toBeNull();
    expect(res.rarity.estimated).toBe(true);
    expect(res.rarity.sharePct).toBe(stubShare("fortranish99"));
    expect(res.explanation?.endsWith(DEV_STUB_NOTE)).toBe(true);
  });

  it("a nonsense answer with no letters is no signal", async () => {
    expect(await answer(1, "?!")).toMatchObject({
      kind: "no_signal",
      reason: "unrecognised",
    });
  });

  it("an over-long answer is a bad request, as the Worker's body validation does", async () => {
    expect((await isApiError(answer(1, "a".repeat(80)))).kind).toBe(
      "bad_request",
    );
  });
});

describe("attempts and locks", () => {
  it("allows three no-signal attempts, then answers no signal with 0 left", async () => {
    const c = client();
    const call = (n: 1 | 2 | 3) =>
      c.answer({
        dayId: DAY,
        promptId: `${DAY}-1`,
        answer: "?!",
        attempt: n,
      });
    expect(await call(1)).toMatchObject({ kind: "no_signal", attemptsLeft: 2 });
    expect(await call(2)).toMatchObject({ kind: "no_signal", attemptsLeft: 1 });
    expect(await call(3)).toMatchObject({ kind: "no_signal", attemptsLeft: 0 });
    expect(await call(3)).toMatchObject({ kind: "no_signal", attemptsLeft: 0 });
  });

  it("returns locked with the previous result on a scored prompt", async () => {
    const c = client();
    const first = await c.answer({
      dayId: DAY,
      promptId: `${DAY}-2`,
      answer: "pinecone",
      attempt: 1,
    });
    const again = await c.answer({
      dayId: DAY,
      promptId: `${DAY}-2`,
      answer: "qdrant",
      attempt: 1,
    });
    expect(again).toEqual({ kind: "locked", previous: first });
  });

  it("a scored prompt keeps its stored result in one local-storage key under the marker", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    const markerKeys = () =>
      [...store.keys()].filter((k) => k.startsWith("__HEBBEL_STATIC_DEMO__"));
    await answer(3, "mmlu");
    expect(markerKeys()).toHaveLength(1);
    const saved = store.get(markerKeys()[0] ?? "") ?? "";
    expect(JSON.parse(saved)).toMatchObject({
      [`${DAY}-3`]: { status: "scored" },
    });
    // A fresh client reads the same locks: the prompt stays closed.
    const again = await answer(3, "gpqa");
    expect(again).toMatchObject({ kind: "locked" });
  });

  it("a corrupt local-storage value reads as no locks (failure path)", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => "{not json",
      setItem: () => {},
    });
    const res = await answer(1, "python");
    expect(res).toMatchObject({ kind: "scored" });
  });
});

describe("timeout, report and bad requests", () => {
  it("timeout returns a valid signal_lost with the explanation", async () => {
    const res = await client().timeout({ dayId: DAY, promptId: `${DAY}-1` });
    expect(res.kind).toBe("signal_lost");
    expect(res.rarity.estimated).toBe(true);
    expect(res.rarity.top.length).toBe(3);
    expect(res.explanation).toContain("Fixture explanation");
  });

  it("an answer after a timeout is a bad request (failure path)", async () => {
    const c = client();
    await c.timeout({ dayId: DAY, promptId: `${DAY}-1` });
    const e = await isApiError(
      c.answer({
        dayId: DAY,
        promptId: `${DAY}-1`,
        answer: "python",
        attempt: 1,
      }),
    );
    expect(e.kind).toBe("bad_request");
  });

  it("a second timeout changes nothing", async () => {
    const c = client();
    await c.timeout({ dayId: DAY, promptId: `${DAY}-1` });
    const res = await c.timeout({ dayId: DAY, promptId: `${DAY}-1` });
    expect(res.kind).toBe("signal_lost");
  });

  it("report resolves and validates its body", async () => {
    await expect(
      client().report({ dayId: DAY, promptId: `${DAY}-1`, answer: "python" }),
    ).resolves.toBeUndefined();
    await expect(
      client().report({ dayId: DAY, promptId: `${DAY}-1`, answer: "" }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("rejects malformed requests before scoring", async () => {
    expect((await isApiError(answer(1, ""))).kind).toBe("bad_request");
    expect(
      (
        await isApiError(
          client().answer({
            dayId: DAY,
            promptId: "nope",
            answer: "x",
            attempt: 1,
          }),
        )
      ).kind,
    ).toBe("not_found");
    expect(
      (
        await isApiError(
          client().answer({
            dayId: "2026-13-99",
            promptId: `${DAY}-1`,
            answer: "x",
            attempt: 1,
          }),
        )
      ).kind,
    ).toBe("bad_request");
  });
});

/**
 * The named parity list (P1-84): the stand-in's tier, share, typo match and normaliser
 * must equal the Worker's dev stub for every answer here. It holds a listed answer, an
 * alias, a transposition typo, unlisted answers and the three scripted replies.
 */
const PARITY_ANSWERS = [
  "Python",
  "py",
  "JavaScript",
  "golang",
  "C++",
  "Haskell",
  "Zig",
  "Nim",
  "HellaSwag",
  "pgvector",
  "Tenstorrent",
  "nevdia",
  "fortranish99",
  "bananas",
  "elixir",
  "asdfgh",
  "zzyzx totally unlisted",
] as const;

describe("parity with the Worker's dev stub", () => {
  const chips = JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../../../../content/fixtures/day-fixture.json",
      ),
      "utf8",
    ),
  ) as { prompts: { answers: { display: string; tier: string }[] }[] };
  const accepted =
    chips.prompts[3]?.answers.map((a) => ({
      display: a.display,
      tier: a.tier as "slop" | "baseline" | "fine" | "emergent" | "frontier",
    })) ?? [];
  expect(accepted.length).toBeGreaterThan(5);

  it("covers at least twelve answers including a typo, an alias, an unlisted answer and the script", () => {
    expect(PARITY_ANSWERS.length).toBeGreaterThanOrEqual(12);
    expect(PARITY_ANSWERS).toContain("nevdia");
    expect(PARITY_ANSWERS).toContain("py");
    expect(PARITY_ANSWERS).toContain("fortranish99");
    for (const s of ["bananas", "elixir", "asdfgh"]) {
      expect(PARITY_ANSWERS).toContain(s);
    }
  });

  it.each(PARITY_ANSWERS)(
    "normalises, tiers, shares and typo-matches %s like the Worker",
    (raw) => {
      const w = workerNormalise(raw);
      const d = normalise(raw);
      expect(d).toEqual(w);
      if (!w.ok || !d.ok) return;
      const norm = w.norm;
      expect(stubShare(norm)).toBe(devStubShare(norm));
      expect(stubTier(norm, "emergent")).toBe(devStubTier(norm, "emergent"));
      expect(matchTypoLoose(norm, accepted)).toEqual(
        workerMatchTypoLoose(norm, accepted),
      );
    },
  );

  it("the digit guard keeps gpt-5 away from gpt-4 in both copies", () => {
    expect(digitsOf("gpt-4o")).toBe("4");
    expect(editDistance("gpt-4", "gpt-5", 2)).toBe(1);
    expect(
      matchTypoLoose("gpt-4o", [{ display: "gpt-5", tier: "fine" }]),
    ).toBeNull();
  });

  it("the end-to-end typo result equals the Worker's documented reply", async () => {
    // app/api/src/devstub.test.ts asserts the same outcome through the real Worker app.
    const res = await answer(4, "nevdia");
    expect(res).toMatchObject({
      kind: "scored",
      tier: "slop",
      display: "Nvidia",
    });
  });

  it("the bundled day is validated with the contract schema (failure path)", async () => {
    // A day that fails DaySchema must never be served: the client parses the raw
    // fixture with DaySchema on first use, so a broken bundle throws instead.
    const { DaySchema } = await import("@hebbel/contracts");
    const day = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../../../../../content/fixtures/day-fixture.json",
        ),
        "utf8",
      ),
    ) as unknown;
    expect(() =>
      DaySchema.parse({ ...(day as object), prompts: [] }),
    ).toThrow();
    expect(() => DaySchema.parse(day)).not.toThrow();
  });
});

/**
 * The suggestion parity list (contract change 6): the stand-in's closest-answer helper must
 * equal the Worker's for every case here — a close typo that scores, a no-signal answer
 * with no close answer, a tie, a digit-guard case, a short answer, a bank no_signal entry
 * with a close answer, an exact match and an outage-shaped reply (nothing computed).
 */
type SuggestionTier = "slop" | "baseline" | "fine" | "emergent" | "frontier";
interface SuggestionCase {
  name: string;
  answer: string;
  accepted: readonly { display: string; tier: SuggestionTier }[];
}

describe("suggestion parity with the Worker's dev stub (contract change 6)", () => {
  const chips = JSON.parse(
    readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../../../../content/fixtures/day-fixture.json",
      ),
      "utf8",
    ),
  ) as { prompts: { answers: { display: string; tier: string }[] }[] };
  const accepted =
    chips.prompts[3]?.answers.map((a) => ({
      display: a.display,
      tier: a.tier as SuggestionTier,
    })) ?? [];
  expect(accepted.length).toBeGreaterThan(5);

  const CASES: readonly SuggestionCase[] = [
    { name: "a close typo that scores", answer: "nevdia", accepted },
    {
      name: "a no-signal answer with no close listed answer (the scripted asdfgh)",
      answer: "asdfgh",
      accepted,
    },
    {
      name: "a tie between two different answers",
      answer: "zetay",
      accepted: [
        { display: "Zeta", tier: "baseline" },
        { display: "Zetax", tier: "fine" },
      ],
    },
    {
      name: "a digit-guard case",
      answer: "gpt-4o",
      accepted: [{ display: "gpt-5", tier: "fine" }],
    },
    {
      name: "a short answer, which keeps the production rule",
      answer: "grxy",
      accepted,
    },
    {
      name: "a bank no_signal entry with a close listed answer",
      answer: "groqxy",
      accepted,
    },
    {
      name: "an exact match, which never suggests at distance 0",
      answer: "nvidia",
      accepted,
    },
    {
      name: "an outage-shaped reply, where nothing is computed",
      answer: "elixir",
      accepted: [],
    },
  ];

  it("covers at least eight named cases across the suggestion rules", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(8);
    const answers = CASES.map((c) => c.answer);
    for (const a of [
      "nevdia",
      "asdfgh",
      "zetay",
      "gpt-4o",
      "grxy",
      "groqxy",
      "nvidia",
      "elixir",
    ]) {
      expect(answers).toContain(a);
    }
  });

  it.each(CASES)("suggests like the Worker for $name", (c) => {
    const w = workerNormalise(c.answer);
    const d = normalise(c.answer);
    expect(d).toEqual(w);
    if (!w.ok || !d.ok) return;
    expect(closestAnswer(w.norm, c.accepted)).toBe(
      workerClosestAnswerSuggestion(w.norm, c.accepted),
    );
  });

  it("the tie, the digit guard and the exact match suggest nothing in both copies", () => {
    expect(closestAnswer("zetay", CASES[2]?.accepted ?? [])).toBeNull();
    expect(
      workerClosestAnswerSuggestion("zetay", CASES[2]?.accepted ?? []),
    ).toBeNull();
    expect(closestAnswer("gpt-4o", CASES[3]?.accepted ?? [])).toBeNull();
    expect(closestAnswer("nvidia", accepted)).toBeNull();
  });

  it("the demo's counted no_signal replies carry no suggestion for the fixture's no-close answers", async () => {
    // On the dev-stub path the loose match scores close answers, so the fixture's
    // no_signal replies (scripted asdfgh, no-letter input) have no close answer to name.
    const c = client();
    const call = (text: string, n: 1 | 2 | 3) =>
      c.answer({
        dayId: DAY,
        promptId: `${DAY}-1`,
        answer: text,
        attempt: n,
      });
    expect(await call("asdfgh", 1)).toEqual({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
    expect(await call("?!", 2)).toEqual({
      kind: "no_signal",
      attemptsLeft: 1,
      reason: "unrecognised",
    });
  });

  it("the demo's reply with no attempts left carries no suggestion", async () => {
    const c = client();
    const call = (n: 1 | 2 | 3) =>
      c.answer({
        dayId: DAY,
        promptId: `${DAY}-1`,
        answer: "asdfgh",
        attempt: n,
      });
    await call(1);
    await call(2);
    expect(await call(3)).toEqual({
      kind: "no_signal",
      attemptsLeft: 0,
      reason: "low_confidence",
    });
  });
});
