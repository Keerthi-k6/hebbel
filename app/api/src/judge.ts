import {
  JUDGE_PROVIDER_NAMES,
  type JudgeChain,
  type JudgeProvider,
  type JudgeRequest,
  type PolicyConfig,
} from "@hebbel/contracts";
import {
  createFixtureProvider,
  createJudgeChain,
  isNoSignalVerdict,
} from "@hebbel/scoring";
import { createGroqProvider } from "@hebbel/scoring/src/providers/groq";
import {
  createWorkersAiProvider,
  type WorkersAiBinding,
} from "@hebbel/scoring/src/providers/workers-ai";
import { createDevStubProvider, devStubEnabled } from "./devstub";
import type { ApiConfig, ApiEnv } from "./env";

export interface JudgeSetup {
  chain: JudgeChain;
  /** For the health endpoint. */
  providers: { provider: string; healthy: boolean }[];
}

/** Scripted replies for the local fixture judge. Keyed by the normalised answer. */
export const FIXTURE_JUDGE_SCRIPT = {
  bananas: {
    valid: false,
    matchedDisplay: null,
    tier: "hall" as const,
    confidence: 0.95,
    reason: "not a thing",
  },
  elixir: {
    valid: true,
    matchedDisplay: null,
    tier: "fine" as const,
    confidence: 0.9,
    reason: "a real language",
  },
  asdfgh: {
    valid: false,
    matchedDisplay: null,
    tier: null,
    confidence: 0.4,
    reason: "unclear",
  },
};

/**
 * B-24: an unsure verdict (one the policy maps to no_signal) is asked again on the same chain,
 * up to `maxRuns` judge runs in total, before it can reach the player as no_signal. A sure
 * verdict is never retried and never overwritten: a scored tier, and a hallucination at or
 * above `hallConfidenceMin` (the judge-v2 positive-evidence rule, P2-34), stand first try.
 * A chain outage (`final` null) is not a verdict and is not retried (D-043: an outage is not
 * the player's attempt). Each run gets the chain's own timeout budget, so a retry can take up
 * to maxRuns times JUDGE_TOTAL_TIMEOUT_MS.
 */
export function withNoSignalRetry(
  chain: JudgeChain,
  policy: PolicyConfig,
  maxRuns: number,
): JudgeChain {
  type Reply = Awaited<ReturnType<JudgeChain["judge"]>>;
  const unsure = (final: Reply["final"], request: JudgeRequest): boolean =>
    final !== null &&
    isNoSignalVerdict(
      final.output,
      request.accepted.map((a) => a.display),
      policy,
    );
  return {
    judge: async (request) => {
      let reply = await chain.judge(request);
      for (let run = 1; run < Math.max(1, maxRuns); run++) {
        if (!unsure(reply.final, request)) return reply;
        reply = await chain.judge(request);
      }
      return reply;
    },
  };
}

/** Parses JUDGE_CHAIN ("fixture", or "groq:<model>,workersAi:<model>") into providers. */
export function buildJudge(env: ApiEnv, cfg: ApiConfig): JudgeSetup {
  const providers: JudgeProvider[] = [];
  for (const part of cfg.config.JUDGE_CHAIN.split(",")
    .map((p) => p.trim())
    .filter(Boolean)) {
    const [name, ...rest] = part.split(":");
    const model = rest.join(":");
    if (
      !JUDGE_PROVIDER_NAMES.includes(
        name as (typeof JUDGE_PROVIDER_NAMES)[number],
      )
    ) {
      throw new Error(`JUDGE_CHAIN names an unknown provider: ${name}`);
    }
    if (name === "fixture") {
      providers.push(
        devStubEnabled(env, cfg.config.JUDGE_CHAIN) && !cfg.config.GROQ_API_KEY
          ? createDevStubProvider({
              script: FIXTURE_JUDGE_SCRIPT,
              unlistedMaxTier: cfg.policy.unlistedMaxTier,
            })
          : createFixtureProvider({ script: FIXTURE_JUDGE_SCRIPT }),
      );
    } else if (name === "groq") {
      // An absent key means the groq provider is skipped (config contract).
      if (cfg.config.GROQ_API_KEY && model) {
        providers.push(
          createGroqProvider({ apiKey: cfg.config.GROQ_API_KEY, model }),
        );
      }
    } else if (name === "workersAi") {
      const p = createWorkersAiProvider({
        ai: (env.AI as WorkersAiBinding | undefined) ?? null,
        model,
      });
      if (p) providers.push(p);
    }
  }
  const inner: JudgeChain = createJudgeChain({
    providers,
    perProviderTimeoutMs: cfg.config.JUDGE_TIMEOUT_MS,
    totalTimeoutMs: cfg.config.JUDGE_TOTAL_TIMEOUT_MS,
  });
  return {
    // B-24: the no-signal retry wraps every chain (fixture, dev stub and live), so an unsure
    // verdict is asked again up to NO_SIGNAL_ATTEMPTS runs before it reaches the player.
    chain: withNoSignalRetry(inner, cfg.policy, cfg.config.NO_SIGNAL_ATTEMPTS),
    providers: providers.map((p) => ({ provider: p.name, healthy: true })),
  };
}
