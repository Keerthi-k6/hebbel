import type { JudgeProvider } from "@hebbel/contracts";
import {
  type CachedScore,
  type GoldenCase,
  type JudgeChain,
  type JudgeResult,
  type ScoreOutcome,
  type ScoringDeps,
  TIERS,
} from "@hebbel/contracts";
import {
  createJudgeChain,
  DEFAULT_POLICY_CONFIG,
  normalise,
  scoreAnswer,
} from "@hebbel/scoring";
import { buildPrompt } from "./golden";

export interface CaseRecord {
  judged: boolean;
  /** Time of the judge call itself, after the throttle wait. Null when the judge was not used. */
  latencyMs: number | null;
  /** Attempts that failed (timeout, rate limit, bad output, unavailable), across the chain. */
  infraFailures: number;
  retried: boolean;
  tokens: { input: number; output: number } | null;
}

export interface CaseResult {
  case: GoldenCase;
  outcome: ScoreOutcome;
  record: CaseRecord;
}

export interface RunOptions {
  providers: readonly JudgeProvider[];
  /** Minimum gap between judge calls, in ms. */
  throttleMs?: number;
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
  /** Called after each case, for progress output. Never receives the answer text. */
  onCase?: (index: number, total: number, id: string) => void;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const MAX_RETRY_WAIT_MS = 30_000;

const isRateLimited = (r: JudgeResult) =>
  !r.ok && r.failure.kind === "rate_limited";

/**
 * Wraps the real chain: throttles, retries one rate-limited call once, and records what
 * happened for the case in flight. Latency is measured after the throttle wait.
 */
function instrument(
  chain: JudgeChain,
  opts: RunOptions,
  current: { rec: CaseRecord },
): JudgeChain {
  const sleep = opts.sleep ?? defaultSleep;
  const clock = opts.clock ?? Date.now;
  const gap = opts.throttleMs ?? 0;
  let lastCallEnd = Number.NEGATIVE_INFINITY;
  return {
    async judge(request) {
      const rec = current.rec;
      rec.judged = true;
      let reply: Awaited<ReturnType<JudgeChain["judge"]>>;
      let tries = 0;
      for (;;) {
        const wait = lastCallEnd + gap - clock();
        if (wait > 0) await sleep(wait);
        const started = clock();
        reply = await chain.judge(request);
        lastCallEnd = clock();
        rec.latencyMs = lastCallEnd - started;
        rec.infraFailures += reply.attempts.filter((a) => !a.ok).length;
        const last = reply.attempts[reply.attempts.length - 1];
        if (reply.final || tries >= 1 || !last || !isRateLimited(last)) break;
        tries += 1;
        rec.retried = true;
        const after =
          last && !last.ok && last.failure.kind === "rate_limited"
            ? (last.failure.retryAfterSec ?? 2) * 1000
            : 2000;
        await sleep(Math.min(after, MAX_RETRY_WAIT_MS));
      }
      const t = reply.final?.tokens;
      if (t) {
        rec.tokens = {
          input: (rec.tokens?.input ?? 0) + t.input,
          output: (rec.tokens?.output ?? 0) + t.output,
        };
      }
      return reply;
    },
  };
}

const newRecord = (): CaseRecord => ({
  judged: false,
  latencyMs: null,
  infraFailures: 0,
  retried: false,
  tokens: null,
});

/** Runs every case through the real `scoreAnswer`. Cache always misses, bank is empty. */
export async function runCases(
  cases: readonly GoldenCase[],
  opts: RunOptions,
): Promise<CaseResult[]> {
  const current = { rec: newRecord() };
  const chain = instrument(
    createJudgeChain({ providers: opts.providers }),
    opts,
    current,
  );
  const deps: ScoringDeps = {
    normalise,
    cache: {
      get: async () => null,
      put: async (_p: string, _n: string, _v: CachedScore) => {},
    },
    bank: { get: async () => null },
    judge: chain,
    budget: { tryConsume: async () => true },
    policy: DEFAULT_POLICY_CONFIG,
    now: () => new Date("2026-11-28T10:00:00.000Z"),
  };
  const results: CaseResult[] = [];
  for (const [i, c] of cases.entries()) {
    current.rec = newRecord();
    const outcome = await scoreAnswer(
      { prompt: buildPrompt(c), rawAnswer: c.answer },
      deps,
    );
    results.push({ case: c, outcome, record: current.rec });
    opts.onCase?.(i + 1, cases.length, c.id);
  }
  return results;
}

export const tierIndex = (t: keyof typeof TIERS) => TIERS[t].index;
