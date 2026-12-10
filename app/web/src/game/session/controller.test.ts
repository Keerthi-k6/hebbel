import {
  type AnswerResponse,
  PLAYER_STATE_KEY,
  type TierId,
} from "@hebbel/contracts";
import { day, uuid } from "@hebbel/contracts/src/fixtures";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it, vi } from "vitest";
import { type ApiClient, ApiError } from "../api";
import { createSessionController } from "./controller";
import {
  EMPTY_DAY_MESSAGE,
  JUDGE_RESTING_MESSAGE,
  NO_SIGNAL_MESSAGE,
  type SessionSnapshot,
  type Settings,
} from "./types";

const T0 = Date.parse("2026-12-01T12:00:00Z");
const RARITY = { estimated: false, sharePct: 4, top: [] };

function publicDay(timerSeconds = 25) {
  return {
    dayId: "2026-12-01",
    number: 12,
    prompts: day().prompts.map((p) => ({
      id: p.id,
      position: p.position,
      text: p.text,
      category: p.category,
    })),
    timerSeconds,
    contentVersion: "v1",
  };
}

const POINTS: Record<TierId, number> = {
  hall: 0,
  slop: 5,
  baseline: 20,
  fine: 45,
  emergent: 70,
  frontier: 100,
};

function scoredResp(tier: TierId): AnswerResponse {
  return {
    kind: "scored",
    tier,
    points: POINTS[tier],
    weight: 0.3,
    lossFactor: 1,
    display: "Shown name",
    rarity: RARITY,
    scoredBy: "bank",
    contentVersion: "v1",
  };
}

function noSignal(
  attemptsLeft: number,
  reason:
    | "unrecognised"
    | "low_confidence"
    | "judge_unavailable"
    | "budget_exhausted" = "unrecognised",
  suggestion?: string,
): AnswerResponse {
  return {
    kind: "no_signal",
    attemptsLeft,
    reason,
    ...(suggestion === undefined ? {} : { suggestion }),
  };
}

function setup(
  opts: {
    timerSeconds?: number;
    storage?: ReturnType<typeof createMemoryStorage>;
  } = {},
) {
  let now = T0;
  const storage = opts.storage ?? createMemoryStorage();
  const api = {
    getToday: vi.fn(async () => publicDay(opts.timerSeconds)),
    getDay: vi.fn(async () => publicDay(opts.timerSeconds)),
    answer: vi.fn<ApiClient["answer"]>(async () => scoredResp("baseline")),
    timeout: vi.fn<ApiClient["timeout"]>(async () => ({
      kind: "signal_lost" as const,
      rarity: RARITY,
    })),
    report: vi.fn(),
    health: vi.fn(),
  };
  const c = createSessionController({
    api: () => api as unknown as ApiClient,
    storage,
    clock: () => now,
    newSessionId: () => uuid,
    ticker: () => () => {},
  });
  return {
    c,
    api,
    storage,
    advance(ms: number) {
      now += ms;
    },
    snap: () => c.getSnapshot(),
  };
}

type Ctx = ReturnType<typeof setup>;

function phase<P extends SessionSnapshot["phase"]>(
  s: SessionSnapshot,
  p: P,
): Extract<SessionSnapshot, { phase: P }> {
  expect(s.phase).toBe(p);
  return s as Extract<SessionSnapshot, { phase: P }>;
}

async function toPrompt(t: Ctx) {
  await t.c.start();
  t.c.continue();
  return phase(t.snap(), "prompt");
}

async function playPrompt(t: Ctx, tier: TierId) {
  t.api.answer.mockResolvedValueOnce(scoredResp(tier));
  await t.c.submit("my guess");
  t.c.animationDone();
  t.c.continue();
}

