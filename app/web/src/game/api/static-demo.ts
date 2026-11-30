/**
 * The in-browser stand-in for the API client (P1-84). Only the build with
 * PUBLIC_STATIC_DEMO=1 includes this module: it serves the bundled fixture day and
 * scores answers with the dev stub rules, so a static host needs no Worker.
 *
 * This is the flagged exception to ADR-012: the fixture day's accepted answers ship
 * in the browser here, because there is no server to keep them. The production build
 * tree-shakes this file away (the flag check in game/api/index.ts folds to false and
 * the build tests prove both directions). Nothing here talks to the network.
 *
 * The scoring helpers below are copies of the small pure helpers the Worker uses
 * (@hebbel/scoring's normaliser and edit distance, app/api/src/devstub.ts's loose
 * typo match and hash tiers). The web app cannot import them without a package
 * change, which this task must not make; static-demo.test.ts keeps parity with the
 * Worker's implementations as its guard.
 */
import {
  AnswerRequestSchema,
  type AnswerResponse,
  AnswerResponseSchema,
  type Day,
  DayIdSchema,
  DaySchema,
  type GetDayResponse,
  GetDayResponseSchema,
  type HealthResponse,
  HealthResponseSchema,
  type Prompt,
  type RarityReveal,
  type ReportRequest,
  ReportRequestSchema,
  type ScoredAnswer,
  ScoredAnswerSchema,
  type ScoredBy,
  TIERS,
  type TierId,
  type TimeoutRequest,
  TimeoutRequestSchema,
  type TimeoutResponse,
  TimeoutResponseSchema,
} from "@hebbel/contracts";
/** The fixture day is the only content the demo may bundle (content/fixtures/). */
import fixtureDayJson from "../../../../../content/fixtures/day-fixture.json?raw";
import { DEMO_MARKER } from "../../layouts/demo";
import type { ApiClient, ApiClientOptions } from "./client";
import { ApiError } from "./errors";

/** Working values mirrored from the Worker (app.ts and the default policy config). */
const TIMER_SECONDS = 25;
const NO_SIGNAL_ATTEMPTS = 3;
const UNLISTED_MAX_TIER: TierId = "emergent";

/** D-060, local play only: the loose typo match starts at 5 characters and allows 2 edits. */
const TYPO_MIN_LENGTH = 5;
const TYPO_MAX_DISTANCE = 2;

/** Appended to the explanation of every dev-stub-scored answer, as the Worker does. */
export const DEV_STUB_NOTE =
  "Dev stub: the tier and the percentage are estimates for local play, not a real judgement.";

const DEV_STUB_TYPO_REASON = "typo match";

/** A scripted reply (the FIXTURE_JUDGE_SCRIPT entries the demo keeps). */
interface ScriptedEntry {
  valid: boolean;
  matchedDisplay: string | null;
  tier: TierId | null;
  confidence: number;
  reason: string;
}

/** The scripted fixture replies (app/api/src/judge.ts FIXTURE_JUDGE_SCRIPT). */
const SCRIPT: Record<string, ScriptedEntry> = {
  bananas: {
    valid: false,
    matchedDisplay: null,
    tier: "hall" as TierId | null,
    confidence: 0.95,
    reason: "not a thing",
  },
  elixir: {
    valid: true,
    matchedDisplay: null,
    tier: "fine" as TierId | null,
    confidence: 0.9,
    reason: "a real language",
  },
  asdfgh: {
    valid: false,
    matchedDisplay: null,
    tier: null as TierId | null,
    confidence: 0.4,
    reason: "unclear",
  },
};

// --- Copied pure helpers (see the file comment). Side-effect free top level, so the
// --- normal build's tree shaker can drop the whole module.

/** From @hebbel/scoring's normaliser (ADR-006 step 1). Identical rules. */
const MAX_NORMALISED_LENGTH = 60;

type NormaliseResult =
  | { ok: true; norm: string }
  | { ok: false; reason: "empty" | "too_long" };

const CORE = /^[\p{L}\p{N}]$/u;
const MARK = /^\p{M}$/u;

const isCore = (c: string | undefined): boolean =>
  c !== undefined && CORE.test(c);
