import { z } from "zod";
import { DaySchema } from "./content";
import { JudgeOutputSchema } from "./judge";

/** JSON Schema for the judge output. Used in provider prompts. */
export const judgeOutputJsonSchema = z.toJSONSchema(JudgeOutputSchema, {
  io: "output",
});

/** JSON Schema for a content day file. Cross-field rules (positions, uniqueness) stay in the zod schema. */
export const dayJsonSchema = z.toJSONSchema(DaySchema, { io: "input" });
