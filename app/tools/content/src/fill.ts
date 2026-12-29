import { mkdirSync, writeFileSync } from "node:fs";
import { type Day, MIN_ANSWERS_PER_PROMPT } from "@hebbel/contracts";
import { useClaudeRecheck } from "./claude-recheck.ts";
import {
  addDays,
  dropSuspectSources,
  generate,
  loadStagedDay,
  redraftPrompt,
  stagedDayIsValid,
  TOP_UP_MAX_ROUNDS,
  topUpPrompt,
} from "./generate.ts";
import { ContentError, dirs, insideOrThrow } from "./paths.ts";
import {
  GENERATE_MODEL,
  HttpError,
  type ModelProvider,
  RECHECK_MODEL,
} from "./provider.ts";
import { recordFailedSubject, subjectOfPrompt } from "./topics.ts";
import {
  earlyStopModel,
  earlyStopReason,
  UsageDailyLimitError,
  usageLine,
} from "./usage.ts";
import {
  currentReport,
  HOPELESS_UNDER,
  type PromptAction,
  promptActions,
  RecheckUnavailableError,
  type VerifyReport,
} from "./verify.ts";

/**
 * The daily stop (D-112, an estimate): after this many failed days in a row
 * the run stops, on the theory that a run of failures means something is
 * wrong for every day (a provider change, a spent budget) and the remaining
 * days would only burn tokens. A rerun of the same command skips the passing
 * days and continues.
 */
export const FILL_MAX_CONSECUTIVE_FAILED = 3;

/** At most this many redrafts of one prompt in one fill run (D-112). */
export const REDRAFT_MAX_PER_PROMPT = 2;

/**
 * A top-up round this weak (D-114) is a wasted round on an exhausted subject:
 * when a round gains fewer than this many valid answers, or merges fewer than
 * this many new distinct answers, fill redrafts the prompt with a new subject
 * at once instead of burning the next top-up round. Working value; the 12
 * minimum never moves.
 */
export const WEAK_ROUND_MIN = 3;

/**
 * Top-up rounds a freshly redrafted subject gets before the failed-subject
 * rule applies (D-116, an estimate): after a redraft the new subject gets one
 * top-up round; if it is still under the hopeless bar then, its subject is
 * marked failed and the slot is redrafted once more.
 */
export const FAILED_SUBJECT_TOPUP_ROUNDS = 1;

/**
 * Failed subjects one slot may accumulate before the day is recorded failed
 * and the run moves on (D-116).
 */
export const FAILED_SUBJECTS_PER_SLOT = 2;

export type DayStatus = "skipped" | "passed" | "failed";

/** What one day of the range ended up as, for the summary table. */
export interface DayResult {
  dayId: string;
  status: DayStatus;
  /** Steps run, in order, e.g. ["generate", "verify", "top-up x2"]. */
  steps: string[];
  /** Valid answers per prompt position, from the latest report. */
  valid: { position: number; valid: number }[];
  /** Failing prompts with the exact follow-up command for each (D-111). */
  actions: PromptAction[];
  /**
   * Failing prompts whose redraft cap (REDRAFT_MAX_PER_PROMPT) ran out this
   * run (P2-40): the run stops redrafting them and names the manual command.
   */
  capped: PromptAction[];
  /** Why the day failed or the run stopped here; absent otherwise. */
  reason?: string;
}

export interface FillResult {
  from: string;
  days: number;
  /** The --number selector the run was given, when it was. */
  number?: number;
  results: DayResult[];
  /** Why the run stopped before the range finished; null when it did not. */
  stopped: string | null;
  /** The summary table as written to content/staging/fill-summary.md. */
  summary: string;
}

export interface FillOptions {
  provider: ModelProvider;
  /** First day of the range, YYYY-MM-DD. */
  from: string;
  /** How many consecutive days the range covers. */
  days: number;
  /** Process only day k of the range, 1-based (D-112). */
  number?: number;
  /**
   * Verifies one day: fetches its sources, runs the second model, writes the
   * sealed report and returns it. The cli wires the reader and the recheck
   * model here (the same wiring as --top-up); tests inject a fake.
   */
  verify: (day: Day) => Promise<VerifyReport>;
}