const isMark = (c: string | undefined): boolean =>
  c !== undefined && MARK.test(c);
const isKept = (c: string | undefined): boolean => c === "+" || c === "#";

function startIndex(cps: string[]): number {
  let i = 0;
  while (i < cps.length) {
    const c = cps[i];
    if (isCore(c)) break;
    if (c === "." && cps[i - 1] !== "." && isCore(cps[i + 1])) break;
    i++;
  }
  return i;
}

function endIndex(cps: string[], start: number): number {
  let end = cps.length;
  while (end > start) {
    const c = cps[end - 1];
    if (isCore(c)) break;
    if (isMark(c)) {
      let j = end - 1;
      while (j > start && isMark(cps[j])) j--;
      if (isCore(cps[j])) break;
    } else if (isKept(c)) {
      let j = end - 1;
      while (j > start && isKept(cps[j - 1])) j--;
      if (isCore(cps[j - 1])) break;
    }
    end--;
  }
  return end;
}

export function normalise(raw: string): NormaliseResult {
  const spaced = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ");
  const cps = Array.from(spaced);
  const start = startIndex(cps);
  const end = endIndex(cps, start);
  const norm = cps.slice(start, end).join("");
  if (norm.length === 0) return { ok: false, reason: "empty" };
  if (norm.length > MAX_NORMALISED_LENGTH)
    return { ok: false, reason: "too_long" };
  return { ok: true, norm };
}