describe("start", () => {
  it("goes loading, then intro with the overview and the load notice", async () => {
    const t = setup();
    expect(t.snap().phase).toBe("loading");
    const seen: string[] = [];
    t.c.subscribe(() => seen.push(t.snap().phase));
    await t.c.start();
    expect(seen).toEqual(["loading", "intro"]);
    const intro = phase(t.snap(), "intro");
    expect(intro.notice).toBe("new-player");
    expect(intro.resumed).toBe(false);
    expect(intro.position).toBe(1);
    expect(intro.dayNumber).toBe(12);
    expect(intro.network.topology.layers.length).toBeGreaterThan(1);
    expect(t.api.getToday).toHaveBeenCalledOnce();
  });

  it("uses timerSeconds from the response and counts down with the clock", async () => {
    const t = setup({ timerSeconds: 40 });
    const p = await toPrompt(t);
    expect(p.durationMs).toBe(40_000);
    expect(p.remainingMs).toBe(40_000);
    t.advance(10_000);
    t.c.tick();
    expect(phase(t.snap(), "prompt").remainingMs).toBe(30_000);
  });

  it("shows the error phase when the day cannot be fetched, and start retries", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("network"));
    await t.c.start();
    const e = phase(t.snap(), "error");
    expect(e.canRetry).toBe(true);
    expect(e.message.length).toBeGreaterThan(0);
    await t.c.start();
    expect(t.snap().phase).toBe("intro");
  });

  it("a 404 from the day endpoint shows the calm empty state, not an error (P2-48)", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("not_found"));
    await t.c.start();
    const e = phase(t.snap(), "empty");
    expect(e.message).toBe(EMPTY_DAY_MESSAGE);
    expect(e.message).toContain("00:00 UTC");
    // The empty state offers no retry: starting again cannot conjure a day.
    expect(t.snap()).not.toHaveProperty("canRetry");
    // A later start (tomorrow, or once the day is published) still recovers.
    await t.c.start();
    expect(t.snap().phase).toBe("intro");
  });

  it("a network failure on the day load keeps the error phase with its retry (P2-48)", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("network"));
    await t.c.start();
    expect(t.snap().phase).toBe("error");
    expect(phase(t.snap(), "error").canRetry).toBe(true);
    expect(t.snap().phase).not.toBe("empty");
  });

  it("reports a reset when stored data is corrupt", async () => {
    const storage = createMemoryStorage();
    storage.setItem(PLAYER_STATE_KEY, "not json");
    const t = setup({ storage });
    await t.c.start();
    expect(phase(t.snap(), "intro").notice).toBe("corrupt-reset");
  });

  it("ignores commands in the wrong phase", async () => {
    const t = setup();
    await t.c.submit("x");
    t.c.continue();
    t.c.skipAnimation();
    expect(t.snap().phase).toBe("loading");
    await t.c.start();
    await t.c.submit("x");
    expect(t.snap().phase).toBe("intro");
    expect(t.api.answer).not.toHaveBeenCalled();
  });
});

describe("submit checks", () => {
  it("rejects empty and too-long text without a call or an attempt", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit("   ");
    expect(phase(t.snap(), "prompt").inputError).toBe("empty");
    await t.c.submit("x".repeat(61));
    const p = phase(t.snap(), "prompt");
    expect(p.inputError).toBe("too_long");
    expect(p.attemptsLeft).toBe(3);
    expect(t.api.answer).not.toHaveBeenCalled();
  });

  it("trims before sending and accepts exactly 60 characters", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit(`  ${"y".repeat(60)}  `);
    const sent = t.api.answer.mock.calls[0]?.[0];
    expect(sent?.answer).toBe("y".repeat(60));
    expect(sent?.attempt).toBe(1);
    expect(sent?.promptId).toBe(day().prompts[0]?.id);
  });
});