/** One day of the range: its id and its Hebbel number (from the day id). */
export interface FillDay {
  dayId: string;
  number: number;
}

/** Day 0 of the Hebbel count: 2026-12-02 is number 1 (P2-69). */
const HEBBEL_DAY_ZERO = "2026-12-01";

/**
 * The Hebbel number of a day, from its id alone (P2-69): whole days from
 * 2026-12-01, so 2026-12-02 is 1 and 2026-12-20 is 19. A resumed batch no
 * longer restarts at 1. A day before 2026-12-02 has no number.
 */
export function hebbelNumberOf(dayId: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayId)) {
    throw new ContentError(`a day id is YYYY-MM-DD, got ${dayId}`);
  }
  const ms =
    Date.parse(`${dayId}T00:00:00Z`) -
    Date.parse(`${HEBBEL_DAY_ZERO}T00:00:00Z`);
  const n = Math.round(ms / 86_400_000);
  if (!Number.isFinite(n) || n < 1) {
    throw new ContentError(
      `${dayId} has no Hebbel number: the count starts at 2026-12-02 (number 1)`,
    );
  }
  return n;
}

/**
 * The days content:fill processes (D-112): n consecutive days from --from, or
 * only day k of that range with --number k (1-based position in the window).
 * Every entry carries its Hebbel number from the day id (P2-69), not from its
 * place in the window. Validates the flags so a bad range stops before any
 * provider call.
 */
export function fillRange(
  from: string,
  days: number,
  number?: number,
): FillDay[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    throw new ContentError(`--from must be a day id (YYYY-MM-DD), got ${from}`);
  }
  if (!Number.isInteger(days) || days < 1) {
    throw new ContentError(
      `--days must be a whole number of 1 or more, got ${days}`,
    );
  }
  if (
    number !== undefined &&
    (!Number.isInteger(number) || number < 1 || number > days)
  ) {
    throw new ContentError(
      `--number must be a day of the range (1..${days}), got ${number}`,
    );
  }
  const entry = (i: number): FillDay => {
    const dayId = addDays(from, i);
    return { dayId, number: hebbelNumberOf(dayId) };
  };
  if (number !== undefined) return [entry(number - 1)];
  return Array.from({ length: days }, (_, i) => entry(i));
}

/**
 * True when a sealed report says every prompt of the day has the 12 minimum
 * of valid answers (D-112): the skip condition. The 12 minimum is never
 * lowered, so a day under it is never skipped.
 */
export function dayPasses(report: VerifyReport): boolean {
  return (
    report.passed &&
    Object.values(report.validAnswers).every((v) => v >= MIN_ANSWERS_PER_PROMPT)
  );
}

/** At most this many drop-and-reverify rounds for suspect sources (D-124). */
export const SUSPECT_ROUNDS_MAX = 3;

/** The source pages a report flagged as carrying instructions (injection_suspected). */
export function suspectUrls(report: VerifyReport): string[] {
  const urls = new Set<string>();
  for (const issue of report.issues) {
    if (issue.code !== "injection_suspected") continue;
    const m = /(https?:\/\/\S+)$/.exec(issue.message);
    if (m?.[1]) urls.add(m[1]);
  }
  return [...urls];
}

const validByPosition = (
  day: Day,
  validAnswers: Record<string, number>,
): { position: number; valid: number }[] =>
  day.prompts
    .map((p) => ({ position: p.position, valid: validAnswers[p.id] ?? 0 }))
    .sort((a, b) => a.position - b.position);

/**
 * The errors a rerun cannot fix (D-112): a permanent provider rejection (the
 * P2-20 class) and the P2-15 budget stops (the daily limit, a too-large
 * request, a second-model outage that survived the retries). They stop the
 * whole run; everything else is a day-level failure the run continues past.
 */
export function isProviderStop(e: unknown): boolean {
  return (
    e instanceof HttpError ||
    e instanceof RecheckUnavailableError ||
    e instanceof UsageDailyLimitError
  );
}

