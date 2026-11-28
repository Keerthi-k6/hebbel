import {
  type JudgeChain,
  JudgeOutputSchema,
  type JudgeProvider,
  type JudgeRequest,
  type JudgeResult,
} from "@hebbel/contracts";

export interface JudgeChainOptions {
  providers: readonly JudgeProvider[];
  /** ADR-006 working value: 2.5 s. */
  perProviderTimeoutMs?: number;
  /** ADR-006 working value: 4 s for the whole chain. */
  totalTimeoutMs?: number;
}

type ChainReply = Awaited<ReturnType<JudgeChain["judge"]>>;

const dedupeKey = (r: JudgeRequest): string =>
  JSON.stringify([
    r.promptVersion,
    r.promptText,
    r.category,
    r.accepted.map((a) => [a.display, a.tier]),
    r.answer,
  ]);

/**
 * Tries providers in order. A timeout, a rate limit, invalid output, a thrown error or an
 * unavailable provider are all failures and move on to the next. The first valid result wins.
 * Identical concurrent requests share one run.
 */
export function createJudgeChain(opts: JudgeChainOptions): JudgeChain {
  const perMs = opts.perProviderTimeoutMs ?? 2500;
  const totalMs = opts.totalTimeoutMs ?? 4000;
  const inflight = new Map<string, Promise<ChainReply>>();

  async function callOne(
    provider: JudgeProvider,
    request: JudgeRequest,
    budgetMs: number,
  ): Promise<JudgeResult> {
    const started = Date.now();
    const ctl = new AbortController();
    const base = { provider: provider.name, model: provider.model };
    const failed = (failure: Extract<JudgeResult, { ok: false }>["failure"]) =>
      ({
        ok: false,
        failure,
        ...base,
        latencyMs: Math.max(0, Date.now() - started),
      }) satisfies JudgeResult;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<JudgeResult>((resolve) => {
      timer = setTimeout(
        () => {
          ctl.abort();
          resolve(failed({ kind: "timeout" }));
        },
        Math.max(0, Math.min(perMs, budgetMs)),
      );
    });
    try {
      const raced = await Promise.race([
        provider.judge(request, ctl.signal),
        timeout,
      ]);
      if (!raced.ok) return raced;
      const parsed = JudgeOutputSchema.safeParse(raced.output);
      if (!parsed.success) {
        return failed({
          kind: "invalid_output",
          detail: parsed.error.issues[0]?.message ?? "schema mismatch",
        });
      }
      return { ...raced, output: parsed.data };
    } catch (e) {
      return failed({
        kind: "unavailable",
        detail: e instanceof Error ? e.message.slice(0, 200) : "threw",
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function run(request: JudgeRequest): Promise<ChainReply> {
    const started = Date.now();
    const attempts: JudgeResult[] = [];
    for (const provider of opts.providers) {
      const left = totalMs - (Date.now() - started);
      if (left <= 0) break;
      const result = await callOne(provider, request, left);
      attempts.push(result);
      if (result.ok) return { final: result, attempts };
    }
    return { final: null, attempts };
  }

  return {
    judge(request) {
      const key = dedupeKey(request);
      const existing = inflight.get(key);
      if (existing) return existing;
      const p = run(request).finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
  };
}