describe("scored answers", () => {
  it("stores the typed text when the judge names no display form (B-13)", async () => {
    const t = setup();
    await toPrompt(t);
    // The fixture judge and every dead end reply with display: null.
    t.api.answer.mockResolvedValueOnce({
      kind: "scored",
      tier: "hall",
      points: 0,
      weight: 0.3,
      lossFactor: 1,
      display: null,
      rarity: RARITY,
      scoredBy: "bank",
      contentVersion: "v1",
    });
    await t.c.submit("my weird guess");
    t.c.animationDone();
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}") as {
      today?: { results: { display: string | null }[] };
    };
    // The failure path: the old code stored null, so the recap's answers list
    // showed an empty line from this round on.
    expect(stored.today?.results[0]).toEqual({
      display: "my weird guess",
      points: 0,
      tier: "hall",
    });
    // A named display is kept exactly as the judge sent it.
    t.c.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.c.submit("qdrant");
    t.c.animationDone();
    const again = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}") as {
      today?: { results: { display: string | null }[] };
    };
    expect(again.today?.results[1]?.display).toBe("Shown name");
  });

  it("passes judging, then holds before, plan and after as separate fields", async () => {
    const t = setup();
    await toPrompt(t);
    const phases: string[] = [];
    t.c.subscribe(() => phases.push(t.snap().phase));
    t.api.answer.mockResolvedValueOnce(scoredResp("frontier"));
    await t.c.submit("guess");
    expect(phases).toEqual(["judging", "scored"]);
    const s = phase(t.snap(), "scored");
    expect(s.step).toBe("animating");
    expect(s.after).toBeNull();
    expect(s.plan.tier).toBe("frontier");
    expect(s.plan.position).toBe(1);
    expect(s.card.points).toBe(100);
    expect(s.card.locked).toBe(false);
    expect(s.strip[0]).toBe("frontier");
    t.c.animationDone();
    const c = phase(t.snap(), "scored");
    expect(c.step).toBe("card");
    expect(c.after).not.toBeNull();
    expect(c.after?.loss).toBeCloseTo(c.plan.lossAfter);
    expect(c.before.loss).toBeCloseTo(c.plan.lossBefore);
  });

  it("saves after every answer", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit("guess");
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(stored.today.currentPosition).toBe(2);
    expect(stored.today.results[0].tier).toBe("baseline");
  });

  it("records a locked answer with the earlier result", async () => {
    const t = setup();
    await toPrompt(t);
    const previous = scoredResp("emergent");
    if (previous.kind !== "scored") throw new Error("fixture");
    t.api.answer.mockResolvedValueOnce({ kind: "locked", previous });
    await t.c.submit("guess");
    const s = phase(t.snap(), "scored");
    expect(s.card.locked).toBe(true);
    expect(s.plan.tier).toBe("emergent");
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(stored.today.results[0].tier).toBe("emergent");
  });

  it("treats a dead end as a scored hall result", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(scoredResp("hall"));
    await t.c.submit("guess");
    const s = phase(t.snap(), "scored");
    expect(s.plan.tier).toBe("hall");
    expect(s.plan.reachesOutput).toBe(false);
    expect(s.plan.deadNeuron).not.toBeNull();
    expect(s.card.points).toBe(0);
    expect(s.strip[0]).toBe("hall");
  });

  it("skipAnimation jumps to the card and marks it skipped", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit("guess");
    t.c.skipAnimation();
    const s = phase(t.snap(), "scored");
    expect(s.step).toBe("card");
    expect(s.skipped).toBe(true);
    t.c.animationDone();
    expect(phase(t.snap(), "scored").skipped).toBe(true);
  });

  it("will not continue while the animation runs", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit("guess");
    t.c.continue();
    expect(phase(t.snap(), "scored").step).toBe("animating");
  });

  it("moves to the next prompt with a full timer", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(9_000);
    await playPrompt(t, "fine");
    t.advance(500);
    const p = phase(t.snap(), "prompt");
    expect(p.position).toBe(2);
    expect(p.attemptsLeft).toBe(3);
    expect(p.remainingMs).toBe(25_000);
    expect(p.prompt.id).toBe(day().prompts[1]?.id);
  });
});

describe("no signal", () => {
  it("shows the exact message, counts attempts and never makes a plan", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2));
    await t.c.submit("a");
    const n = phase(t.snap(), "no_signal");
    expect(n.message).toBe("no signal. try again");
    expect(n.message).toBe(NO_SIGNAL_MESSAGE);
    expect(n.attemptsLeft).toBe(2);
    expect(n.canType).toBe(true);
    expect("plan" in n).toBe(false);
    expect(n.strip[0]).toBeNull();
    t.api.answer.mockResolvedValueOnce(noSignal(1));
    await t.c.submit("b");
    t.api.answer.mockResolvedValueOnce(noSignal(0, "low_confidence"));
    await t.c.submit("c");
    expect(t.api.answer.mock.calls.map((x) => x[0].attempt)).toEqual([1, 2, 3]);
    const last = phase(t.snap(), "no_signal");
    expect(last.attemptsLeft).toBe(0);
    expect(last.canType).toBe(false);
  });

  it("after the last attempt only the timer ends the prompt", async () => {
    const t = setup();
    await toPrompt(t);
    for (const left of [2, 1, 0]) {
      t.api.answer.mockResolvedValueOnce(noSignal(left));
      await t.c.submit("z");
    }
    await t.c.submit("another");
    expect(t.api.answer).toHaveBeenCalledTimes(3);
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    expect(t.api.timeout).toHaveBeenCalledOnce();
  });

  it("keeps the timer running while in no signal", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(5_000);
    t.api.answer.mockResolvedValueOnce(noSignal(2));
    await t.c.submit("a");
    t.advance(5_000);
    t.c.tick();
    expect(phase(t.snap(), "no_signal").remainingMs).toBe(15_000);
  });

  it("carries the reply's suggestion onto the snapshot and drops it on the next send", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2, "unrecognised", "Nvidia"));
    await t.c.submit("a");
    expect(phase(t.snap(), "no_signal").suggestion).toBe("Nvidia");
    // A reply without the field (the pre-task behaviour) leaves no suggestion behind.
    t.api.answer.mockResolvedValueOnce(noSignal(1));
    await t.c.submit("b");
    expect(phase(t.snap(), "no_signal").suggestion).toBeUndefined();
  });

  it("dismissSuggestion drops the suggestion and keeps the phase", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2, "unrecognised", "Nvidia"));
    await t.c.submit("a");
    t.c.dismissSuggestion();
    const n = phase(t.snap(), "no_signal");
    expect(n.suggestion).toBeUndefined();
    expect(n.message).toBe(NO_SIGNAL_MESSAGE);
    expect(n.canType).toBe(true);
    // Dismissing again with nothing live changes nothing (failure path).
    expect(() => t.c.dismissSuggestion()).not.toThrow();
  });

  it("any phase change drops the suggestion, so a stale one never renders", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2, "unrecognised", "Nvidia"));
    await t.c.submit("a");
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.c.submit("Nvidia");
    t.c.animationDone();
    expect(t.snap().phase).toBe("scored");
    t.c.continue();
    // The next prompt's counted reply starts without the previous prompt's suggestion.
    t.api.answer.mockResolvedValueOnce(noSignal(1));
    await t.c.submit("x");
    expect(phase(t.snap(), "no_signal").suggestion).toBeUndefined();
  });

  it("an outage reply never puts a suggestion on a snapshot", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(
      noSignal(3, "judge_unavailable", "Nvidia"),
    );
    await t.c.submit("guess");
    const s = t.snap();
    // The judge resting is a hold on the prompt phase, not a no_signal snapshot.
    expect(s.phase).toBe("prompt");
    expect("suggestion" in s).toBe(false);
  });
});