/**
 * Carries the day's partial result out of a provider stop, so the summary
 * still shows the day and the steps that did run. `providerError` is the
 * original provider error (P2-43): the run loop classifies it to decide
 * whether the limit is worth waiting out or a person is needed.
 */
export class FillStopError extends Error {
  partial: DayResult;
  providerError: unknown;
  constructor(partial: DayResult, providerError?: unknown) {
    super(partial.reason ?? "the run stopped at the provider");
    this.partial = partial;
    this.providerError = providerError;
  }
}

const failureReason = (report: VerifyReport): string =>
  report.issues
    .slice(0, 3)
    .map((i) => `[${i.code}] ${i.message}`)
    .join("; ");

/**
 * One redraft step (D-111): a new subject for one prompt slot, then the verify
 * that makes the report current again (D-114: fill never leaves a stale report
 * behind a step). Returns the new day and its fresh report.
 */
const redraftAndVerify = async (
  root: string,
  opts: FillOptions,
  dayId: string,
  position: number,
  preferProjectTopics: boolean,
): Promise<{ day: Day; report: VerifyReport }> => {
  const day = await redraftPrompt(root, {
    preferProjectTopics,
    provider: opts.provider,
    dayId,
    position,
  });
  const report = await opts.verify(day);
  return { day, report };
};

/**
 * One day of the range (D-112): generate if not staged, verify, then a repair
 * loop over the prompts under the 12 minimum — one top-up round or one redraft
 * per step, re-verifying after every step that changes the day, so the next
 * decision always works from real counts and no stale report can end the run
 * (D-114). A top-up round that gains fewer than WEAK_ROUND_MIN valid answers
 * or merges fewer than WEAK_ROUND_MIN new distinct answers triggers a redraft
 * of that prompt at once (within REDRAFT_MAX_PER_PROMPT); a prompt still under
 * HOPELESS_UNDER after its top-up rounds is redrafted too (D-111). Since
 * D-116 a redrafted subject gets one top-up round, a subject whose prompt
 * stays under HOPELESS_UNDER is marked failed and never offered again, and a
 * second failed subject in one slot fails the day. A day that still fails
 * after its budget is returned as failed and the run moves on. Provider stops
 * throw FillStopError.
 */
/**
 * One day of the range, exported for the run loop (P2-43): content:run drives
 * it day by day so it can wait out a provider limit between days and stop at
 * the first day that needs a person. The fill command itself is unchanged.
 */
