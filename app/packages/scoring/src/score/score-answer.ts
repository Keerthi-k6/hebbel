import {
  type AcceptedAnswer,
  BankEntrySchema,
  CachedScoreSchema,
  JudgeOutputSchema,
  JudgeRequestSchema,
  type NoSignalReason,
  type Provenance,
  type ScoreAnswer,
  type ScoreOutcome,
  type ScoringDeps,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { JUDGE_PROMPT_VERSION } from "../judge/prompt";
import { matchExact } from "../match";
import { DEFAULT_SCORE_OPTIONS, type ScoreOptions } from "../policy/config";
import { matchFuzzyGuarded } from "../policy/fuzzy-guard";
import { applyJudgePolicy } from "../policy/policy";

const capTier = (tier: TierId, cap: TierId): TierId =>
  TIERS[tier].index > TIERS[cap].index ? cap : tier;

const noSignal = (
  normalised: string,
  reason: NoSignalReason,
): ScoreOutcome => ({ status: "no_signal", normalised, reason });

/**
 * ADR-006 order: normalise, exact or alias, fuzzy, cache, bank, budget, judge chain, policy.
 * Never throws for bad input or a failing dependency; it returns `no_signal` instead.
 * The third argument holds match-policy options that are not in the frozen PolicyConfig.
 */
export const scoreAnswer: ScoreAnswer = (input, deps) =>
  scoreAnswerWith(input, deps, DEFAULT_SCORE_OPTIONS);

export async function scoreAnswerWith(
  input: Parameters<ScoreAnswer>[0],
  deps: ScoringDeps,
  options: ScoreOptions = DEFAULT_SCORE_OPTIONS,
): Promise<ScoreOutcome> {
  const { prompt } = input;
  const n = deps.normalise(input.rawAnswer);
  if (!n.ok) return noSignal("", n.reason);
  const norm = n.norm;
  if (Array.from(norm).length > deps.policy.maxAnswerLength) {
    return noSignal(norm, "too_long");
  }
  const at = () => deps.now().toISOString();
  const scored = (
    tier: TierId,
    matched: AcceptedAnswer | null,
    provenance: Omit<Provenance, "at">,
  ): ScoreOutcome => ({
    status: "scored",
    tier,
    matched,
    normalised: norm,
    provenance: { ...provenance, at: at() },
  });

  // 2. exact or alias
  const exact = matchExact(norm, prompt.answers);
  if (exact) {
    return scored(exact.answer.tier, exact.answer, { scoredBy: exact.kind });
  }

  // 3. fuzzy (with the D-007 digit guard)
  const fuzzy = matchFuzzyGuarded(
    norm,
    prompt.answers,
    deps.policy.fuzzyMaxDistance,
    options.blockFuzzyOnDigitDifference,
  );
  if (fuzzy) {
    return scored(fuzzy.answer.tier, fuzzy.answer, { scoredBy: "fuzzy" });
  }

  // 4. score cache. A failing or malformed entry is a miss. A hit is re-checked
  // against the current answer list (D-012), so a stale or forged entry never raises a score.
  try {
    const raw = await deps.cache.get(prompt.id, norm);
    if (raw) {
      const parsed = CachedScoreSchema.safeParse(raw);
      if (parsed.success) {
        const o = parsed.data.outcome;
        const provenance = { ...o.provenance, scoredBy: "cache" as const };
        if (o.matched) {
          // The matched id must still be in this prompt. Use the current answer and its
          // current tier, never the stored copy.
          const current = prompt.answers.find((a) => a.id === o.matched?.id);
          if (current) {
            return {
              status: "scored",
              tier: current.tier,
              matched: current,
              normalised: norm,
              provenance,
            };
          }
        } else {
          // No listed answer behind it: only hall, or a tier at or under the unlisted cap.
          const tier =
            o.tier === "hall"
              ? o.tier
              : capTier(o.tier, deps.policy.unlistedMaxTier);
          return {
            status: "scored",
            tier,
            matched: null,
            normalised: norm,
            provenance,
          };
        }
      }
    }
  } catch {
    // treat as a miss
  }

  // 5. the day's answer bank
  try {
    const raw = await deps.bank.get(prompt.id, norm);
    const parsed = raw ? BankEntrySchema.safeParse(raw) : null;
    if (parsed?.success) {
      const o = parsed.data.outcome;
      if (o.kind === "no_signal") return noSignal(norm, "unrecognised");
      const matched =
        o.matchedAnswerId === null
          ? null
          : (prompt.answers.find((a) => a.id === o.matchedAnswerId) ?? null);
      // An id that is not in this prompt means a stale entry. Skip it rather than guess.
      if (o.matchedAnswerId === null || matched) {
        return scored(o.tier, matched, { scoredBy: "bank" });
      }
    }
  } catch {
    // treat as a miss
  }

  // 6. judge, behind the daily budget. Validate the request first so a bad one spends nothing.
  const request = JudgeRequestSchema.safeParse({
    promptText: prompt.text,
    category: prompt.category,
    accepted: prompt.answers.map((a) => ({ display: a.display, tier: a.tier })),
    answer: norm,
    promptVersion: JUDGE_PROMPT_VERSION,
  });
  if (!request.success) return noSignal(norm, "judge_unavailable");

  let allowed = false;
  try {
    allowed = await deps.budget.tryConsume();
  } catch {
    allowed = false;
  }
  if (!allowed) return noSignal(norm, "budget_exhausted");

  let final: Awaited<ReturnType<ScoringDeps["judge"]["judge"]>>["final"];
  try {
    final = (await deps.judge.judge(request.data)).final;
  } catch {
    return noSignal(norm, "judge_unavailable");
  }
  if (!final) return noSignal(norm, "judge_unavailable");
  const output = JudgeOutputSchema.safeParse(final.output);
  if (!output.success) return noSignal(norm, "judge_unavailable");

  // 7. policy
  const decision = applyJudgePolicy(output.data, prompt.answers, deps.policy);
  if (decision.status === "no_signal") return noSignal(norm, decision.reason);
  const outcome = scored(decision.tier, decision.matched, {
    scoredBy: "judge",
    provider: final.provider,
    model: final.model,
    promptVersion: request.data.promptVersion,
  });
  // D-012: a judge-claimed match above the unlisted cap is scored this time only. It is
  // cached after the weekly review has confirmed it, and the review writes that entry.
  const unconfirmed =
    outcome.status === "scored" &&
    outcome.matched !== null &&
    TIERS[outcome.tier].index > TIERS[deps.policy.unlistedMaxTier].index;
  if (outcome.status === "scored" && !unconfirmed) {
    try {
      await deps.cache.put(prompt.id, norm, {
        outcome,
        createdAt: at(),
      });
    } catch {
      // a cache write failure never costs the player their score
    }
  }
  return outcome;
}
