import type {
  JudgeProvider,
  JudgeRequest,
  JudgeResult,
} from "@hebbel/contracts";
import { buildJudgePrompt } from "../judge/prompt";
import { isAbortError, parseJudgeReply, parseRetryAfter } from "./groq-parse";

export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export interface GroqOptions {
  /** Passed in by the caller from its environment. Never logged, never put in an error. */
  apiKey: string;
  model: string;
  fetch?: typeof fetch;
  url?: string;
}

/** Groq chat completions adapter (OpenAI-compatible, JSON mode). */
export function createGroqProvider(opts: GroqOptions): JudgeProvider {
  const doFetch = opts.fetch ?? fetch;
  const url = opts.url ?? GROQ_CHAT_URL;
  return {
    name: "groq",
    model: opts.model,
    async judge(
      request: JudgeRequest,
      signal: AbortSignal,
    ): Promise<JudgeResult> {
      const started = Date.now();
      const base = { provider: "groq", model: opts.model };
      const fail = (
        failure: Extract<JudgeResult, { ok: false }>["failure"],
      ): JudgeResult => ({
        ok: false,
        failure,
        ...base,
        latencyMs: Math.max(0, Date.now() - started),
      });
      const prompt = buildJudgePrompt(request);
      let res: Response;
      try {
        res = await doFetch(url, {
          method: "POST",
          signal,
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${opts.apiKey}`,
          },
          body: JSON.stringify({
            model: opts.model,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.system },
              { role: "user", content: prompt.user },
            ],
          }),
        });
      } catch (e) {
        // Fixed text only: the thrown error may echo request details.
        if (isAbortError(e) || signal.aborted) return fail({ kind: "timeout" });
        return fail({ kind: "unavailable", detail: "network error" });
      }
      if (res.status === 429) {
        const retryAfterSec = parseRetryAfter(res.headers.get("retry-after"));
        return fail(
          retryAfterSec === undefined
            ? { kind: "rate_limited" }
            : { kind: "rate_limited", retryAfterSec },
        );
      }
      if (!res.ok)
        return fail({ kind: "unavailable", detail: `http ${res.status}` });
      let body: unknown;
      try {
        body = await res.json();
      } catch (e) {
        if (isAbortError(e) || signal.aborted) return fail({ kind: "timeout" });
        return fail({ kind: "invalid_output", detail: "response is not JSON" });
      }
      const b = body as {
        choices?: { message?: { content?: unknown } }[];
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
      };
      const content = b?.choices?.[0]?.message?.content;
      if (typeof content !== "string") {
        return fail({ kind: "invalid_output", detail: "no message content" });
      }
      const parsed = parseJudgeReply(content);
      if (!parsed.ok) return fail(parsed.failure);
      const input = b.usage?.prompt_tokens;
      const output = b.usage?.completion_tokens;
      return {
        ok: true,
        output: parsed.output,
        ...base,
        latencyMs: Math.max(0, Date.now() - started),
        ...(typeof input === "number" && typeof output === "number"
          ? { tokens: { input, output } }
          : {}),
      };
    },
  };
}
