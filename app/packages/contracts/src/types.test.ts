import { describe, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import type { AnswerRequestSchema, ErrorResponseSchema } from "./api";
import type { ToolsConfig, ToolsEnv } from "./config";
import type { DaySchema, PublicDaySchema, TierId } from "./content";
import type { JudgeOutputSchema } from "./judge";
import type {
  ChallengePayloadSchema,
  PlayerStateV1Schema,
} from "./player-state";
import type { ScoreOutcomeSchema } from "./scoring";

/** Type tests: the inferred types match the drafts in docs/architecture/contracts. Checked by tsc. */
describe("inferred types match the drafts", () => {
  it("TierId", () => {
    expectTypeOf<TierId>().toEqualTypeOf<
      "hall" | "slop" | "baseline" | "fine" | "emergent" | "frontier"
    >();
  });
  it("JudgeOutput", () => {
    expectTypeOf<z.infer<typeof JudgeOutputSchema>>().toEqualTypeOf<{
      valid: boolean;
      matchedDisplay: string | null;
      tier: TierId | null;
      confidence: number;
      reason: string;
    }>();
  });
  it("ScoreOutcome status", () => {
    expectTypeOf<z.infer<typeof ScoreOutcomeSchema>["status"]>().toEqualTypeOf<
      "scored" | "no_signal"
    >();
  });
  it("AnswerRequest", () => {
    expectTypeOf<z.infer<typeof AnswerRequestSchema>>().toEqualTypeOf<{
      dayId: string;
      promptId: string;
      answer: string;
      attempt: 1 | 2 | 3;
    }>();
  });
  it("ErrorResponse code", () => {
    expectTypeOf<
      z.infer<typeof ErrorResponseSchema>["error"]["code"]
    >().toEqualTypeOf<
      | "bad_request"
      | "not_found"
      | "day_not_open"
      | "rate_limited"
      | "payload_too_large"
      | "internal"
    >();
  });
  it("PublicDay has no answers", () => {
    expectTypeOf<
      z.infer<typeof PublicDaySchema>["prompts"][number]
    >().not.toHaveProperty("answers");
  });
  it("Day", () => {
    expectTypeOf<z.infer<typeof DaySchema>["status"]>().toEqualTypeOf<
      "draft" | "published" | "quarantined"
    >();
    expectTypeOf<
      z.infer<typeof DaySchema>["schemaVersion"]
    >().toEqualTypeOf<1>();
  });
  it("PlayerStateV1 and ChallengePayload", () => {
    expectTypeOf<
      z.infer<typeof PlayerStateV1Schema>["totals"]["stage"]
    >().toEqualTypeOf<0 | 1 | 2 | 3 | 4>();
    expectTypeOf<z.infer<typeof ChallengePayloadSchema>["t"]>().toEqualTypeOf<
      (0 | 1 | 2 | 3 | 4 | 5)[]
    >();
  });
  it("ToolsEnv is raw strings, ToolsConfig is parsed", () => {
    expectTypeOf<ToolsEnv["EVAL_THROTTLE_MS"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<ToolsConfig["EVAL_THROTTLE_MS"]>().toEqualTypeOf<number>();
  });
});