export const fillOneDay = async (
  root: string,
  dayId: string,
  hebbelNumber: number,
  opts: FillOptions,
): Promise<DayResult> => {
  const d = dirs(root);
  const steps: string[] = [];
  const stagedPath = `${d.stagingDays}/${dayId}.json`;
  const reportPath = `${d.stagingReports}/${dayId}.json`;

  // The skip (D-112): a staged day whose sealed report already passes costs
  // no provider call and no source read.
  if (stagedDayIsValid(stagedPath)) {
    const staged = loadStagedDay(root, dayId);
    const report = currentReport(reportPath, staged);
    if (report !== null && dayPasses(report)) {
      return {
        dayId,
        status: "skipped",
        steps: [],
        valid: validByPosition(staged, report.validAnswers),
        actions: [],
        capped: [],
      };
    }
  }

  // Kept across the whole try so a stop or a failure still reports the last
  // verified state of the day in the summary (D-114).
  let day: Day | null = null;
  let report: VerifyReport | null = null;
  // Redrafts per prompt position, kept across the try so a stop or a failure
  // still reports which prompts hit their cap (P2-40).
  const redraftsUsed = new Map<number, number>();
  try {
    if (!stagedDayIsValid(stagedPath)) {
      await generate(root, {
        provider: opts.provider,
        from: dayId,
        days: 1,
        firstNumber: hebbelNumber,
      });
      steps.push("generate");
    }
    day = loadStagedDay(root, dayId);
    // A current report is kept (the D-103 resumable rule): re-verifying the
    // same content would burn source reads and second-model calls on nothing.
    const existing = currentReport(reportPath, day);
    if (existing === null) {
      report = await opts.verify(day);
      steps.push("verify");
    } else {
      report = existing;
    }

    // The repair loop (D-111 caps, D-114 weak-round rule, D-116 failed
    // subjects). Top-up rounds are counted per prompt position for the
    // current subject: a redraft gives the slot a new subject with its own,
    // smaller budget (FAILED_SUBJECT_TOPUP_ROUNDS). A subject whose prompt is
    // still under HOPELESS_UNDER when its rounds run out is marked failed and
    // never offered again; after FAILED_SUBJECTS_PER_SLOT failed subjects in
    // one slot the day is recorded failed and the run moves on.
    const roundsUsed = new Map<number, number>();
    let suspectRounds = 0;
    const failedCount = new Map<number, number>();
    /** Top-up rounds ever run on the slot, for the step label only. */
    const topUpTotal = new Map<number, number>();
    let twoSubjectsPosition: number | null = null;
    const redraftLeft = (position: number): boolean =>
      (redraftsUsed.get(position) ?? 0) < REDRAFT_MAX_PER_PROMPT;
    const allowanceFor = (position: number): number =>
      (redraftsUsed.get(position) ?? 0) === 0
        ? TOP_UP_MAX_ROUNDS
        : FAILED_SUBJECT_TOPUP_ROUNDS;
    /** Marks the slot's current subject failed (D-116): on the git-ignored list when it is a pool topic, always counted for the slot. */
    const markSubjectFailed = (position: number, promptId: string): void => {
      failedCount.set(position, (failedCount.get(position) ?? 0) + 1);
      const text = day?.prompts.find((p) => p.id === promptId)?.text;
      const topic = text === undefined ? null : subjectOfPrompt(text);
      if (topic !== null) recordFailedSubject(root, topic, dayId);
    };
    const redraftStep = async (
      position: number,
    ): Promise<{ day: Day; report: VerifyReport }> => {
      const count = (redraftsUsed.get(position) ?? 0) + 1;
      redraftsUsed.set(position, count);
      steps.push(`redraft p${position} x${count}`);
      const next = await redraftAndVerify(
        root,
        opts,
        dayId,
        position,
        count === REDRAFT_MAX_PER_PROMPT,
      );
      steps.push("verify");
      return next;
    };
    for (;;) {
      if (day === null || report === null) break; // both are set before the loop
      // A flagged source page is never kept as evidence (D-124): take it out of
      // the day and verify again, instead of failing the whole day on one answer.
      const suspects = suspectUrls(report);
      if (suspects.length > 0 && suspectRounds < SUSPECT_ROUNDS_MAX) {
        suspectRounds++;
        const res = dropSuspectSources(root, day, suspects);
        if (res.dropped > 0 || res.stripped > 0) {
          console.log(
            `dropped ${res.dropped} answer(s) and ${res.stripped} source(s) that cite a suspect page`,
          );
          day = res.day;
          steps.push(`drop suspect sources x${suspectRounds}`);
          report = await opts.verify(day);
          steps.push("verify");
          continue;
        }
      }
      if (report.passed) break;
      if (twoSubjectsPosition !== null) break;
      const currentDay: Day = day;
      const current: VerifyReport = report;
      const thin = currentDay.prompts.filter(
        (p) => (current.validAnswers[p.id] ?? 0) < MIN_ANSWERS_PER_PROMPT,
      );
      const target = thin.find((p) => {
        const hopeless = (current.validAnswers[p.id] ?? 0) < HOPELESS_UNDER;
        return (
          (roundsUsed.get(p.position) ?? 0) < allowanceFor(p.position) ||
          (hopeless && redraftLeft(p.position))
        );
      });
      if (target === undefined) break;
      const position = target.position;
      const valid = current.validAnswers[target.id] ?? 0;
      if ((roundsUsed.get(position) ?? 0) < allowanceFor(position)) {
        const rounds = (roundsUsed.get(position) ?? 0) + 1;
        roundsUsed.set(position, rounds);
        const label = (topUpTotal.get(position) ?? 0) + 1;
        topUpTotal.set(position, label);
        steps.push(`top-up p${position} x${label}`);
        const res = await topUpPrompt(root, {
          provider: opts.provider,
          day: currentDay,
          prompt: target,
          valid,
          loadedUrls: current.loadedPages?.[target.id] ?? [],
        });
        day = res.day;
        // Re-verify after a round that changed the day, so the weak-round
        // decision works from real counts (D-114: fill never decides on a
        // stale report). Nothing merged: the report is still current.
        if (res.merged > 0) {
          report = await opts.verify(res.day);
          steps.push("verify");
        }
        const after = report?.validAnswers[target.id] ?? valid;
        const gained = after - valid;
        // A weak round (D-114): the prompt is still under the minimum and the
        // round gained fewer than WEAK_ROUND_MIN valid answers or merged
        // fewer than WEAK_ROUND_MIN new distinct ones — a wasted round on an
        // exhausted subject. Redraft the prompt with a new subject at once
        // instead of burning the next top-up round. A subject left under the
        // hopeless bar by the weak round is marked failed too (D-116).
        if (
          after < MIN_ANSWERS_PER_PROMPT &&
          (gained < WEAK_ROUND_MIN || res.merged < WEAK_ROUND_MIN) &&
          redraftLeft(position)
        ) {
          if (after < HOPELESS_UNDER) {
            markSubjectFailed(position, target.id);
            if ((failedCount.get(position) ?? 0) >= FAILED_SUBJECTS_PER_SLOT) {
              twoSubjectsPosition = position;
              break;
            }
          }
          ({ day, report } = await redraftStep(position));
          roundsUsed.set(position, 0);
        }
        continue;
      }
      // Top-up rounds exhausted for the current subject. A prompt still under
      // HOPELESS_UNDER fails its subject (D-116): marked and never offered
      // again, then redrafted once more; a second failed subject in the slot
      // fails the day. Between HOPELESS_UNDER and the minimum the prompt is
      // left as it is (D-111).
      if (valid < HOPELESS_UNDER && redraftLeft(position)) {
        markSubjectFailed(position, target.id);
        if ((failedCount.get(position) ?? 0) >= FAILED_SUBJECTS_PER_SLOT) {
          twoSubjectsPosition = position;
          break;
        }
        ({ day, report } = await redraftStep(position));
        roundsUsed.set(position, 0);
        continue;
      }
      break;
    }

    if (day === null || report === null) {
      // Unreachable: both are assigned before the loop and never nulled.
      throw new ContentError(`fill left no verified state for ${dayId}`);
    }
    // Failed-subject memory (D-116): any subject whose prompt ended the run
    // under the hopeless bar goes on the list, so no later day is offered it.
    for (const p of day.prompts) {
      if ((report.validAnswers[p.id] ?? 0) < HOPELESS_UNDER) {
        const topic = subjectOfPrompt(p.text);
        if (topic !== null) recordFailedSubject(root, topic, dayId);
      }
    }
    const capped = cappedPrompts(day, report, redraftsUsed);
    for (const a of capped) {
      const reasons = new Map<string, number>();
      for (const issue of report.dropped) {
        if (issue.promptId === a.promptId)
          reasons.set(issue.code, (reasons.get(issue.code) ?? 0) + 1);
      }
      console.log(
        `redraft cap: ${a.promptId} (prompt ${a.position}, ${a.valid} valid) used its ${REDRAFT_MAX_PER_PROMPT} redrafts this run and still fails — fix it manually: ${a.command}`,
      );
      if (reasons.size)
        console.log(
          `rejection counts: ${a.promptId}: ${JSON.stringify(Object.fromEntries(reasons))}`,
        );
    }
    const reason =
      twoSubjectsPosition !== null
        ? `two failed subjects for prompt ${twoSubjectsPosition}: the day is recorded failed and the run moves on (D-116)`
        : report.passed
          ? undefined
          : failureReason(report);
    return {
      dayId,
      status: report.passed ? "passed" : "failed",
      steps,
      valid: validByPosition(day, report.validAnswers),
      actions: promptActions(day, report.validAnswers),
      capped,
      reason,
    };
  } catch (e) {
    const reason = e instanceof Error ? e.message : "unknown error";
    // The last verified state of the day, for the summary (D-114): the counts
    // and the follow-up commands the run already knows, even when it stops.
    const lastValid =
      day !== null && report !== null
        ? validByPosition(day, report.validAnswers)
        : [];
    const lastActions =
      day !== null && report !== null
        ? promptActions(day, report.validAnswers)
        : [];
    const lastCapped =
      day !== null && report !== null
        ? cappedPrompts(day, report, redraftsUsed)
        : [];
    if (isProviderStop(e))
      throw new FillStopError(
        {
          dayId,
          status: "failed",
          steps,
          valid: lastValid,
          actions: lastActions,
          capped: lastCapped,
          reason,
        },
        e,
      );
    // The pool-exhausted stop (P2-47): the plan step found fewer than seven
    // clear subjects and stopped before any provider call. Every remaining day
    // would stop the same way, so the run stops here with the extend-the-pool
    // message instead of failing day after day — and it never falls back to
    // drafting a duplicate.
    if (e instanceof ContentError && /extend the pool/.test(e.message))
      throw new FillStopError(
        {
          dayId,
          status: "failed",
          steps,
          valid: lastValid,
          actions: lastActions,
          capped: lastCapped,
          reason,
        },
        e,
      );
    // A day-level failure (the draft or repair budget ran out): recorded with
    // its last verified state, and the run continues with the next day
    // (D-112, D-114).
    return {
      dayId,
      status: "failed",
      steps,
      valid: lastValid,
      actions: lastActions,
      capped: lastCapped,
      reason,
    };
  }
};

