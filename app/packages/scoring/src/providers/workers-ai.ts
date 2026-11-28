import type {
  JudgeProvider,
  JudgeRequest,
  JudgeResult,
} from "@hebbel/contracts";
import { buildJudgePrompt } from "../judge/prompt";
import { isAbortError, parseJudgeReply } from "./groq-parse";

/** The slice of the Cloudflare `AI` binding this adapter uses. */
export interface WorkersAiBinding {
  run(
    model: string,
    inputs: {
      messages: { role: "system" | "user"; content: string }[];
      response_format?: { type: "json_object" };
    },
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
}

export interface WorkersAiOptions {
  /** The `AI` binding. Absent in Phase 1. */
  ai?: WorkersAiBinding | null;
  model: string;
}

/** Returns null when the binding is absent, so the chain config can skip it cleanly. */
export function createWorkersAiProvider(
  opts: WorkersAiOptions,
): JudgeProvider | null {
  const ai = opts.ai;
  if (!ai) return null;
  return {
    name: "workersAi",
    model: opts.model,
    async judge(
      request: JudgeRequest,
      signal: AbortSignal,
    ): Promise<JudgeResult> {
      const started = Date.now();
      const base = { provider: "workersAi", model: opts.model };
      const fail = (
        failure: Extract<JudgeResult, { ok: false }>["failure"],
      ): JudgeResult => ({
        ok: false,
        failure,
        ...base,
        latencyMs: Math.max(0, Date.now() - started),
      });
      const prompt = buildJudgePrompt(request);
      let out: unknown;
      try {
        out = await ai.run(
          opts.model,
          {
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
            response_format: { type: "json_object" },
          },
          { signal },
        );
      } catch (e) {
        if (isAbortError(e) || signal.aborted) return fail({ kind: "timeout" });
        const msg = e instanceof Error ? e.message : "";
        if (/\b429\b|rate.?limit/i.test(msg))
          return fail({ kind: "rate_limited" });
        return fail({ kind: "unavailable", detail: "binding error" });
      }
      const reply = (out as { response?: unknown } | null)?.response;
      if (reply === undefined || reply === null) {
        return fail({ kind: "invalid_output", detail: "no response field" });
      }
      const parsed = parseJudgeReply(reply);
      if (!parsed.ok) return fail(parsed.failure);
      return {
        ok: true,
        output: parsed.output,
        ...base,
        latencyMs: Math.max(0, Date.now() - started),
      };
    },
  };
}
