import { mkdirSync, writeFileSync } from "node:fs";
import type { Day } from "@hebbel/contracts";
import { useClaudeRecheck } from "./claude-recheck.ts";
import {
  type DayResult,
  FillStopError,
  fillOneDay,
  fillRange,
  REDRAFT_MAX_PER_PROMPT,
  validCell,
} from "./fill.ts";
import { loadStagedDay, stagedDayIsValid } from "./generate.ts";
import {
  findGuideExampleClash,
  type GuideExampleClash,
} from "./guide-examples.ts";
import { dirs, insideOrThrow } from "./paths.ts";
import {
  DailyLimitError,
  GENERATE_MODEL,
  HttpError,
  type ModelProvider,
  RECHECK_MODEL,
  RequestTooLargeError,
  secsLabel,
} from "./provider.ts";
import {
  type EarlyStopInfo,
  earlyStopModel,
  earlyStopNextStep,
  earlyStopReason,
  nextUtcMidnight,
  UsageDailyLimitError,
  usageLine,
} from "./usage.ts";
import { RecheckUnavailableError, type VerifyReport } from "./verify.ts";

/**
 * content:run (P2-43): one command that loops the fill over a range of days
 * and waits out the provider limits itself. It never publishes — the owner
 * still approves and publishes each day by hand. When a day needs a person
 * (the redraft cap, a guide clash, a day failing after its budget) the whole
 * run stops with one clear next step, not a wall of per-prompt noise.
 */

/**
 * The cap on total provider-limit waits in one run (an estimate): the run
 * sleeps out a limit at most this many times, so it cannot loop forever.
 * Twenty waits cover a day with several per-minute resets and one daily
 * reset; past that the run stops and asks for a rerun.
 */
export const RUN_MAX_WAITS = 20;

/**
 * The cap on waits for the daily limit in one run (an estimate): a daily
 * reset that does not clear at its own estimate is a provider-side surprise,
 * so after two waits the run stops instead of sleeping for days.
 */
export const RUN_MAX_DAILY_WAITS = 2;

/**
 * The wait when the provider gave no resume estimate (an estimate): one
 * per-minute window, so the re-probe lands in a fresh window.
 */
export const RUN_MINUTE_WAIT_MS = 60_000;

/** A provider limit the run can wait out, with the provider's resume estimate. */
export interface LimitStop {
  /** daily: the reset is the next UTC midnight or later; per-minute: minutes. */
  kind: "daily" | "per-minute";
  /** The provider's resume estimate as epoch ms; null when it gave none. */
  resumeAtMs: number | null;
  /** What the status line names the limit after. */
  label: string;
}

/**
 * Classifies a provider stop (P2-43): a limit worth waiting out returns a
 * LimitStop; anything a rerun cannot fix (a permanent rejection, a request
 * too large for the model's window) returns null, so the run stops and asks
 * for a person. The RecheckUnavailableError message is our own text from
 * verify.ts: a daily reset is worth waiting for, the too-large class is not.
 */
export const classifyProviderStop = (
  e: unknown,
  nowMs: number,
): LimitStop | null => {
  if (e instanceof UsageDailyLimitError) {
    const at = Date.parse(e.resumeAt);
    return {
      kind: "daily",
      resumeAtMs: Number.isNaN(at) ? null : at,
      label: `the daily ${e.unit === "requests" ? "request" : "token"} limit for ${e.model} (tracked locally, an estimate)`,
    };
  }
  if (e instanceof DailyLimitError) {
    return {
      kind: "daily",
      resumeAtMs: e.retryAfterMs === null ? null : nowMs + e.retryAfterMs,
      label: "the provider's daily limit (Groq)",
    };
  }
  if (e instanceof RecheckUnavailableError) {
    if (e.resumeAt !== null) {
      const at = Date.parse(e.resumeAt);
      return {
        kind: "per-minute",
        resumeAtMs: Number.isNaN(at) ? null : at,
        label: "the second-model check's limit at the provider (Groq)",
      };
    }
    if (e.message.includes("daily reset")) {
      return {
        kind: "daily",
        resumeAtMs: null,
        label: "the second-model check's daily limit at the provider (Groq)",
      };
    }
    return null;
  }
  // A too-large request is permanent (D-104): no wait makes one request
  // smaller, so it is a person stop even though its status is 429.
  if (
    e instanceof HttpError &&
    e.status === 429 &&
    !e.tooLarge &&
    !(e instanceof RequestTooLargeError)
  ) {
    return {
      kind: "per-minute",
      resumeAtMs: e.retryAfterMs === null ? null : nowMs + e.retryAfterMs,
      label: "the provider's per-minute limit (Groq)",
    };
  }
  return null;
};

const DAY_MS = 24 * 3_600_000;