describe("judge down", () => {
  it.each(["judge_unavailable", "budget_exhausted"] as const)(
    "%s keeps the timer running and offers both actions",
    async (reason) => {
      const t = setup();
      await toPrompt(t);
      t.advance(4_000);
      t.api.answer.mockResolvedValueOnce(noSignal(2, reason));
      await t.c.submit("guess");
      const p = phase(t.snap(), "prompt");
      expect(p.hold).toEqual({
        kind: "judge_resting",
        message: JUDGE_RESTING_MESSAGE,
      });
      expect(p.hold?.message).toBe("The judge is resting.");
      // The field stays editable and the timer resumes the moment the reply arrives.
      expect(p.canType).toBe(true);
      expect(p.attemptsLeft).toBe(3);
      expect(p.pendingText).toBe("guess");
      t.advance(3_000);
      t.c.tick();
      const later = phase(t.snap(), "prompt");
      expect(later.remainingMs).toBe(18_000);
      // Typing a different answer and sending it starts a fresh send at the same attempt.
      t.api.answer.mockResolvedValueOnce(scoredResp("baseline"));
      await t.c.submit("something else");
      expect(t.api.answer).toHaveBeenCalledTimes(2);
      expect(t.api.answer.mock.calls[1]?.[0].attempt).toBe(1);
      expect(t.api.answer.mock.calls[1]?.[0].answer).toBe("something else");
      expect(t.snap().phase).toBe("scored");
    },
  );

  it("retry resends the held text at the same attempt number", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2, "judge_unavailable"));
    await t.c.submit("guess");
    t.api.answer.mockResolvedValueOnce(scoredResp("baseline"));
    await t.c.retry();
    expect(t.api.answer).toHaveBeenCalledTimes(2);
    expect(t.api.answer.mock.calls[1]?.[0].attempt).toBe(1);
    expect(t.api.answer.mock.calls[1]?.[0].answer).toBe("guess");
    expect(t.snap().phase).toBe("scored");
  });

  it("shows the message again when the judge is still down, with the field editable", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValue(noSignal(2, "judge_unavailable"));
    await t.c.submit("guess");
    await t.c.retry();
    const p = phase(t.snap(), "prompt");
    expect(p.hold?.kind).toBe("judge_resting");
    expect(p.canType).toBe(true);
    expect(p.attemptsLeft).toBe(3);
    // The timer is still running after the second outage reply.
    t.advance(1_000);
    t.c.tick();
    expect(phase(t.snap(), "prompt").remainingMs).toBe(24_000);
  });

  it("ten outages in a row never leave the round without an action or eat attempts", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValue(noSignal(0, "judge_unavailable"));
    for (let i = 0; i < 10; i++) {
      await t.c.submit(i % 2 === 0 ? "same text" : `other ${i}`);
      const s = t.snap();
      expect(s.phase === "prompt" || s.phase === "no_signal").toBe(true);
      const view = s as Extract<SessionSnapshot, { hold: unknown }>;
      expect(view.hold?.kind).toBe("judge_resting");
      expect(view.canType).toBe(true);
      expect(view.attemptsLeft).toBe(3);
      const before = view.remainingMs;
      t.advance(1_000);
      t.c.tick();
      // The timer is running after every reply: the seconds keep counting down.
      expect(phase(t.snap(), "prompt").remainingMs).toBe(before - 1_000);
    }
    expect(t.api.answer.mock.calls.map((x) => x[0].attempt)).toEqual(
      Array(10).fill(1),
    );
  });

  it("voids the prompt when the timer runs out during an outage", async () => {
    const t = setup();
    await toPrompt(t);
    const before = t.storage.getItem(PLAYER_STATE_KEY);
    t.api.answer.mockResolvedValue(noSignal(2, "judge_unavailable"));
    await t.c.submit("guess");
    t.advance(25_000);
    t.c.tick();
    const v = phase(t.snap(), "voided");
    expect(v.position).toBe(1);
    expect(v.strip[0]).toBeNull();
    // Nothing stored, nothing sent to the timeout endpoint.
    expect(t.storage.getItem(PLAYER_STATE_KEY)).toBe(before);
    expect(t.api.timeout).not.toHaveBeenCalled();
    // A replay is the same prompt with a fresh timer and full attempts.
    t.c.replay();
    const p = phase(t.snap(), "prompt");
    expect(p.position).toBe(1);
    expect(p.prompt.id).toBe(day().prompts[0]?.id);
    expect(p.remainingMs).toBe(25_000);
    expect(p.attemptsLeft).toBe(3);
    expect(p.hold).toBeNull();
    // And the judge is back: the answer scores as usual.
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.c.submit("guess");
    expect(t.snap().phase).toBe("scored");
  });

  it("a reload on the voided panel resumes the same prompt with a fresh timer", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValue(noSignal(2, "judge_unavailable"));
    await t.c.submit("guess");
    t.advance(25_000);
    t.c.tick();
    phase(t.snap(), "voided");
    const second = setup({ storage: t.storage });
    await second.c.start();
    const intro = phase(second.snap(), "intro");
    expect(intro.position).toBe(1);
    second.c.continue();
    const p = phase(second.snap(), "prompt");
    expect(p.position).toBe(1);
    expect(p.remainingMs).toBe(25_000);
    expect(p.attemptsLeft).toBe(3);
  });

  it("an outage then a counted no signal makes the expiry a timeout, not a void", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2, "judge_unavailable"));
    await t.c.submit("a");
    t.api.answer.mockResolvedValueOnce(noSignal(1));
    await t.c.submit("b");
    expect(phase(t.snap(), "no_signal").attemptsLeft).toBe(1);
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    expect(t.api.timeout).toHaveBeenCalledOnce();
  });

  it("a timer that runs out with nothing sent is a normal timeout", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    expect(t.api.timeout).toHaveBeenCalledOnce();
  });

  it("a submit that lands on an expired timer voids too", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValue(noSignal(2, "judge_unavailable"));
    await t.c.submit("guess");
    t.advance(25_000);
    await t.c.submit("late");
    expect(t.snap().phase).toBe("voided");
    expect(t.api.timeout).not.toHaveBeenCalled();
  });

  it("drops a late reply from a send abandoned by a restart", async () => {
    const t = setup();
    await toPrompt(t);
    let release: (r: AnswerResponse) => void = () => {};
    t.api.answer.mockReturnValueOnce(
      new Promise<AnswerResponse>((r) => {
        release = r;
      }),
    );
    const pending = t.c.submit("guess");
    await t.c.start();
    release(scoredResp("fine"));
    await pending;
    expect(t.storage.getItem(PLAYER_STATE_KEY)).not.toContain('"tier":"fine"');
    expect(t.snap().phase).toBe("intro");
  });
});

