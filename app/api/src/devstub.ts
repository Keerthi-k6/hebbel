import type {
  JudgeOutput,
  JudgeProvider,
  JudgeRequest,
  JudgeResult,
  TierId,
} from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import { createFixtureProvider, type FixtureEntry } from "@hebbel/scoring";

/** Model name that marks a stub verdict in provenance. */
export const DEV_STUB_MODEL = "dev-stub-v1";

export const DEV_STUB_NOTE =
  "Dev stub: the tier and the percentage are estimates for local play, not a real judgement.";

type Env = Record<string, unknown>;

/**
 * The stub is on only when JUDGE_MODE is exactly "dev-stub", the chain is exactly "fixture"
 * and no Groq key exists. The flag is read from the raw env (the config schema strips it) and
 * is set only by the local dev script, never in wrangler.toml.
 */
export function devStubEnabled(env: object, judgeChain: string): boolean {
  const e = env as Env;
  const key = e.GROQ_API_KEY;
  return (
    e.JUDGE_MODE === "dev-stub" &&
    judgeChain === "fixture" &&
    (key === undefined || key === null || key === "")
  );
}

/** FNV-1a, 32 bit. Deterministic across calls and restarts. */
function fnv1a(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (const ch of s) {
    for (let i = 0; i < ch.length; i++) {
      h ^= ch.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  // final avalanche so short strings spread well
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Estimate: slop 20 percent, baseline 30, fine 30, emergent 20. */
function tierFromHash(h: number): TierId {
  const n = h % 100;
  if (n < 20) return "slop";
  if (n < 50) return "baseline";
  if (n < 80) return "fine";
  return "emergent";
}

/** Estimated share for a stub-scored answer, 0.2 to 6.0 percent. */
export function devStubShare(norm: string): number {
  const h = fnv1a(norm, 0x9747b28c);
  return (20 + (h % 581)) / 100;
}

export function devStubTier(norm: string, cap: TierId): TierId {
  const t = tierFromHash(fnv1a(norm));
  return TIERS[t].index > TIERS[cap].index ? cap : t;
}

/**
 * A fixture provider with a hash-driven fallback. Scripted replies keep winning and keep the
 * model name `fixture-v1`; anything else is answered by the stub under `dev-stub-v1`.
 */
export function createDevStubProvider(opts: {
  script: Record<string, FixtureEntry>;
  unlistedMaxTier: TierId;
}): JudgeProvider {
  const scripted = createFixtureProvider({ script: opts.script });
  return {
    name: "fixture",
    model: DEV_STUB_MODEL,
    async judge(request: JudgeRequest, signal): Promise<JudgeResult> {
      if (Object.hasOwn(opts.script, request.answer)) {
        return scripted.judge(request, signal);
      }
      const base = {
        provider: "fixture" as const,
        model: DEV_STUB_MODEL,
        latencyMs: 0,
      };
      const norm = request.answer;
      const hasSignal = /[\p{L}\p{N}]/u.test(norm);
      const output: JudgeOutput = hasSignal
        ? {
            valid: true,
            matchedDisplay: null,
            tier: devStubTier(norm, opts.unlistedMaxTier),
            confidence: 0.9,
            reason: "dev stub",
          }
        : {
            valid: false,
            matchedDisplay: null,
            tier: null,
            confidence: 0.4,
            reason: "unclear",
          };
      return { ok: true, output, ...base };
    },
  };
}