/** Optimal string alignment distance (from @hebbel/scoring's match/distance). */
export function editDistance(a: string, b: string, max: number): number {
  const x = Array.from(a);
  const y = Array.from(b);
  if (Math.abs(x.length - y.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let d = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
        d = Math.min(d, (prev2[j - 2] ?? 0) + 1);
      }
      cur.push(d);
      if (d < rowMin) rowMin = d;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return Math.min(prev[y.length] ?? 0, max + 1);
}

/** The digits of a form, in order (the D-007 digit guard). */
export function digitsOf(norm: string): string {
  return (norm.match(/\p{Nd}/gu) ?? []).join("");
}

/** FNV-1a, 32 bit (from app/api/src/devstub.ts). Deterministic across calls. */
function fnv1a(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (const ch of s) {
    for (let i = 0; i < ch.length; i++) {
      h ^= ch.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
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
export function stubShare(norm: string): number {
  const h = fnv1a(norm, 0x9747b28c);
  return (20 + (h % 581)) / 100;
}

export function stubTier(norm: string, cap: TierId): TierId {
  const t = tierFromHash(fnv1a(norm));
  return TIERS[t].index > TIERS[cap].index ? cap : t;
}

/** The part of a listed answer the loose match needs. */
export interface TypoCandidate {
  display: string;
  tier: TierId;
}

export interface TypoMatch {
  display: string;
  tier: TierId;
  distance: number;
}

/** D-060's loose typo match (from app/api/src/devstub.ts matchTypoLoose). */
export function matchTypoLoose(
  norm: string,
  accepted: readonly TypoCandidate[],
): TypoMatch | null {
  if (Array.from(norm).length < TYPO_MIN_LENGTH) return null;
  const inputDigits = digitsOf(norm);
  let best: TypoMatch | null = null;
  let tied = false;
  for (const a of accepted) {
    const f = normalise(a.display);
    if (!f.ok) continue;
    if (digitsOf(f.norm) !== inputDigits) continue;
    const d = editDistance(norm, f.norm, TYPO_MAX_DISTANCE);
    if (d < 1 || d > TYPO_MAX_DISTANCE) continue;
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
 * change 6), by the same rules and constants as matchTypoLoose: the closest answer wins,
 * a tie between two different answers suggests nothing, distance 0 never appears, and the
 * D-007 digit guard holds. From app/api/src/devstub.ts closestAnswerSuggestion.
 */
export function closestAnswer(
  norm: string,
  accepted: readonly TypoCandidate[],
): string | null {
  return matchTypoLoose(norm, accepted)?.display ?? null;
}

// --- Fixture day and scoring

let cachedDay: Day | null = null;

/** Parses and validates the bundled fixture day on first use (lazy: no top-level work). */
function fixtureDay(): Day {
  cachedDay ??= DaySchema.parse(JSON.parse(fixtureDayJson) as unknown);
  return cachedDay;
}

/** The public day shape the Worker serves: no answers, no aliases, no tiers. */
function publicDay(): GetDayResponse {
  const d = fixtureDay();
  return GetDayResponseSchema.parse({
    dayId: d.dayId,
    number: d.number,
    prompts: d.prompts.map((p) => ({
      id: p.id,
      position: p.position,
      text: p.text,
      category: p.category,
    })),
    timerSeconds: TIMER_SECONDS,
    contentVersion: d.contentVersion,
  });
}

/** The public reason: `empty` and `too_long` read as an unrecognised answer. */
function publicReason(reason: string): "unrecognised" | "low_confidence" {
  return reason === "low_confidence" ? "low_confidence" : "unrecognised";
}

/** Exact or alias match against a prompt's listed answers, same normaliser as the Worker. */
function matchListed(
  norm: string,
  prompt: Prompt,
): { answer: Prompt["answers"][number]; kind: "exact" | "alias" } | null {
  for (const answer of prompt.answers) {
    const forms = [answer.display, ...answer.aliases];
    for (let i = 0; i < forms.length; i++) {
      const f = normalise(forms[i] ?? "");
      if (f.ok && f.norm === norm) {
        return { answer, kind: i === 0 ? "exact" : "alias" };
      }
    }
  }
  return null;
}

/** What the stub judge would say for an already-normalised answer. Exposed for the parity test. */
export interface StubVerdict {
  valid: boolean;
  matchedDisplay: string | null;
  tier: TierId | null;
  reason: string;
}

/**
 * The dev stub's decision for a normalised answer, in the Worker's order: the scripted
 * replies first, then the loose typo match against the listed answers, then the hash
 * tier for an unlisted answer, then no signal for text without letters.
 */
export function stubVerdict(
  norm: string,
  accepted: readonly TypoCandidate[],
): StubVerdict {
  const script = SCRIPT[norm];
  if (script) {
    return {
      valid: script.valid,
      matchedDisplay: script.matchedDisplay,
      tier: script.tier,
      reason: script.reason,
    };
  }
  const typo = matchTypoLoose(norm, accepted);
  if (typo) {
    return {
      valid: true,
      matchedDisplay: typo.display,
      tier: typo.tier,
      reason: DEV_STUB_TYPO_REASON,
    };
  }
  if (/[\p{L}\p{N}]/u.test(norm)) {
    return {
      valid: true,
      matchedDisplay: null,
      tier: stubTier(norm, UNLISTED_MAX_TIER),
      reason: "dev stub",
    };
  }
  return { valid: false, matchedDisplay: null, tier: null, reason: "unclear" };
}

/** What a lock keeps so a repeat answer can replay the stored result. No aliases. */
interface StoredResult {
  tier: TierId;
  matchedId: string | null;
  norm: string;
  scoredBy: ScoredBy;
  /** True when the dev stub produced the verdict (estimate note and hash share). */
  marked: boolean;
}

interface DemoLock {
  status: "open" | "scored" | "timeout";
  noSignalCount: number;
  lastReason?: string;
  result?: StoredResult;
}

const LOCKS_KEY = `${DEMO_MARKER}.locks.v1`;

/** The locks live in memory and in one local-storage key; nothing else persists. */
function readLocks(): Map<string, DemoLock> {
  const locks = new Map<string, DemoLock>();
  try {
    const raw = globalThis.localStorage?.getItem(LOCKS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      for (const [k, v] of Object.entries(parsed as object)) {
        locks.set(k, v as DemoLock);
      }
    }
  } catch {
    // A missing or corrupt store reads as no locks (fresh demo state).
  }
  return locks;
}

function writeLocks(locks: Map<string, DemoLock>): void {
  try {
    globalThis.localStorage?.setItem(
      LOCKS_KEY,
      JSON.stringify(Object.fromEntries(locks)),
    );
  } catch {
    // Blocked storage (private mode) keeps the locks in memory only.
  }
}

const pct = (n: number): number => Math.round(n * 1000) / 10;

/**
 * The rarity reveal. The demo has no counts, so it always estimates from the content's
 * shares, as the Worker does before its minimum sample count. A stub-marked answer
 * carries the hash share of its own key (the matched answer id, else the normalised
 * answer), exactly as app.ts computes it.
 */
function rarityFor(
  prompt: Prompt,
  own: { norm: string; matchedId: string | null; marked: boolean } | null,
): RarityReveal {
  const top = [...prompt.answers]
    .sort((a, b) => b.estShare - a.estShare || a.id.localeCompare(b.id))
    .slice(0, 3)
    .map((a) => ({ display: a.display, pct: pct(a.estShare) }));
  const sharePct = own?.marked ? stubShare(own.matchedId ?? own.norm) : null;
  return { estimated: true, sharePct, top };
}

function projectScored(
  prompt: Prompt,
  contentVersion: string,
  stored: StoredResult,
): ScoredAnswer {
  const matched = stored.matchedId
    ? prompt.answers.find((a) => a.id === stored.matchedId)
    : undefined;
  const explanation = stored.marked
    ? [prompt.explanation, DEV_STUB_NOTE].filter(Boolean).join(" ")
    : prompt.explanation;
  const t = TIERS[stored.tier];
  return ScoredAnswerSchema.parse({
    kind: "scored",
    tier: stored.tier,
    points: t.points,
    weight: t.weight,
    lossFactor: t.lossFactor,
    display: matched?.display ?? null,
    ...(explanation ? { explanation } : {}),
    rarity: rarityFor(prompt, {
      norm: stored.norm,
      matchedId: stored.matchedId,
      marked: stored.marked,
    }),
    scoredBy: stored.scoredBy,
    contentVersion,
  });
}

/** Scores one answer against one fixture prompt, mirroring the Worker's order. */
function score(
  prompt: Prompt,
  rawAnswer: string,
):
  | { kind: "scored"; stored: StoredResult }
  | { kind: "no_signal"; reason: string; norm: string } {
  const n = normalise(rawAnswer);
  if (!n.ok) return { kind: "no_signal", reason: n.reason, norm: "" };
  const norm = n.norm;

  const listed = matchListed(norm, prompt);
  if (listed) {
    return {
      kind: "scored",
      stored: {
        tier: listed.answer.tier,
        matchedId: listed.answer.id,
        norm,
        scoredBy: listed.kind,
        marked: false,
      },
    };
  }

  const accepted = prompt.answers.map((a) => ({
    display: a.display,
    tier: a.tier,
  }));
  const verdict = stubVerdict(norm, accepted);
  if (!verdict.valid) {
    // A hallucination needs a high confidence; anything else is no signal.
    if (verdict.tier === "hall") {
      return {
        kind: "scored",
        stored: {
          tier: "hall",
          matchedId: null,
          norm,
          scoredBy: "judge",
          marked: false,
        },
      };
    }
    return { kind: "no_signal", reason: "low_confidence", norm };
  }
  if (verdict.matchedDisplay !== null) {
    const matched = prompt.answers.find(
      (a) => a.display === verdict.matchedDisplay,
    );
    if (matched) {
      return {
        kind: "scored",
        stored: {
          tier: matched.tier,
          matchedId: matched.id,
          norm,
          scoredBy: "judge",
          marked: true,
        },
      };
    }
  }
  if (verdict.tier === null || verdict.tier === "hall") {
    return { kind: "no_signal", reason: "low_confidence", norm };
  }
  return {
    kind: "scored",
    stored: {
      tier: verdict.tier,
      matchedId: null,
      norm,
      scoredBy: "judge",
      marked: true,
    },
  };
}

/**
 * The stand-in client. Same interface and same reply shapes as the network client;
 * every reply is validated with the contract schemas before it leaves.
 */
export function createStaticDemoClient(_opts: ApiClientOptions): ApiClient {
  const notFound = () => new ApiError("not_found");
  // One lock table per client, mirrored to the single local-storage key when it exists.
  const locks = readLocks();
  const save = () => writeLocks(locks);

  const resolvePrompt = (dayId: string, promptId: string): Prompt => {
    const d = fixtureDay();
    const id = DayIdSchema.safeParse(dayId);
    if (!id.success || id.data !== d.dayId) throw notFound();
    const prompt = d.prompts.find((p) => p.id === promptId);
    if (!prompt) throw notFound();
    return prompt;
  };

  return {
    getToday: () => Promise.resolve(publicDay()),
    getDay(dayId) {
      const id = DayIdSchema.safeParse(dayId);
      if (!id.success) return Promise.reject(new ApiError("bad_request"));
      if (id.data !== fixtureDay().dayId) return Promise.reject(notFound());
      return Promise.resolve(publicDay());
    },
    async answer(req) {
      const parsed = AnswerRequestSchema.safeParse(req);
      // The issues are dropped on purpose: they could echo the answer text.
      if (!parsed.success) throw new ApiError("bad_request");
      const { dayId, promptId, answer } = parsed.data;
      const prompt = resolvePrompt(dayId, promptId);
      const d = fixtureDay();
      const lock = locks.get(promptId);
      if (lock?.status === "scored" && lock.result) {
        return AnswerResponseSchema.parse({
          kind: "locked",
          previous: projectScored(prompt, d.contentVersion, lock.result),
        });
      }
      if (lock?.status === "timeout") {
        throw new ApiError("bad_request");
      }
      if (lock && lock.noSignalCount >= NO_SIGNAL_ATTEMPTS) {
        return AnswerResponseSchema.parse({
          kind: "no_signal",
          attemptsLeft: 0,
          reason: publicReason(lock.lastReason ?? "unrecognised"),
        });
      }

      const outcome = score(prompt, answer);
      if (outcome.kind === "no_signal") {
        const reason = publicReason(outcome.reason);
        const count = (lock?.noSignalCount ?? 0) + 1;
        locks.set(promptId, {
          status: "open",
          noSignalCount: count,
          lastReason: reason,
        });
        save();
        // Contract change 6: the counted reply may name the closest listed answer, by the
        // same rules as the Worker's dev stub. A reply with no attempts left does not.
        const attemptsLeft = Math.max(0, NO_SIGNAL_ATTEMPTS - count);
        const suggestion =
          attemptsLeft > 0
            ? closestAnswer(
                outcome.norm,
                prompt.answers.map((a) => ({
                  display: a.display,
                  tier: a.tier,
                })),
              )
            : null;
        return AnswerResponseSchema.parse({
          kind: "no_signal",
          attemptsLeft,
          reason,
          ...(suggestion === null ? {} : { suggestion }),
        });
      }
      locks.set(promptId, {
        status: "scored",
        noSignalCount: 0,
        result: outcome.stored,
      });
      save();
      return AnswerResponseSchema.parse(
        projectScored(prompt, d.contentVersion, outcome.stored),
      );
    },
    async timeout(req) {
      const parsed = TimeoutRequestSchema.safeParse(req);
      if (!parsed.success) throw new ApiError("bad_request");
      const prompt = resolvePrompt(parsed.data.dayId, parsed.data.promptId);
      const prev = locks.get(parsed.data.promptId);
      // A timeout closes an open prompt; on a scored or timed-out one it changes nothing.
      if (!prev || prev.status === "open") {
        locks.set(parsed.data.promptId, {
          status: "timeout",
          noSignalCount: prev?.noSignalCount ?? 0,
        });
        save();
      }
      return TimeoutResponseSchema.parse({
        kind: "signal_lost",
        rarity: rarityFor(prompt, null),
        ...(prompt.explanation ? { explanation: prompt.explanation } : {}),
      });
    },
    async report(req) {
      const parsed = ReportRequestSchema.safeParse(req);
      if (!parsed.success) throw new ApiError("bad_request");
      resolvePrompt(parsed.data.dayId, parsed.data.promptId);
      // Nowhere to send a report without a server; accepted and dropped.
    },
    health() {
      return Promise.resolve(
        HealthResponseSchema.parse({
          ok: true,
          contentVersion: fixtureDay().contentVersion,
          judge: [{ provider: "fixture", healthy: true }],
        }),
      );
    },
  };
}
