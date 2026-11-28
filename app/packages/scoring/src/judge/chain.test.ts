import type { JudgeProvider, JudgeRequest } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { judgeOut } from "../testing";
import { createJudgeChain } from "./chain";
import { createFixtureProvider } from "./fixture";

const req = (answer = "zig"): JudgeRequest => ({
  promptText: "Name a language.",
  category: "software",
  accepted: [{ display: "Python", tier: "baseline" }],
  answer,
  promptVersion: "judge-v1",
});
const ok = (name = "fixture", out = judgeOut()) =>
  createFixtureProvider({ script: {}, fallback: out, model: name });

afterEach(() => vi.useRealTimers());

describe("fixture provider", () => {
  it("returns scripted output keyed by answer", async () => {
    const p = createFixtureProvider({
      script: { zig: judgeOut({ tier: "emergent" }) },
    });
    const r = await p.judge(req("zig"), new AbortController().signal);
    expect(r).toMatchObject({ ok: true, output: { tier: "emergent" } });
  });
  it("fails for an unscripted answer", async () => {
    const p = createFixtureProvider({ script: {} });
    const r = await p.judge(req("nope"), new AbortController().signal);
    expect(r).toMatchObject({ ok: false, failure: { kind: "unavailable" } });
  });
  it("does not read prototype keys as scripted answers", async () => {
    const p = createFixtureProvider({ script: {} });
    const r = await p.judge(req("constructor"), new AbortController().signal);
    expect(r.ok).toBe(false);
  });
});

describe("judge chain", () => {
  it("uses the first provider that succeeds", async () => {
    const a = ok("a");
    const b = ok("b");
    const res = await createJudgeChain({ providers: [a, b] }).judge(req());
    expect(res.final?.model).toBe("a");
    expect(b.calls).toHaveLength(0);
  });

  it("falls back after a rate limit", async () => {
    const a = createFixtureProvider({
      script: {},
      fallback: { failure: { kind: "rate_limited", retryAfterSec: 3 } },
      model: "a",
    });
    const res = await createJudgeChain({ providers: [a, ok("b")] }).judge(
      req(),
    );
    expect(res.final?.model).toBe("b");
    expect(res.attempts.map((x) => x.ok)).toEqual([false, true]);
  });

  it("treats invalid output as a failure and falls back", async () => {
    const bad: JudgeProvider = {
      name: "groq",
      model: "bad",
      judge: async () => ({
        ok: true,
        // biome-ignore lint/suspicious/noExplicitAny: deliberately malformed provider output
        output: { valid: "yes", confidence: 7 } as any,
        provider: "groq",
        model: "bad",
        latencyMs: 1,
      }),
    };
    const res = await createJudgeChain({ providers: [bad, ok("b")] }).judge(
      req(),
    );
    expect(res.attempts[0]).toMatchObject({
      ok: false,
      failure: { kind: "invalid_output" },
    });
    expect(res.final?.model).toBe("b");
  });

  it("treats a thrown error as unavailable", async () => {
    const boom: JudgeProvider = {
      name: "groq",
      model: "boom",
      judge: async () => {
        throw new Error("network down");
      },
    };
    const res = await createJudgeChain({ providers: [boom, ok("b")] }).judge(
      req(),
    );
    expect(res.attempts[0]).toMatchObject({
      ok: false,
      failure: { kind: "unavailable" },
    });
    expect(res.final?.model).toBe("b");
  });

  it("returns final null when every provider fails", async () => {
    const f = createFixtureProvider({ script: {} });
    const res = await createJudgeChain({ providers: [f, f] }).judge(req());
    expect(res.final).toBeNull();
    expect(res.attempts).toHaveLength(2);
  });

  it("times out a slow provider per provider, aborts it, and moves on", async () => {
    vi.useFakeTimers();
    const slow = createFixtureProvider({
      script: {},
      fallback: judgeOut(),
      delayMs: 60_000,
      model: "slow",
    });
    // a provider that ignores the signal still gets cut off
    const deaf: JudgeProvider = {
      name: "groq",
      model: "deaf",
      judge: () => new Promise(() => {}),
    };
    const p = createJudgeChain({
      providers: [deaf, slow, ok("b")],
      perProviderTimeoutMs: 1000,
      totalTimeoutMs: 10_000,
    }).judge(req());
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    const res = await p;
    expect(res.attempts[0]).toMatchObject({
      ok: false,
      failure: { kind: "timeout" },
    });
    expect(res.attempts[1]).toMatchObject({
      ok: false,
      failure: { kind: "timeout" },
    });
    expect(res.final?.model).toBe("b");
  });

  it("stops at the total timeout", async () => {
    vi.useFakeTimers();
    const deaf = (m: string): JudgeProvider => ({
      name: "groq",
      model: m,
      judge: () => new Promise(() => {}),
    });
    const late = ok("late");
    const p = createJudgeChain({
      providers: [deaf("a"), deaf("b"), late],
      perProviderTimeoutMs: 2500,
      totalTimeoutMs: 4000,
    }).judge(req());
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(1500);
    const res = await p;
    expect(res.final).toBeNull();
    // second provider was cut at the 4 s total, the third never started
    expect(res.attempts).toHaveLength(2);
    expect(late.calls).toHaveLength(0);
  });

  it("de-duplicates identical concurrent requests", async () => {
    const a = createFixtureProvider({
      script: {},
      fallback: judgeOut(),
      delayMs: 5,
    });
    const chain = createJudgeChain({ providers: [a] });
    const [r1, r2, r3] = await Promise.all([
      chain.judge(req("zig")),
      chain.judge(req("zig")),
      chain.judge(req("odin")),
    ]);
    expect(a.calls.map((c) => c.answer).sort()).toEqual(["odin", "zig"]);
    expect(r1).toBe(r2);
    expect(r3.final).not.toBeNull();
    // after it settles, a new request runs again
    await chain.judge(req("zig"));
    expect(a.calls).toHaveLength(3);
  });
});