/**
 * How long to wait before the re-probe (P2-43): the provider's estimate when
 * it is still ahead of the clock, else the fallback — the next UTC midnight
 * for a daily limit, one per-minute window for a per-minute one.
 */
export const waitMsFor = (stop: LimitStop, nowMs: number): number => {
  // A resume time already in the past is never waited for (P2-53), and a
  // daily wait never runs past one UTC day: a reset that far out has
  // already happened by then.
  if (stop.resumeAtMs !== null && stop.resumeAtMs > nowMs)
    return stop.kind === "daily"
      ? Math.min(stop.resumeAtMs - nowMs, DAY_MS)
      : stop.resumeAtMs - nowMs;
  return stop.kind === "daily"
    ? nextUtcMidnight(new Date(nowMs)).getTime() - nowMs
    : RUN_MINUTE_WAIT_MS;
};

const waitStatusLine = (
  stop: LimitStop,
  waitMs: number,
  waits: number,
  nowMs: number,
): string => {
  const estimate =
    stop.resumeAtMs !== null
      ? "the provider's resume estimate"
      : "an estimate; the provider gave no resume time";
  const target =
    stop.kind === "daily"
      ? `until ${new Date(nowMs + waitMs).toISOString()}`
      : `for ${secsLabel(waitMs)}`;
  return `${stop.label}: the run waits ${target} (${estimate}), then re-probes and retries (wait ${waits} of ${RUN_MAX_WAITS}).`;
};

/** The probe's prompt: a tiny reply, so a probe costs almost nothing. */
export const PROBE_SYSTEM =
  'You are a connectivity probe. Reply with the JSON object {"ok":true} and nothing else.';
const PROBE_USER = "probe";

/**
 * The default re-probe (P2-43): one tiny call on the recheck model through
 * the run's own provider, so the probe is paced and counted like any call.
 * Still limited (the daily pre-call stop or a 429) returns false; any other
 * failure is not a limit, so it reports cleared and lets the fill surface
 * the real error.
 */
export const limitProbe =
  (provider: ModelProvider): (() => Promise<boolean>) =>
  async () => {
    try {
      await provider.complete({
        task: "recheck",
        system: PROBE_SYSTEM,
        user: PROBE_USER,
      });
      return true;
    } catch (e) {
      if (e instanceof UsageDailyLimitError) return false;
      if (e instanceof HttpError && e.status === 429) return false;
      return true;
    }
  };

export interface RunOptions {
  provider: ModelProvider;
  /** First day of the range, YYYY-MM-DD. */
  from: string;
  /** How many consecutive days the range covers. */
  days: number;
  /**
   * Verifies one day; the same wiring as content:fill. Tests inject a fake.
   */
  verify: (day: Day) => Promise<VerifyReport>;
  /** True when the provider limit has cleared. Defaults to limitProbe. */
  probe?: () => Promise<boolean>;
  /** Injectable clock for tests, ms since the epoch. */
  now?: () => number;
  /** Injectable sleep for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RunResult {
  from: string;
  days: number;
  results: DayResult[];
  /** Why the run stopped before the range finished; null when it did not. */
  stopped: string | null;
  /** The one clear next step for a person stop; null when none was needed. */
  nextStep: string | null;
  /** How many provider-limit waits the run made. */
  waits: number;
  /** The summary as written to content/staging/run-summary.md. */
  summary: string;
}

/** The wait counters, shared across the days of one run. */
interface WaitState {
  waits: number;
  dailyWaits: number;
}

type DayOutcome =
  | { kind: "day"; result: DayResult }
  | {
      kind: "person";
      partial: DayResult;
      reason: string;
      nextStep: string;
    }
  | { kind: "cap"; partial: DayResult; reason: string; nextStep: string };

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Waits out one provider limit (P2-43): sleeps until the estimate, re-probes,
 * and repeats until the probe says the limit cleared or a cap ran out. True
 * when the limit cleared; false when the run should stop. Before each
 * wait-retry cycle the tracked usage is checked against the early-stop mark
 * (P2-46): once it crosses, waiting cannot finish the day under the limit, so
 * the cycle returns the early stop instead of spending waits on it.
 */
const waitOutLimit = async (
  stop: LimitStop,
  state: WaitState,
  probe: () => Promise<boolean>,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
  earlyStop: () => EarlyStopInfo | null,
): Promise<{ cleared: boolean; early: EarlyStopInfo | null }> => {
  for (;;) {
    const early = earlyStop();
    if (early !== null) return { cleared: false, early };
    if (
      state.waits >= RUN_MAX_WAITS ||
      (stop.kind === "daily" && state.dailyWaits >= RUN_MAX_DAILY_WAITS)
    )
      return { cleared: false, early: null };
    state.waits += 1;
    if (stop.kind === "daily") state.dailyWaits += 1;
    const nowMs = now();
    const waitMs = waitMsFor(stop, nowMs);
    console.log(waitStatusLine(stop, waitMs, state.waits, nowMs));
    await sleep(waitMs);
    if (await probe()) return { cleared: true, early: null };
  }
};

