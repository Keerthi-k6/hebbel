import {
  type AnswerBank,
  type BankEntry,
  BankEntrySchema,
  type CachedScore,
  type JudgeBudget,
  type Prompt,
  type ScoreCache,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { DEV_STUB_MODEL } from "../devstub";

const lower = (a: TierId, b: TierId): TierId =>
  TIERS[a].index <= TIERS[b].index ? a : b;

/**
 * Score cache over D1. D-021: a judge `hall` verdict is scored for this request only, so `put`
 * drops it here, whatever `scoreAnswer` asks for. An existing row (for example one the weekly
 * review wrote) is never overwritten.
 */
export function createScoreCache(db: D1Database): ScoreCache {
  return {
    async get(promptId, norm) {
      const row = await db
        .prepare(
          "SELECT outcome_json, created_at FROM score_cache WHERE prompt_id = ? AND norm = ?",
        )
        .bind(promptId, norm)
        .first<{ outcome_json: string; created_at: string }>();
      if (!row) return null;
      try {
        return {
          outcome: JSON.parse(row.outcome_json),
          createdAt: row.created_at,
        } as CachedScore;
      } catch {
        return null;
      }
    },
    async put(promptId, norm, value) {
      const o = value.outcome;
      if (o.tier === "hall") return;
      // Dev stub verdicts are estimates for local play: never persisted.
      if (o.provenance.model === DEV_STUB_MODEL) return;
      await db
        .prepare(
          `INSERT INTO score_cache
             (prompt_id, norm, tier, matched_id, scored_by, provider, model, prompt_version, written_by, outcome_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'judge', ?, ?)
           ON CONFLICT (prompt_id, norm) DO NOTHING`,
        )
        .bind(
          promptId,
          norm,
          o.tier,
          o.matched?.id ?? null,
          o.provenance.scoredBy,
          o.provenance.provider ?? null,
          o.provenance.model ?? null,
          o.provenance.promptVersion ?? null,
          JSON.stringify(o),
          value.createdAt,
        )
        .run();
    },
  };
}

/**
 * Answer bank over D1, built per request so the current curated tiers are at hand.
 * D-021: a matched hit is served at the lower of its stored tier and the current curated tier.
 * An unmatched hit never sits above the unlisted cap, except as a hallucination.
 */
export function createBank(
  db: D1Database,
  prompt: Prompt,
  unlistedMaxTier: TierId,
): AnswerBank {
  return {
    async get(promptId, norm) {
      if (promptId !== prompt.id) return null;
      const row = await db
        .prepare(
          "SELECT kind, tier, matched_answer_id FROM bank WHERE prompt_id = ? AND norm = ?",
        )
        .bind(promptId, norm)
        .first<{
          kind: string;
          tier: string | null;
          matched_answer_id: string | null;
        }>();
      if (!row) return null;
      const entry = BankEntrySchema.safeParse({
        promptId,
        norm,
        outcome:
          row.kind === "scored"
            ? {
                kind: "scored",
                tier: row.tier,
                matchedAnswerId: row.matched_answer_id,
              }
            : { kind: "no_signal" },
      });
      if (!entry.success) return null;
      const out = entry.data.outcome;
      if (out.kind !== "scored") return entry.data;
      let tier = out.tier;
      if (out.matchedAnswerId !== null) {
        const current = prompt.answers.find(
          (a) => a.id === out.matchedAnswerId,
        );
        if (current) tier = lower(tier, current.tier);
      } else if (tier !== "hall") {
        tier = lower(tier, unlistedMaxTier);
      }
      const served: BankEntry = {
        ...entry.data,
        outcome: { ...out, tier },
      };
      return served;
    },
  };
}

/**
 * Daily judge budget. One unit is one chain run (not one provider call). The upsert only
 * increments while `used < limit`, so concurrent requests cannot overshoot.
 */
export function createBudget(
  db: D1Database,
  budgetDay: string,
  limit: number,
): JudgeBudget {
  return {
    async tryConsume() {
      if (limit <= 0) return false;
      const row = await db
        .prepare(
          `INSERT INTO judge_budget (budget_day, used) VALUES (?, 1)
           ON CONFLICT (budget_day) DO UPDATE SET used = used + 1 WHERE used < ?
           RETURNING used`,
        )
        .bind(budgetDay, limit)
        .first<{ used: number }>();
      return row !== null;
    },
  };
}