describe("timeout", () => {
  it("calls the endpoint, records the timeout and shows no plan", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() =>
      expect(phase(t.snap(), "timeout").reveal).not.toBeNull(),
    );
    const s = phase(t.snap(), "timeout");
    expect("plan" in s).toBe(false);
    expect(s.revealFailed).toBe(false);
    expect(s.strip[0]).toBe("timeout");
    expect(t.api.timeout).toHaveBeenCalledWith({
      dayId: "2026-12-01",
      promptId: day().prompts[0]?.id,
    });
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(stored.today.results[0]).toEqual({ timedOut: true });
    t.c.continue();
    expect(phase(t.snap(), "prompt").position).toBe(2);
  });

  it("records locally and shows the failure quietly when the call fails", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.timeout.mockRejectedValueOnce(new ApiError("network"));
    t.advance(26_000);
    t.c.tick();
    await vi.waitFor(() =>
      expect(phase(t.snap(), "timeout").revealFailed).toBe(true),
    );
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(stored.today.currentPosition).toBe(2);
    expect(phase(t.snap(), "timeout").reveal).toBeNull();
  });

  it("times out on submit when the timer ran out before a tick", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(30_000);
    await t.c.submit("late");
    expect(t.api.answer).not.toHaveBeenCalled();
    expect(t.snap().phase).toBe("timeout");
  });
});

