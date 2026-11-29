import { readFileSync } from "node:fs";
import {
  type AcceptedAnswer,
  type GoldenCase,
  GoldenCaseSchema,
  type Prompt,
} from "@hebbel/contracts";

export class GoldenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoldenError";
  }
}

/** Parses JSONL text. Every problem names its line; the first problem stops the load. */
export function parseGolden(text: string, source = "golden"): GoldenCase[] {
  const cases: GoldenCase[] = [];
  const seen = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.trim() === "") return;
    const at = `${source}:${i + 1}`;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      throw new GoldenError(`${at}: not valid JSON`);
    }
    const parsed = GoldenCaseSchema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new GoldenError(
        `${at}: ${issue?.path.join(".") || "case"}: ${issue?.message ?? "invalid"}`,
      );
    }
    const first = seen.get(parsed.data.id);
    if (first !== undefined) {
      throw new GoldenError(
        `${at}: duplicate id ${parsed.data.id} (first on line ${first})`,
      );
    }
    seen.set(parsed.data.id, i + 1);
    cases.push(parsed.data);
  });
  if (cases.length === 0) throw new GoldenError(`${source}: no cases`);
  return cases;
}

export function loadGolden(path: string): GoldenCase[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new GoldenError(`cannot read golden file ${path}`);
  }
  return parseGolden(text, path);
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Builds a runtime Prompt from a golden case. Inline prompts only: no published days exist yet.
 * The prompt id comes from the prompt text, so all cases on one prompt share it.
 */
export function buildPrompt(c: GoldenCase): Prompt {
  if (!("inline" in c.prompt)) {
    throw new GoldenError(`${c.id}: prompt refs are not supported yet`);
  }
  const { text, category, accepted } = c.prompt.inline;
  const answers: AcceptedAnswer[] = accepted.map((a) => ({
    id: slug(a.display),
    display: a.display,
    aliases: a.aliases,
    tier: a.tier,
    estShare: 0.1,
    sources: [{ url: "https://example.com/golden" }],
    origin: "curated",
  }));
  return {
    id: `golden-${slug(text)}`,
    dayId: "2026-11-28",
    position: 1,
    text,
    category,
    evergreen: true,
    accessible: true,
    answers,
    explanation: undefined,
  };
}