/**
 * The failing prompts whose redraft cap ran out this run (P2-40): still under
 * the 12 minimum after REDRAFT_MAX_PER_PROMPT redrafts, so the run stops
 * redrafting them and the follow-up names the manual command instead. The
 * command is the manual redraft one — the run stopped redrafting, so a top-up
 * command would send the owner back to the loop that just ran out.
 */
const cappedPrompts = (
  day: Day,
  report: VerifyReport,
  redraftsUsed: ReadonlyMap<number, number>,
): PromptAction[] =>
  promptActions(day, report.validAnswers)
    .filter(
      (a) => (redraftsUsed.get(a.position) ?? 0) >= REDRAFT_MAX_PER_PROMPT,
    )
    .map((a) => ({
      ...a,
      command: `npm run content:generate -- --redraft-prompt ${day.dayId} ${a.position}`,
    }));

/** One table cell of valid-answer counts, shared with the run summary (P2-43). */
export const validCell = (
  valid: { position: number; valid: number }[],
): string =>
  valid.length === 0
    ? "—"
    : valid.map((v) => `${v.position}: ${v.valid}`).join(", ");

/**
 * The one summary table (D-112): per day the status, the steps run and the
 * valid-answer counts, then the exact follow-up command for every prompt
 * still failing. The same text goes to the console and to
 * content/staging/fill-summary.md.
 */
