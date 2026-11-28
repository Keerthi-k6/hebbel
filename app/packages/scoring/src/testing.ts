import type {
  AcceptedAnswer,
  CachedScore,
  JudgeOutput,
  Prompt,
  ScoringDeps,
  TierId,
} from "@hebbel/contracts";
import { createJudgeChain } from "./judge/chain";
import { createFixtureProvider, type FixtureEntry } from "./judge/fixture";
import { normalise } from "./normalise";
import { DEFAULT_POLICY_CONFIG } from "./policy/config";

export const ans = (
  id: string,
  display: string,
  tier: AcceptedAnswer["tier"],
  aliases: string[] = [],
): AcceptedAnswer => ({
  id,
  display,
  aliases,
  tier,
  estShare: 0.1,
  sources: [{ url: "https://example.com" }],
  origin: "curated",
});

export const testPrompt = (answers: AcceptedAnswer[]): Prompt => ({
  id: "p1",
  dayId: "2026-11-28",
  position: 1,
  text: "Name a programming language.",
  category: "software",
  evergreen: true,
  accessible: true,
  answers,
  explanation: undefined,
});

export const judgeOut = (over: Partial<JudgeOutput> = {}): JudgeOutput => ({
  valid: true,
  matchedDisplay: null,
  tier: "fine",
  confidence: 0.9,
  reason: "ok",
  ...over,
});

export function makeDeps(opts: {
  script?: Record<string, FixtureEntry>;
  cache?: Map<string, CachedScore>;
  bank?: ScoringDeps["bank"];
  budget?: ScoringDeps["budget"];
  judge?: ScoringDeps["judge"];
}): ScoringDeps & { provider: ReturnType<typeof createFixtureProvider> } {
  const provider = createFixtureProvider({ script: opts.script ?? {} });
  const store = opts.cache ?? new Map<string, CachedScore>();
  return {
    provider,
    normalise,
    cache: {
      get: async (p: string, n: string) => store.get(`${p}|${n}`) ?? null,
      put: async (p: string, n: string, v: CachedScore) => {
        store.set(`${p}|${n}`, v);
      },
    },
    bank: opts.bank ?? { get: async () => null },
    judge: opts.judge ?? createJudgeChain({ providers: [provider] }),
    budget: opts.budget ?? { tryConsume: async () => true },
    policy: DEFAULT_POLICY_CONFIG,
    now: () => new Date("2026-11-28T10:00:00.000Z"),
  };
}

export type { TierId };