/**
 * The models this run's next calls go to (D-116): the generator and the
 * recheck primary. The early-stop sweep is scoped to these, so a spent
 * fallback behind a fresh primary does not stop the run before its first
 * call. A fallback is contingency, reached only on a permanent provider
 * rejection of the primary; if one is ever reached while its quota is spent,
 * the per-call limit guard stops that call honestly with the resume time.
 */
const modelsInUse = (): ReadonlySet<string> =>
  new Set(
    useClaudeRecheck(process.env)
      ? [GENERATE_MODEL]
      : [GENERATE_MODEL, RECHECK_MODEL],
  );

/**
 * One day of the range (P2-43): runs the fill chain for the day, waiting out
 * provider limits between attempts and stopping the run when a person is
 * needed. The fill chain itself is unchanged.
 */
const attemptDay = async (
  root: string,
  dayId: string,
  hebbelNumber: number,
  opts: RunOptions,
  probe: () => Promise<boolean>,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
  state: WaitState,
): Promise<DayOutcome> => {
  for (;;) {
    let pending: { stop: LimitStop; partial: DayResult } | null = null;
    try {
      return {
        kind: "day",
        result: await fillOneDay(root, dayId, hebbelNumber, {
          provider: opts.provider,
          from: opts.from,
          days: opts.days,
          verify: opts.verify,
        }),
      };
    } catch (e) {
      if (!(e instanceof FillStopError)) throw e;
      const stop = classifyProviderStop(e.providerError, now());
      if (stop === null) {
        return {
          kind: "person",
          partial: e.partial,
          reason: e.partial.reason ?? "the run stopped at the provider",
          nextStep:
            e.providerError instanceof Error
              ? e.providerError.message
              : "see the run summary",
        };
      }
      pending = { stop, partial: e.partial };
    }
    const hit = pending;
    if (hit === null)
      throw new Error("unreachable: a provider stop always sets pending");
    const waited = await waitOutLimit(hit.stop, state, probe, now, sleep, () =>
      earlyStopModel(root, new Date(now()), modelsInUse()),
    );
    if (waited.cleared) continue;
    if (waited.early !== null) {
      // The 90% early stop (P2-46): the tracked usage crossed the mark while
      // the day was running, so the run stops with the resume time instead of
      // waiting out a limit it cannot finish under.
      return {
        kind: "cap",
        partial: hit.partial,
        reason: earlyStopReason(waited.early),
        nextStep: earlyStopNextStep(waited.early.resumeAt),
      };
    }
    return {
      kind: "cap",
      partial: hit.partial,
      reason:
        hit.stop.kind === "daily"
          ? `the daily limit did not clear after ${RUN_MAX_DAILY_WAITS} waits at the estimated resets`
          : `the provider limit did not clear after ${RUN_MAX_WAITS} waits`,
      nextStep:
        "rerun the same command later — it skips the passing days and continues",
    };
  }
};

/** The staged day's first guide-example clash, or null (D-071). */
const clashIn = (
  root: string,
  dayId: string,
): { day: Day; clash: GuideExampleClash } | null => {
  const path = `${dirs(root).stagingDays}/${dayId}.json`;
  if (!stagedDayIsValid(path)) return null;
  const day = loadStagedDay(root, dayId);
  const clash = findGuideExampleClash(day)[0];
  return clash === undefined ? null : { day, clash };
};

const guideStop = (
  day: Day,
  clash: GuideExampleClash,
): { reason: string; nextStep: string } => {
  const position =
    day.prompts.find((p) => p.id === clash.promptId)?.position ?? 0;
  return {
    reason: `day ${day.dayId} accepts "${clash.form}" (prompt ${position}), which the guide example panel names (D-071); publish would refuse it`,
    nextStep: `decide: rerun \`npm run content:generate -- --redraft-prompt ${day.dayId} ${position}\` for a new subject, or change the guide example words first`,
  };
};

/**
 * The one clear next step for a day that failed after its budget (P2-43):
 * the redraft command when the cap ran out, the follow-up command for the
 * first failing prompt, else the decision to read the report.
 */