export function renderFillSummary(result: Omit<FillResult, "summary">): string {
  const selected =
    result.number === undefined ? "" : ` --number ${result.number}`;
  const lines = [
    "# content:fill summary",
    "",
    `Run: --from ${result.from} --days ${result.days}${selected}`,
    "",
    "| day | status | steps | valid answers per prompt |",
    "|---|---|---|---|",
  ];
  for (const r of result.results) {
    const steps =
      r.status === "skipped"
        ? "none (report already passing)"
        : r.steps.length === 0
          ? "none"
          : r.steps.join(", ");
    lines.push(
      `| ${r.dayId} | ${r.status} | ${steps} | ${validCell(r.valid)} |`,
    );
  }
  lines.push("");
  if (result.stopped !== null) {
    lines.push(
      `Stopped before the range finished: ${result.stopped}`,
      "",
      "A rerun of the same command skips the passing days and continues.",
      "",
    );
  }
  const followUps = result.results.flatMap((r) => {
    if (r.status !== "failed") return [];
    if (r.actions.length === 0) {
      return [
        `- ${r.dayId}: no per-prompt command left; see content/staging/reports/${r.dayId}.json for the issues${r.reason ? ` (${r.reason})` : ""}`,
      ];
    }
    return r.actions.map(
      (a) =>
        `- ${r.dayId} prompt ${a.position} (${a.valid} valid): ${a.command}`,
    );
  });
  lines.push(
    followUps.length === 0
      ? "Follow-up commands: none — every processed day passes."
      : ["Follow-up commands:", ...followUps].join("\n"),
  );
  // The redraft cap (P2-40): the prompts the run stopped redrafting, with the
  // manual command for each, so the cap is a clear stop and not a silent one.
  const capped = result.results.flatMap((r) =>
    r.capped.map(
      (a) =>
        `- ${a.promptId} (prompt ${a.position}, ${a.valid} valid) used its ${REDRAFT_MAX_PER_PROMPT} redrafts this run and still fails: ${a.command}`,
    ),
  );
  if (capped.length > 0) {
    lines.push(
      "",
      `Redraft cap reached (${REDRAFT_MAX_PER_PROMPT} redrafts per prompt this run):`,
      ...capped,
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * `content:fill` (D-112): the whole per-day chain for a range of days,
 * continuing past failed days, stopping only for the daily stop or a
 * permanent provider error. Never publishes: it writes staging days, staging
 * reports and the summary file, nothing else.
 */
export async function fill(
  root: string,
  opts: FillOptions,
): Promise<FillResult> {
  const range = fillRange(opts.from, opts.days, opts.number);
  const results: DayResult[] = [];
  let consecutiveFailed = 0;
  let stopped: string | null = null;
  // The budget estimate (D-116): once at the start and before each day, so
  // the owner sees the remaining tokens before they are spent.
  console.log(usageLine(root, new Date()));
  for (const entry of range) {
    console.log(usageLine(root, new Date()));
    // The 90% early stop (P2-46, an estimate): before each day, the tracked
    // usage against the early-stop mark — the fill stops with the resume time
    // instead of starting a day it cannot finish under the limit. Scoped to
    // the models the next calls go to (D-116): the generator and the recheck
    // primary; a spent fallback is contingency the per-call guard covers.
    const early = earlyStopModel(
      root,
      new Date(),
      new Set(
        useClaudeRecheck(process.env)
          ? [GENERATE_MODEL]
          : [GENERATE_MODEL, RECHECK_MODEL],
      ),
    );
    if (early !== null) {
      stopped = earlyStopReason(early);
      break;
    }
    let result: DayResult;
    try {
      result = await fillOneDay(root, entry.dayId, entry.number, opts);
    } catch (e) {
      if (e instanceof FillStopError) {
        results.push(e.partial);
        stopped = e.partial.reason ?? "the run stopped at the provider";
        break;
      }
      throw e;
    }
    results.push(result);
    if (result.status === "failed") {
      consecutiveFailed++;
      if (consecutiveFailed >= FILL_MAX_CONSECUTIVE_FAILED) {
        stopped = `${FILL_MAX_CONSECUTIVE_FAILED} consecutive days failed (the daily stop, an estimate)`;
        break;
      }
    } else {
      consecutiveFailed = 0;
    }
  }
  const summary = renderFillSummary({
    from: opts.from,
    days: opts.days,
    number: opts.number,
    results,
    stopped,
  });
  for (const line of summary.split("\n")) console.log(line);
  const d = dirs(root);
  mkdirSync(d.staging, { recursive: true });
  writeFileSync(
    insideOrThrow(d.staging, `${d.staging}/fill-summary.md`),
    summary,
  );
  return {
    from: opts.from,
    days: opts.days,
    number: opts.number,
    results,
    stopped,
    summary,
  };
}