describe("edge cases", () => {
  it("a timeout on prompt 7 goes to the epoch end", async () => {
    const t = setup();
    await toPrompt(t);
    for (let i = 0; i < 6; i++) await playPrompt(t, "fine");
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    t.c.continue();
    const e = phase(t.snap(), "result");
    expect(e.share.timedOut[6]).toBe(true);
    expect(e.share.tiers[6]).toBe("hall");
  });

  it("judge down from the no signal phase keeps the earlier attempts", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2));
    await t.c.submit("a");
    t.api.answer.mockResolvedValueOnce(noSignal(1, "judge_unavailable"));
    await t.c.submit("b");
    const n = phase(t.snap(), "no_signal");
    expect(n.hold?.kind).toBe("judge_resting");
    expect(n.attemptsLeft).toBe(2);
    expect(n.canType).toBe(true);
    t.api.answer.mockResolvedValueOnce(scoredResp("slop"));
    await t.c.retry();
    expect(t.api.answer.mock.calls[2]?.[0].attempt).toBe(2);
    expect(t.snap().phase).toBe("scored");
  });
});

describe("failures", () => {
  it("rate_limited shows the wait, keeps the field editable and refuses to send", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockRejectedValueOnce(
      new ApiError("rate_limited", { retryAfterSec: 7 }),
    );
    await t.c.submit("guess");
    const p = phase(t.snap(), "prompt");
    expect(p.hold).toMatchObject({ kind: "rate_limited", retryInMs: 7000 });
    // The field stays editable while the wait runs (P1-54); only sending is refused.
    expect(p.canType).toBe(true);
    expect(p.attemptsLeft).toBe(3);
    await t.c.submit("again");
    expect(t.api.answer).toHaveBeenCalledTimes(1);
    t.advance(3_000);
    t.c.tick();
    expect(phase(t.snap(), "prompt").hold).toMatchObject({ retryInMs: 4000 });
    t.advance(4_000);
    t.c.tick();
    const after = phase(t.snap(), "prompt");
    expect(after.hold).toBeNull();
    expect(after.canType).toBe(true);
    // The wait did not eat the timer.
    expect(after.remainingMs).toBe(25_000);
  });

  it("a network error keeps the text, offers Retry and uses no attempt", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockRejectedValueOnce(new ApiError("network"));
    await t.c.submit("my text");
    const p = phase(t.snap(), "prompt");
    expect(p.hold?.kind).toBe("network");
    expect(p.pendingText).toBe("my text");
    expect(p.attemptsLeft).toBe(3);
    expect(p.canType).toBe(true);
    await t.c.retry();
    expect(t.api.answer.mock.calls[1]?.[0].attempt).toBe(1);
    expect(t.api.answer.mock.calls[1]?.[0].answer).toBe("my text");
    expect(t.snap().phase).toBe("scored");
  });

  it("a network error after a no signal keeps the earlier attempt count", async () => {
    const t = setup();
    await toPrompt(t);
    t.api.answer.mockResolvedValueOnce(noSignal(2));
    await t.c.submit("a");
    t.api.answer.mockRejectedValueOnce(new ApiError("internal"));
    await t.c.submit("b");
    const n = phase(t.snap(), "no_signal");
    expect(n.attemptsLeft).toBe(2);
    expect(n.hold?.kind).toBe("network");
    expect(n.pendingText).toBe("b");
  });

  it("drops a late reply after dispose", async () => {
    const t = setup();
    await toPrompt(t);
    let release: (r: AnswerResponse) => void = () => {};
    t.api.answer.mockReturnValueOnce(
      new Promise<AnswerResponse>((r) => {
        release = r;
      }),
    );
    const pending = t.c.submit("guess");
    t.c.dispose();
    release(scoredResp("fine"));
    await pending;
    expect(t.storage.getItem(PLAYER_STATE_KEY)).not.toContain('"tier":"fine"');
  });
});

