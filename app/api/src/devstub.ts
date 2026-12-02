import type {
  JudgeOutput,
  JudgeProvider,
  JudgeRequest,
  JudgeResult,
  TierId,
} from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import {
  createFixtureProvider,
  digitsOf,
  editDistance,
  type FixtureEntry,
  normalise,
} from "@hebbel/scoring";

/** Model name that marks a stub verdict in provenance. */
export const DEV_STUB_MODEL = "dev-stub-v1";

export const DEV_STUB_NOTE =
  "Dev stub: the tier and the percentage are estimates for local play, not a real judgement.";

/** D-060, local play only: the loose typo match starts at 5 characters and allows 2 edits. */
export const DEV_STUB_TYPO_MIN_LENGTH = 5;
export const DEV_STUB_TYPO_MAX_DISTANCE = 2;

/** Reason string on a stub verdict that matched a listed answer through the loose match. */
export const DEV_STUB_TYPO_REASON = "typo match";

/** The part of a listed answer the loose match needs. JudgeRequest["accepted"] fits. */
export interface TypoCandidate {
  display: string;
  tier: JudgeRequest["accepted"][number]["tier"];
}

export interface TypoMatch {
  display: string;
  tier: JudgeRequest["accepted"][number]["tier"];
  distance: number;
}

/**
 * D-060, dev stub only: a looser fuzzy match than ADR-006, tried after the production matcher
 * has not matched. Up to 2 edits (Damerau-Levenshtein, so a transposition counts as 1) for
 * answers of 5 or more characters; shorter answers keep the production rule. Listed answers
 * only, normalised like the production path, with the D-007 digit guard. The closest answer
 * wins; a tie between two different answers is no match. Distance 0 is the production exact
 * match and never comes from here.
 */
export function matchTypoLoose(
  norm: string,
  accepted: readonly TypoCandidate[],
): TypoMatch | null {
  if (Array.from(norm).length < DEV_STUB_TYPO_MIN_LENGTH) return null;
  const inputDigits = digitsOf(norm);
  let best: TypoMatch | null = null;
  let tied = false;
  for (const a of accepted) {
    const f = normalise(a.display);
    if (!f.ok) continue;
    if (digitsOf(f.norm) !== inputDigits) continue;
    const d = editDistance(norm, f.norm, DEV_STUB_TYPO_MAX_DISTANCE);
    if (d < 1 || d > DEV_STUB_TYPO_MAX_DISTANCE) continue;
    if (!best || d < best.distance) {
      best = { display: a.display, tier: a.tier, distance: d };
      tied = false;
    } else if (d === best.distance) {
      tied = true;
    }
  }
  if (!best || tied) return null;
  return best;
}

/**
 * The display form of the closest listed answer for a counted no_signal reply (contract
 * change 6). Reuses matchTypoLoose and its constants exactly: the D-060 loose match (up to
 * DEV_STUB_TYPO_MAX_DISTANCE edits for normalised answers of DEV_STUB_TYPO_MIN_LENGTH or
 * more, the D-007 digit guard, the closest answer wins, a tie between two different answers
 * suggests nothing, and distance 0 never appears, that would have been an exact match).
 * Takes the normalised answer and the prompt's accepted answers; returns one display string
 * or null. Reads no judge output and no player text beyond the normalised answer.
 */
export function closestAnswerSuggestion(
  norm: string,
  accepted: readonly TypoCandidate[],
): string | null {
  return matchTypoLoose(norm, accepted)?.display ?? null;
}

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
      // D-060: after the production matcher has not matched (the judge is only reached then),
      // local play also tries the loose typo match against the prompt's listed answers. The
      // input is normalised here too, so the stub does not rely on the caller pre-normalising.
      const n = normalise(norm);
      const typo = n.ok ? matchTypoLoose(n.norm, request.accepted) : null;
      const output: JudgeOutput =
        typo !== null
          ? {
              valid: true,
              matchedDisplay: typo.display,
              tier: typo.tier,
              confidence: 0.9,
              reason: DEV_STUB_TYPO_REASON,
            }
          : hasSignal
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
