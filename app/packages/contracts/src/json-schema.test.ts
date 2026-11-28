import { describe, expect, it } from "vitest";
import { dayJsonSchema, judgeOutputJsonSchema } from "./json-schema";

describe("JSON Schema exports", () => {
  it("are plain JSON-serialisable objects with a type", () => {
    for (const s of [judgeOutputJsonSchema, dayJsonSchema]) {
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      expect(s.type).toBe("object");
    }
  });
  it("day schema requires seven prompts and lists the tiers", () => {
    const s = dayJsonSchema as unknown as {
      properties: { prompts: { minItems: number; maxItems: number } };
    };
    expect(s.properties.prompts.minItems).toBe(7);
    expect(s.properties.prompts.maxItems).toBe(7);
    expect(JSON.stringify(s)).toContain('"frontier"');
  });
});