describe("reload and the epoch end", () => {
  it("resumes at the next unanswered prompt with a full timer", async () => {
    const first = setup();
    await toPrompt(first);
    for (const tier of ["fine", "slop", "emergent"] as TierId[]) {
      await playPrompt(first, tier);
    }
    first.advance(10_000);
    first.c.dispose();

    const second = setup({ storage: first.storage });
    await second.c.start();
    const intro = phase(second.snap(), "intro");
    expect(intro.resumed).toBe(true);
    expect(intro.position).toBe(4);
    expect(intro.strip.slice(0, 4)).toEqual(["fine", "slop", "emergent", null]);
    expect(intro.network.inputs.slice(0, 3)).toEqual([
      "fine",
      "slop",
      "emergent",
    ]);
    second.c.continue();
    const p = phase(second.snap(), "prompt");
    expect(p.position).toBe(4);
    expect(p.remainingMs).toBe(25_000);
    expect(p.attemptsLeft).toBe(3);
  });

  it("ends the epoch after the seventh prompt with a summary and share data", async () => {
    const t = setup();
    await toPrompt(t);
    const tiers: TierId[] = [
      "fine",
      "hall",
      "frontier",
      "slop",
      "baseline",
      "emergent",
      "fine",
    ];
    for (const tier of tiers) await playPrompt(t, tier);
    const e = phase(t.snap(), "result");
    const points = tiers.reduce((s, x) => s + POINTS[x], 0);
    expect(e.summary.points).toBe(points);
    expect(e.summary.epoch).toBe(1);
    expect(e.summary.lossEnd).toBeLessThan(e.summary.lossStart);
    expect(e.summary.stageBefore).toBe(0);
    expect(e.share.tiers).toEqual(tiers);
    expect(e.share.timedOut).toEqual(Array(7).fill(false));
    expect(e.share.number).toBe(12);
    expect(e.share.streak).toBe(1);
    t.c.continue();
    expect(t.snap().phase).toBe("result");
  });

  it("counts a timeout in the share data", async () => {
    const t = setup();
    await toPrompt(t);
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    t.c.continue();
    for (let i = 0; i < 6; i++) await playPrompt(t, "baseline");
    const e = phase(t.snap(), "result");
    expect(e.share.timedOut[0]).toBe(true);
    expect(e.share.tiers[0]).toBe("hall");
    expect(e.strip[0]).toBe("timeout");
  });

  it("reopening a finished day lands on the title screen, never the recap (B-11)", async () => {
    const first = setup();
    await toPrompt(first);
    for (let i = 0; i < 7; i++) await playPrompt(first, "fine");
    const done = phase(first.snap(), "result");
    const second = setup({ storage: first.storage });
    await second.c.start();
    // The failure path: the old restore re-entered the finished day and drew the recap.
    expect(second.snap().phase).toBe("intro");
    const intro = phase(second.snap(), "intro");
    expect(intro.finished?.points).toBe(done.summary.points);
    expect(intro.resumed).toBe(false);
    // The recap opens by choice, with the same data the live end produced.
    second.c.showRecap();
    const e = phase(second.snap(), "epoch_end");
    expect(e.summary.points).toBe(done.summary.points);
    expect(e.summary.lossStart).toBeCloseTo(done.summary.lossStart, 2);
    expect(e.summary.lossEnd).toBeCloseTo(done.summary.lossEnd, 2);
    expect(e.share.tiers).toEqual(done.share.tiers);
  });

  it("the finished day's result screen rebuilds the last round's card (B-12)", async () => {
    const first = setup();
    await toPrompt(first);
    for (let i = 0; i < 6; i++) await playPrompt(first, "fine");
    first.api.answer.mockResolvedValueOnce(scoredResp("frontier"));
    await first.c.submit("last guess");
    first.c.animationDone();
    first.c.continue();
    phase(first.snap(), "result");
    const second = setup({ storage: first.storage });
    await second.c.start();
    second.c.showResult();
    const r = phase(second.snap(), "result");
    expect(r.card).toEqual({
      kind: "scored",
      tier: "frontier",
      display: "Shown name",
      points: POINTS.frontier,
    });
    expect(r.position).toBe(7);
    // The recap opens from the result screen, and the back arrow returns to it.
    second.c.showRecap();
    expect(second.snap().phase).toBe("epoch_end");
    second.c.showResult();
    expect(second.snap().phase).toBe("result");
  });

  it("the last verdict leads to the result screen, then the recap, then back (UI v2 s4)", async () => {
    const t = setup();
    await toPrompt(t);
    for (let i = 0; i < 7; i++) await playPrompt(t, "fine");
    // Not the recap: the result screen comes first, with the run's score and tiers.
    const r = phase(t.snap(), "result");
    expect(r.share.points).toBe(POINTS.fine * 7);
    expect(r.share.tiers).toEqual(Array(7).fill("fine"));
    expect(r.summary.points).toBe(POINTS.fine * 7);
    t.c.showRecap();
    const e = phase(t.snap(), "epoch_end");
    expect(e.summary).toEqual(r.summary);
    expect(e.share).toEqual(r.share);
    t.c.showResult();
    phase(t.snap(), "result");
  });

  it("the recap does not open in the middle of a run (failure path)", async () => {
    const t = setup();
    await toPrompt(t);
    t.c.showRecap();
    t.c.showResult();
    expect(t.snap().phase).toBe("prompt");
  });

  it("a finished timeout round rebuilds a lost card (B-12)", async () => {
    const t = setup();
    await toPrompt(t);
    for (let i = 0; i < 6; i++) await playPrompt(t, "fine");
    // The seventh round times out: the run's last result is the lost card.
    t.advance(25_000);
    t.c.tick();
    await vi.waitFor(() => expect(t.snap().phase).toBe("timeout"));
    t.c.continue();
    phase(t.snap(), "result");
    const r = phase(t.snap(), "result");
    expect(r.card).toEqual({ kind: "lost" });
    expect(r.share.timedOut[6]).toBe(true);
  });

  it("toTitle returns home from the recap, and a finished day never begins a round (B-10)", async () => {
    const t = setup();
    await toPrompt(t);
    for (let i = 0; i < 7; i++) await playPrompt(t, "fine");
    const done = phase(t.snap(), "result");
    t.c.toTitle();
    const intro = phase(t.snap(), "intro");
    expect(intro.finished?.points).toBe(done.summary.points);
    // Begin training is a no-op on a finished day: no round, no prompt.
    t.c.continue();
    expect(t.snap().phase).toBe("intro");
    // The recap opens by choice from home and the way back works again.
    t.c.showRecap();
    expect(t.snap().phase).toBe("epoch_end");
    t.c.toTitle();
    expect(t.snap().phase).toBe("intro");
  });

  it("toTitle from a run under way offers Resume, without a network call", async () => {
    const t = setup();
    await toPrompt(t);
    await t.c.submit("guess");
    t.c.animationDone();
    t.c.continue();
    const calls = t.api.getToday.mock.calls.length;
    t.c.toTitle();
    const intro = phase(t.snap(), "intro");
    expect(intro.resumed).toBe(true);
    expect(intro.finished).toBeUndefined();
    expect(t.api.getToday.mock.calls.length).toBe(calls);
  });
});

