import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Day } from "@hebbel/contracts";
import { day } from "@hebbel/contracts/src/fixtures.ts";
import type { Extract } from "./reader.ts";

export const tmpRoot = () => mkdtempSync(join(tmpdir(), "hebbel-content-"));

/** A valid day whose answers are all "Answer n" with source https://example.com/source. */
const TOPICS = [
  "vector database",
  "programming language",
  "web framework",
  "text editor",
  "cloud provider",
  "chatbot",
  "message queue",
];

export const testDay = (over: Partial<Day> = {}): Day => {
  const d = day(over);
  d.prompts.forEach((p, i) => {
    p.text = `Name a ${TOPICS[i]}`;
  });
  return d;
};

export function pageMentioning(url: string, words: string[]): Extract {
  return {
    url,
    fetchedAt: "2026-11-28T00:00:00.000Z",
    ok: true,
    status: 200,
    text: words.join(" "),
    injection_suspected: false,
  };
}

export const allAnswersPage = () =>
  pageMentioning(
    "https://example.com/source",
    Array.from({ length: 12 }, (_, i) => `Answer ${i + 1}`),
  );
