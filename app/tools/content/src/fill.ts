import { mkdirSync, writeFileSync } from "node:fs";
import { type Day, MIN_ANSWERS_PER_PROMPT } from "@hebbel/contracts";
import {
  addDays,
  generate,
  loadStagedDay,
  redraftPrompt,
  stagedDayIsValid,
  topUp,
} from "./generate.ts";
import { ContentError, dirs, insideOrThrow } from "./paths.ts";
import { HttpError, type ModelProvider } from "./provider.ts";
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

/** One day of the range: its id and its Hebbel number (1-based in the range). */
export interface FillDay {
  dayId: string;
  number: number;
}

/**
 * The days content:fill processes (D-112): n consecutive days from --from, or
 * only day k of that range with --number k (1-based). Validates the flags so
 * a bad range stops before any provider call.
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
  if (number !== undefined)
    return [{ dayId: addDays(from, number - 1), number }];
  return Array.from({ length: days }, (_, i) => ({
    dayId: addDays(from, i),
    number: i + 1,
  }));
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
  return e instanceof HttpError || e instanceof RecheckUnavailableError;
}

/**
 * Carries the day's partial result out of a provider stop, so the summary
 * still shows the day and the steps that did run.
 */
export class FillStopError extends Error {
  partial: DayResult;
  constructor(partial: DayResult) {
    super(partial.reason ?? "the run stopped at the provider");
    this.partial = partial;
  }
}

const failureReason = (report: VerifyReport): string =>
  report.issues
    .slice(0, 3)
    .map((i) => `[${i.code}] ${i.message}`)
    .join("; ");

/**
 * One day of the range (D-112): generate if not staged, verify, top-up (up to
 * the D-111 caps) for prompts under the 12 minimum, redraft single prompts
 * still under 6 valid (up to REDRAFT_MAX_PER_PROMPT each), re-verifying after
 * every step that changes the day. All steps are the existing functions; a
 * day that still fails after its budget is returned as failed and the run
 * moves on. Provider stops throw FillStopError.
 */
const fillOneDay = async (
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
      };
    }
  }

  let day: Day;
  let report: VerifyReport;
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

    // Top-up phase (D-111 machinery): rounds for the prompts under 12. The
    // existing topUp re-verifies after each round and caps itself.
    const thin = day.prompts.some(
      (p) => (report.validAnswers[p.id] ?? 0) < MIN_ANSWERS_PER_PROMPT,
    );
    if (!report.passed && thin) {
      const res = await topUp(root, {
        provider: opts.provider,
        dayId,
        verify: opts.verify,
      });
      day = res.day;
      report = res.report;
      steps.push(`top-up x${res.rounds}`);
    }

    // Redraft phase (D-111 rule, D-112 budget): single prompts still under 6
    // valid answers get a new subject, up to REDRAFT_MAX_PER_PROMPT each, with
    // a verify after every redraft.
    const redrafted = new Map<number, number>();
    while (!report.passed) {
      const candidate = day.prompts
        .filter((p) => (report.validAnswers[p.id] ?? 0) < HOPELESS_UNDER)
        .find((p) => (redrafted.get(p.position) ?? 0) < REDRAFT_MAX_PER_PROMPT);
      if (candidate === undefined) break;
      const count = (redrafted.get(candidate.position) ?? 0) + 1;
      redrafted.set(candidate.position, count);
      day = await redraftPrompt(root, {
        provider: opts.provider,
        dayId,
        position: candidate.position,
      });
      steps.push(`redraft p${candidate.position} x${count}`);
      report = await opts.verify(day);
      steps.push("verify");
    }
  } catch (e) {
    const reason = e instanceof Error ? e.message : "unknown error";
    if (isProviderStop(e))
      throw new FillStopError({
        dayId,
        status: "failed",
        steps,
        valid: [],
        actions: [],
        reason,
      });
    // A day-level failure (the draft or repair budget ran out): recorded, and
    // the run continues with the next day (D-112).
    return { dayId, status: "failed", steps, valid: [], actions: [], reason };
  }

  return {
    dayId,
    status: report.passed ? "passed" : "failed",
    steps,
    valid: validByPosition(day, report.validAnswers),
    actions: promptActions(day, report.validAnswers),
    reason: report.passed ? undefined : failureReason(report),
  };
};

const validCell = (valid: { position: number; valid: number }[]): string =>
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
  for (const entry of range) {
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
