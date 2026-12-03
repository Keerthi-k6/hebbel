import {
  type JudgeChain,
  type JudgeRequest,
  parseWorkerConfig,
  policyFromConfig,
} from "@hebbel/contracts";
import {
  createFixtureProvider,
  createJudgeChain,
  type FixtureEntry,
  scoreAnswer,
} from "@hebbel/scoring";
import { ans, makeDeps, testPrompt } from "@hebbel/scoring/src/testing";
import { describe, expect, it } from "vitest";
import type { ApiConfig, ApiEnv } from "./env";
import { buildJudge, withNoSignalRetry } from "./judge";

const unsure: FixtureEntry = {
  valid: false,
  matchedDisplay: null,
  tier: null,
  confidence: 0.4,
  reason: "unclear",
};
const confidentHall: FixtureEntry = {
  valid: false,
  matchedDisplay: null,
  tier: "hall",
  confidence: 0.95,
  reason: "gibberish",
};
const scoredFine: FixtureEntry = {
  valid: true,
  matchedDisplay: null,
  tier: "fine",
  confidence: 0.9,
  reason: "a real language",
};

const request: JudgeRequest = {
  promptText: "Name a programming language.",
  category: "software",
  accepted: [{ display: "Python", tier: "baseline" }],
  answer: "asdfgh",
  promptVersion: "judge-v2",
};

const BASE = {
  DB: {},
  SESSION_SALT_SEED: "test-seed-not-a-secret",
  JUDGE_CHAIN: "fixture",
} as const;

const cfg = (): ApiConfig => {
  const config = parseWorkerConfig(BASE);
  return { config, policy: policyFromConfig(config) };
};

const wrapped = (
  script: Record<string, FixtureEntry>,
  maxRuns = 3,
): { chain: JudgeChain; calls: () => number } => {
  const provider = createFixtureProvider({ script });
  return {
    chain: withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      maxRuns,
    ),
    calls: () => provider.calls.length,
  };
};

describe("withNoSignalRetry", () => {
  it("B-24: an unsure verdict is retried up to the attempt budget", async () => {
    const { chain, calls } = wrapped({ asdfgh: unsure });
    const reply = await chain.judge(request);
    expect(calls()).toBe(3); // NO_SIGNAL_ATTEMPTS
    expect(reply.final?.output).toEqual(unsure);
  });

  it("a confident positive-evidence hallucination is never retried (P2-34)", async () => {
    const { chain, calls } = wrapped({ asdfgh: confidentHall });
    const reply = await chain.judge(request);
    expect(calls()).toBe(1);
    expect(reply.final?.output).toEqual(confidentHall);
  });

  it("a scored verdict is never retried", async () => {
    const { chain, calls } = wrapped({ asdfgh: scoredFine });
    const reply = await chain.judge(request);
    expect(calls()).toBe(1);
    expect(reply.final?.output).toEqual(scoredFine);
  });

  it("a retry can turn an unsure verdict into a sure one", async () => {
    let n = 0;
    const flaky: JudgeChain = {
      judge: async () => {
        n += 1;
        return {
          final: {
            ok: true as const,
            output: n === 1 ? unsure : confidentHall,
            provider: "fixture",
            model: "fixture-v1",
            latencyMs: 0,
          },
          attempts: [],
        };
      },
    };
    const chain = withNoSignalRetry(flaky, cfg().policy, 3);
    const reply = await chain.judge(request);
    expect(n).toBe(2);
    expect(reply.final?.output).toEqual(confidentHall);
  });

  it("maxRuns 1 never retries", async () => {
    const { chain, calls } = wrapped({ asdfgh: unsure }, 1);
    await chain.judge(request);
    expect(calls()).toBe(1);
  });

  it("a chain outage is not a verdict and is not retried (D-043)", async () => {
    const { chain, calls } = wrapped({});
    const reply = await chain.judge(request);
    expect(calls()).toBe(1);
    expect(reply.final).toBeNull();
  });
});

describe("buildJudge", () => {
  it("wraps the chain in the no-signal retry", async () => {
    const env = {
      SESSION_SALT_SEED: "test-seed-not-a-secret",
      JUDGE_CHAIN: "fixture",
    } as unknown as ApiEnv;
    const { chain } = buildJudge(env, cfg());
    const reply = await chain.judge(request);
    // The fixture script's asdfgh is unsure; the wrapped chain resolves it either way.
    expect(reply.final?.output).toEqual(unsure);
  });
});