describe("settings and subscriptions", () => {
  it("saves settings to player state", async () => {
    const t = setup();
    await t.c.start();
    t.c.setSettings({ fastMode: true, sound: true, waitForContinue: false });
    expect(phase(t.snap(), "intro").settings).toMatchObject({
      fastMode: true,
      sound: true,
      waitForContinue: false,
    });
    const stored = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(stored.settings.reduceEffects).toBe(false);
    expect(stored.settings.fastMode).toBe(true);
    const again = setup({ storage: t.storage });
    await again.c.start();
    expect(phase(again.snap(), "intro").settings.sound).toBe(true);
  });

  it("ignores a bad settings patch and keeps stored settings readable", async () => {
    const t = setup();
    await t.c.start();
    t.c.setSettings({ sound: true });
    const before = t.storage.getItem(PLAYER_STATE_KEY);
    t.c.setSettings({ fastMode: "yes" } as unknown as Partial<Settings>);
    t.c.setSettings({ renderer: "gl" } as unknown as Partial<Settings>);
    expect(t.storage.getItem(PLAYER_STATE_KEY)).toBe(before);
    // An undefined value is dropped, not written over the old one.
    t.c.setSettings({ fastMode: undefined });
    const again = setup({ storage: t.storage });
    await again.c.start();
    const intro = phase(again.snap(), "intro");
    expect(intro.notice).toBe("none");
    expect(intro.settings.sound).toBe(true);
    expect(intro.settings.fastMode).toBe(false);
  });

  it("tells the card to continue by itself when waitForContinue is off", async () => {
    const t = setup();
    await toPrompt(t);
    t.c.setSettings({ waitForContinue: false });
    await t.c.submit("guess");
    expect(phase(t.snap(), "scored").autoContinue).toBe(true);
  });

  it("keeps the same snapshot object until something changes, and unsubscribes", async () => {
    const t = setup();
    await t.c.start();
    const a = t.c.getSnapshot();
    expect(t.c.getSnapshot()).toBe(a);
    const listener = vi.fn();
    const off = t.c.subscribe(listener);
    t.c.continue();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(t.c.getSnapshot()).not.toBe(a);
    off();
    t.c.setSettings({ sound: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("runs its own ticker only while a prompt can be typed", async () => {
    let now = T0;
    const stop = vi.fn();
    const ticker = vi.fn(() => stop);
    const api = {
      getToday: async () => publicDay(),
      getDay: async () => publicDay(),
      answer: vi.fn(async () => scoredResp("fine")),
      timeout: vi.fn(),
    };
    const c = createSessionController({
      api: () => api as unknown as ApiClient,
      storage: createMemoryStorage(),
      clock: () => now,
      newSessionId: () => uuid,
      ticker,
    });
    await c.start();
    expect(ticker).not.toHaveBeenCalled();
    c.continue();
    expect(ticker).toHaveBeenCalledOnce();
    await c.submit("guess");
    expect(stop).toHaveBeenCalledOnce();
    now += 1;
  });
});
