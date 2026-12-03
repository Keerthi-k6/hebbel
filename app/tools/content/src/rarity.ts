import { readdirSync } from "node:fs";
import {
  type AcceptedAnswer,
  type Day,
  DaySchema,
  type Prompt,
} from "@hebbel/contracts";
import { normaliseShares, tierFromShare } from "@hebbel/scoring";
import { contentHash } from "./hash.ts";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";

/**
 * Decimals kept in a stored share (an estimate): 0.0001 is one hundredth of a
 * percent, far finer than the drafted estimates deserve. After rounding, the
 * drift against 1 is put back on the largest share, so a stored prompt still
 * sums to 1 and the verify gate re-derives the same tiers.
 */
export const SHARE_DECIMALS = 4;

const factor = 10 ** SHARE_DECIMALS;

/**
 * The stored form of a normalised distribution: each share rounded to
 * SHARE_DECIMALS, the rounding drift added to the largest share so the stored
 * values still sum to 1 (within floating point). Empty input is impossible at
 * the call sites (a prompt has at least the contract minimum of answers) and
 * normaliseShares already refuses it.
 */
export function storedShares(normalised: readonly number[]): number[] {
  const rounded = normalised.map((s) => Math.round(s * factor) / factor);
  const drift = 1 - rounded.reduce((a, b) => a + b, 0);
  let at = 0;
  let max = Number.NEGATIVE_INFINITY;
  rounded.forEach((s, i) => {
    if (s > max) {
      max = s;
      at = i;
    }
  });
  return rounded.map((s, i) =>
    i === at ? Math.round((s + drift) * factor) / factor : s,
  );
}

/**
 * An answer's slice of its prompt's share sum, at the stored resolution. The
 * division alone is not enough: a stored prompt sums to 1 in decimal but the
 * binary float can land on 1.0000000000000002, which tips a share sitting
 * exactly on a band boundary (0.15, 0.05) into the wrong band. Rounding to
 * SHARE_DECIMALS snaps back to the stored value, so the gate re-derives the
 * tier the derivation stored.
 */
export function shareSlice(estShare: number, sum: number): number {
  return Math.round((estShare / sum) * factor) / factor;
}

/** The shape of a drafted answer before the schema parse (model JSON, untrusted). */
export interface DraftedAnswer {
  display?: unknown;
  tier?: unknown;
  estShare?: unknown;
}

/**
 * The rarity derivation (D-121, option A) applied to one prompt's drafted
 * answers: the drafted shares are normalised per prompt, stored rounded, and
 * the tier computes from the stored share. The drafted tier is never read —
 * the generator drafts only the share.
 *
 * Throws a ContentError when an answer has no usable share or the shares sum
 * to nothing, so the generate repair loop feeds the reason back to the model
 * and the run never stages a day the verify gate would reject.
 */
export function deriveRarity(
  answers: readonly DraftedAnswer[],
): { tier: AcceptedAnswer["tier"]; estShare: number }[] {
  // An empty list is the schema's problem (the contract minimum), not the
  // rarity rule's: let it reach the schema parse and fail there.
  if (answers.length === 0) return [];
  const shares = answers.map((a) => {
    const s = a?.estShare;
    if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 1) {
      throw new ContentError(
        `answer "${String(a?.display ?? "?")}" has no usable estShare (a finite number between 0 and 1 is required: the tier derives from it)`,
      );
    }
    return s;
  });
  let normalised: number[];
  try {
    normalised = normaliseShares(shares);
  } catch (e) {
    throw new ContentError(
      `this prompt's shares cannot be normalised (${e instanceof Error ? e.message : "unknown error"}); the tier derives from the normalised share, so the shares must sum to a finite number above zero`,
    );
  }
  return storedShares(normalised).map((s) => ({
    tier: tierFromShare(s),
    estShare: s,
  }));
}

/**
 * One answer whose stored tier or share the re-derive moved (P2-40): the
 * before/after pair the re-derive run reports, so the owner can see exactly
 * what the mechanical rule changed.
 */
export interface RarityMove {
  promptId: string;
  position: number;
  answerId: string;
  display: string;
  fromTier: AcceptedAnswer["tier"];
  toTier: AcceptedAnswer["tier"];
  fromShare: number;
  toShare: number;
}

export interface RederiveResult {
  /** The day with re-derived tiers and normalised shares, or the input day when nothing moved. */
  day: Day;
  moves: RarityMove[];
}

/**
 * The mechanical tier re-derive for one staged day (P2-40): every prompt's
 * stored shares go through the same deriveRarity path the drafting uses —
 * normalised per prompt, stored rounded, tier computed from the stored share —
 * and the day comes back with the tiers the D-121 gate derives. No model, no
 * key, no prompt or answer text change: only tier, estShare and, when
 * something moved, the contentVersion change.
 *
 * Idempotent: a day the gate already passes re-derives to itself bit for bit
 * (the stored shares are already the normalised ones), so the caller can skip
 * the write and a current verify report stays current.
 */