const failedStop = (r: DayResult): { reason: string; nextStep: string } => {
  const capped = r.capped[0];
  if (capped !== undefined) {
    const more =
      r.capped.length > 1
        ? ` (${r.capped.length} prompts hit the cap; the summary lists them)`
        : "";
    return {
      reason: `day ${r.dayId} still fails: prompt ${capped.position} used its ${REDRAFT_MAX_PER_PROMPT} redrafts this run and still has ${capped.valid} valid answers${more}`,
      nextStep: `${capped.command}, then rerun this command — it skips the passing days`,
    };
  }
  const action = r.actions[0];
  if (action !== undefined) {
    return {
      reason: `day ${r.dayId} still fails after its full repair budget (prompt ${action.position} has ${action.valid} valid answers)`,
      nextStep: `${action.command}, then rerun this command — it skips the passing days`,
    };
  }
  return {
    reason: `day ${r.dayId} still fails after its full repair budget`,
    nextStep: `open content/staging/reports/${r.dayId}.json, decide what to change, then rerun this command`,
  };
};

/**
 * The one summary table for the run (P2-43): per day the status, the steps
 * run and the valid-answer counts, then the waits and the one next step.
 * The same text goes to the console and to content/staging/run-summary.md.
 */
export function renderRunSummary(result: Omit<RunResult, "summary">): string {
  const lines = [
    "# content:run summary",
    "",
    `Run: --from ${result.from} --days ${result.days}`,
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
  if (result.waits > 0) {
    lines.push(
      `Provider waits: ${result.waits} of ${RUN_MAX_WAITS} (the run slept out the provider limits and continued).`,
      "",
    );
  }
  if (result.stopped !== null) {
    lines.push(`Stopped before the range finished: ${result.stopped}`);
    if (result.nextStep !== null)
      lines.push("", `Next step: ${result.nextStep}`);
    lines.push(
      "",
      "A rerun of the same command skips the passing days and continues.",
      "",
    );
  } else {
    lines.push("Range finished.", "");
  }
  return `${lines.join("\n")}\n`;
}

/**
 * `content:run` (P2-43): the fill loop for a range of days that waits out the
 * provider limits itself and stops with one clear next step when a day needs
 * a person. Never publishes: it writes staging days, staging reports and the
 * summary file, nothing else.
 */
export async function run(root: string, opts: RunOptions): Promise<RunResult> {
  const range = fillRange(opts.from, opts.days);
  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? defaultSleep;
  const probe = opts.probe ?? limitProbe(opts.provider);
  const state: WaitState = { waits: 0, dailyWaits: 0 };
  const results: DayResult[] = [];
  let stopped: string | null = null;
  let nextStep: string | null = null;

  console.log(usageLine(root, new Date()));
  for (const entry of range) {
    console.log(usageLine(root, new Date()));
    // The 90% early stop (P2-46, an estimate): before each day, the tracked
    // usage against the early-stop mark — the run stops with the resume time
    // instead of starting a day it cannot finish under the limit. Scoped to
    // the models this run can call (D-116).
    const budgetStop = earlyStopModel(root, new Date(now()), modelsInUse());
    if (budgetStop !== null) {
      stopped = earlyStopReason(budgetStop);
      nextStep = earlyStopNextStep(budgetStop.resumeAt);
      break;
    }
    // A guide clash on an already-staged day stops before any token is spent
    // on a day publish would refuse anyway (D-071).
    const early = clashIn(root, entry.dayId);
    if (early !== null) {
      const s = guideStop(early.day, early.clash);
      stopped = s.reason;
      nextStep = s.nextStep;
      break;
    }
    const outcome = await attemptDay(
      root,
      entry.dayId,
      entry.number,
      opts,
      probe,
      now,
      sleep,
      state,
    );
    if (outcome.kind !== "day") {
      results.push(outcome.partial);
      stopped = outcome.reason;
      nextStep = outcome.nextStep;
      break;
    }
    results.push(outcome.result);
    const r = outcome.result;
    console.log(
      `day ${r.dayId}: ${r.status}${r.steps.length > 0 ? ` (${r.steps.join(", ")})` : ""}`,
    );
    if (r.status === "failed") {
      const s = failedStop(r);
      stopped = s.reason;
      nextStep = s.nextStep;
      break;
    }
    // A freshly generated or repaired day can carry a guide clash the staged
    // check did not see (D-071).
    const late = clashIn(root, entry.dayId);
    if (late !== null) {
      const s = guideStop(late.day, late.clash);
      stopped = s.reason;
      nextStep = s.nextStep;
      break;
    }
  }
  const summary = renderRunSummary({
    from: opts.from,
    days: opts.days,
    results,
    stopped,
    nextStep,
    waits: state.waits,
  });
  for (const line of summary.split("\n")) console.log(line);
  const d = dirs(root);
  mkdirSync(d.staging, { recursive: true });
  writeFileSync(
    insideOrThrow(d.staging, `${d.staging}/run-summary.md`),
    summary,
  );
  return {
    from: opts.from,
    days: opts.days,
    results,
    stopped,
    nextStep,
    waits: state.waits,
    summary,
  };
}