describe("full chain: gibberish in, retries observed, no_signal out", () => {
  // P2-37: "asdfgh" itself never reaches the judge any more (the mash guard catches it),
  // so the retry path is probed with a near-mash string the guard leaves alone.
  it("an unsure verdict is retried to the budget and comes out no_signal, never hall", async () => {
    const provider = createFixtureProvider({ script: { asdfgu: unsure } });
    const chain = withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      cfg().config.NO_SIGNAL_ATTEMPTS,
    );
    const deps = makeDeps({ judge: chain });
    const prompt = testPrompt([ans("py", "Python", "baseline")]);
    const outcome = await scoreAnswer({ prompt, rawAnswer: "asdfgu" }, deps);
    expect(outcome).toEqual({
      status: "no_signal",
      normalised: "asdfgu",
      reason: "low_confidence",
    });
    expect(provider.calls).toHaveLength(3);
  });

  it("P2-37: asdfgh is guarded before the judge — no_signal, zero judge calls", async () => {
    const provider = createFixtureProvider({ script: { asdfgh: unsure } });
    const chain = withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      cfg().config.NO_SIGNAL_ATTEMPTS,
    );
    const deps = makeDeps({ judge: chain });
    const prompt = testPrompt([ans("py", "Python", "baseline")]);
    const outcome = await scoreAnswer({ prompt, rawAnswer: "asdfgh" }, deps);
    expect(outcome).toEqual({
      status: "no_signal",
      normalised: "asdfgh",
      reason: "low_confidence",
    });
    expect(provider.calls).toHaveLength(0);
  });

  it("a confident hallucination still scores hall on the first judge call", async () => {
    const provider = createFixtureProvider({
      script: { asdfgu: confidentHall },
    });
    const chain = withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      cfg().config.NO_SIGNAL_ATTEMPTS,
    );
    const deps = makeDeps({ judge: chain });
    const prompt = testPrompt([ans("py", "Python", "baseline")]);
    const outcome = await scoreAnswer({ prompt, rawAnswer: "asdfgu" }, deps);
    expect(outcome).toMatchObject({
      status: "scored",
      tier: "hall",
      provenance: { scoredBy: "judge" },
    });
    expect(provider.calls).toHaveLength(1);
  });
});

describe("P2-36: the gibberish reconciliation is prompt-side", () => {
  // The live judge's OLD behaviour under the pre-P2-36 prompt: it read the old
  // "invented or gibberish" evidence line and returned a SURE hallucination for
  // keyboard mash, so the P2-35 retry never ran and the player saw a zero.
  // P2-37 guards "asdfgh" itself before the judge, so the probe here is the
  // near-mash "asdfgu", which the guard leaves to the chain.
  const oldLiveBehaviour: FixtureEntry = {
    valid: false,
    matchedDisplay: null,
    tier: "hall",
    confidence: 0.95,
    reason: "keyboard mash, invented",
  };

  it("the policy is not weakened: a confident hall for gibberish is still sure first try", async () => {
    const provider = createFixtureProvider({
      script: { asdfgu: oldLiveBehaviour },
    });
    const chain = withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      cfg().config.NO_SIGNAL_ATTEMPTS,
    );
    const deps = makeDeps({ judge: chain });
    const prompt = testPrompt([ans("py", "Python", "baseline")]);
    const outcome = await scoreAnswer({ prompt, rawAnswer: "asdfgu" }, deps);
    expect(outcome).toMatchObject({ status: "scored", tier: "hall" });
    expect(provider.calls).toHaveLength(1);
  });

  it("the new prompt's path: an unsure invalid verdict for gibberish is retried to no_signal", async () => {
    // What the reconciled prompt asks for: gibberish comes back invalid at low
    // confidence, the policy maps it to no_signal and the retry applies.
    const provider = createFixtureProvider({ script: { asdfgu: unsure } });
    const chain = withNoSignalRetry(
      createJudgeChain({ providers: [provider] }),
      cfg().policy,
      cfg().config.NO_SIGNAL_ATTEMPTS,
    );
    const deps = makeDeps({ judge: chain });
    const prompt = testPrompt([ans("py", "Python", "baseline")]);
    const outcome = await scoreAnswer({ prompt, rawAnswer: "asdfgu" }, deps);
    expect(outcome).toEqual({
      status: "no_signal",
      normalised: "asdfgu",
      reason: "low_confidence",
    });
    expect(provider.calls).toHaveLength(cfg().config.NO_SIGNAL_ATTEMPTS);
  });
});
