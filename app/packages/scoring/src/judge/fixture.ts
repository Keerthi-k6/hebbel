import type {
  JudgeFailure,
  JudgeOutput,
  JudgeProvider,
  JudgeRequest,
  JudgeResult,
} from "@hebbel/contracts";

export type FixtureEntry = JudgeOutput | { failure: JudgeFailure };

export interface FixtureOptions {
  /** Scripted replies keyed by the normalised answer. */
  script: Record<string, FixtureEntry>;
  /** Used for an answer that is not in the script. Default: an `unavailable` failure. */
  fallback?: FixtureEntry;
  model?: string;
  /** Wait this long (ms) before replying. Stops early when the signal aborts. */
  delayMs?: number;
}

export interface FixtureProvider extends JudgeProvider {
  readonly calls: JudgeRequest[];
}

const isFailure = (e: FixtureEntry): e is { failure: JudgeFailure } =>
  "failure" in e;

/** Scripted provider for tests and offline work. */
export function createFixtureProvider(opts: FixtureOptions): FixtureProvider {
  const model = opts.model ?? "fixture-v1";
  const calls: JudgeRequest[] = [];
  return {
    name: "fixture",
    model,
    calls,
    async judge(request, signal): Promise<JudgeResult> {
      calls.push(request);
      const started = Date.now();
      if (opts.delayMs && opts.delayMs > 0) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, opts.delayMs);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
      }
      const base = { provider: "fixture" as const, model };
      const latencyMs = Math.max(0, Date.now() - started);
      if (signal.aborted) {
        return { ok: false, failure: { kind: "timeout" }, ...base, latencyMs };
      }
      const entry = Object.hasOwn(opts.script, request.answer)
        ? opts.script[request.answer]
        : opts.fallback;
      if (!entry) {
        return {
          ok: false,
          failure: {
            kind: "unavailable",
            detail: "no fixture for this answer",
          },
          ...base,
          latencyMs,
        };
      }
      if (isFailure(entry)) {
        return { ok: false, failure: entry.failure, ...base, latencyMs };
      }
      return { ok: true, output: entry, ...base, latencyMs };
    },
  };
}
