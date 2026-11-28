import {
  type JudgeFailure,
  type JudgeOutput,
  JudgeOutputSchema,
} from "@hebbel/contracts";

export type ParsedJudge =
  | { ok: true; output: JudgeOutput }
  | { ok: false; failure: JudgeFailure };

const invalid = (detail: string): ParsedJudge => ({
  ok: false,
  failure: { kind: "invalid_output", detail },
});

/**
 * Turns a model's reply (a JSON string, or an already parsed object) into a validated
 * JudgeOutput. Error details are fixed strings or schema messages: never the reply text.
 */
export function parseJudgeReply(reply: unknown): ParsedJudge {
  let value: unknown = reply;
  if (typeof reply === "string") {
    try {
      value = JSON.parse(reply);
    } catch {
      return invalid("reply is not JSON");
    }
  }
  const parsed = JudgeOutputSchema.safeParse(value);
  if (!parsed.success) {
    return invalid(parsed.error.issues[0]?.message ?? "schema mismatch");
  }
  return { ok: true, output: parsed.data };
}

/** Reads a Retry-After header given in whole or fractional seconds. */
export function parseRetryAfter(
  value: string | null | undefined,
): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export const isAbortError = (e: unknown): boolean =>
  typeof e === "object" &&
  e !== null &&
  (e as { name?: unknown }).name === "AbortError";