export function rederiveDayRarity(day: Day): RederiveResult {
  const moves: RarityMove[] = [];
  const prompts: Prompt[] = day.prompts.map((p) => {
    const rarity = deriveRarity(p.answers);
    const answers = p.answers.map((a, n) => {
      const r = rarity[n];
      if (r === undefined)
        throw new ContentError("rarity and answers diverged");
      if (a.tier !== r.tier || a.estShare !== r.estShare) {
        moves.push({
          promptId: p.id,
          position: p.position,
          answerId: a.id,
          display: a.display,
          fromTier: a.tier,
          toTier: r.tier,
          fromShare: a.estShare,
          toShare: r.estShare,
        });
      }
      return { ...a, tier: r.tier, estShare: r.estShare };
    });
    return { ...p, answers };
  });
  if (moves.length === 0) return { day, moves };
  const day2: Day = { ...day, prompts };
  return {
    day: { ...day2, contentVersion: `h${contentHash(day2.prompts)}` },
    moves,
  };
}

/** The re-derive outcome for one staged day, for the command's report. */
export interface RederiveDayReport {
  dayId: string;
  /** True when the re-derive moved something and the day was written back. */
  written: boolean;
  moves: RarityMove[];
  /** Rarity-gate issues left after the re-derive; empty when the gate passes. */
  remaining: string[];
  /** Why the day could not be re-derived (a broken file, a zero share sum). */
  error?: string;
}

export interface RederiveReport {
  days: RederiveDayReport[];
  written: number;
  consistent: number;
  failed: number;
}

/** Options for the staged-day re-derive (P2-40). */
export interface RederiveOptions {
  /** Re-derive only this staged day id. */
  only?: string;
  /**
   * The D-121 gate (verify.ts's rarityIssues), passed in by the caller: verify
   * imports this module, so a direct import here would be circular. The
   * re-derive runs the gate over every day it touches and reports what is left.
   */
  gate: (p: Prompt) => { code: string; message: string }[];
}

const gateLeft = (day: Day, gate: RederiveOptions["gate"]): string[] =>
  day.prompts.flatMap((p) => gate(p).map((i) => `[${i.code}] ${i.message}`));

/**
 * The mechanical tier re-derive for the staged days (P2-40): loads each staged
 * day (or only the named one), re-derives its tiers through the P2-38 rule and
 * writes the day back when something moved. A day the gate already passes is
 * left untouched, so its current verify report stays current. No model calls,
 * no key. Days that cannot be re-derived (a broken file, a zero share sum) are
 * reported and the run continues.
 */
export function rederiveStagedTiers(
  root: string,
  opts: RederiveOptions,
): RederiveReport {
  const d = dirs(root);
  let files: string[];
  try {
    files = readdirSync(d.stagingDays)
      .filter((f) => f.endsWith(".json"))
      .sort();
  } catch {
    throw new ContentError(
      "no staged days to re-derive (content/staging/days/ is missing or empty)",
    );
  }
  if (opts.only !== undefined) {
    files = files.filter((f) => f.replace(/\.json$/, "") === opts.only);
    if (files.length === 0)
      throw new ContentError(`no staged day ${opts.only} to re-derive`);
  }
  const days: RederiveDayReport[] = [];
  for (const f of files) {
    const dayId = f.replace(/\.json$/, "");
    try {
      const parsed = DaySchema.safeParse(readJson(`${d.stagingDays}/${f}`));
      if (!parsed.success) {
        days.push({
          dayId,
          written: false,
          moves: [],
          remaining: [],
          error: "the staged file does not pass the content schema",
        });
        continue;
      }
      const { day, moves } = rederiveDayRarity(parsed.data);
      const remaining = gateLeft(day, opts.gate);
      if (moves.length > 0) {
        writeJsonInside(d.staging, `${d.stagingDays}/${f}`, day);
        console.log(
          `rederive ${dayId}: ${moves.length} tier/share move(s) written; the verify report is stale now (content:fill re-verifies on its own, otherwise content:verify --only ${dayId} --force)`,
        );
      }
      days.push({ dayId, written: moves.length > 0, moves, remaining });
    } catch (e) {
      days.push({
        dayId,
        written: false,
        moves: [],
        remaining: [],
        error: e instanceof Error ? e.message : "unknown error",
      });
    }
  }
  return {
    days,
    written: days.filter((r) => r.written).length,
    consistent: days.filter((r) => !r.written && r.error === undefined).length,
    failed: days.filter((r) => r.error !== undefined).length,
  };
}
