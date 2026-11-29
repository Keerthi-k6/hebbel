import {
  JUDGE_PROVIDER_NAMES,
  type JudgeChain,
  type JudgeProvider,
} from "@hebbel/contracts";
import { createFixtureProvider, createJudgeChain } from "@hebbel/scoring";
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
        devStubEnabled(env, cfg.config.JUDGE_CHAIN) &&
          !cfg.config.GROQ_API_KEY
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
  return {
    chain: createJudgeChain({
      providers,
      perProviderTimeoutMs: cfg.config.JUDGE_TIMEOUT_MS,
      totalTimeoutMs: cfg.config.JUDGE_TOTAL_TIMEOUT_MS,
    }),
    providers: providers.map((p) => ({ provider: p.name, healthy: true })),
  };
}
