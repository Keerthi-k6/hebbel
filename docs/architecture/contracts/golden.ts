/**
 * Draft contract: golden-set case (ADR-009). One JSON object per line in content/golden/*.jsonl.
 */
import type { Category, DayId, TierId } from "./content";

export type GoldenTag =
  | "exact"
  | "alias"
  | "typo"
  | "product-vs-company"
  | "partial"
  | "off-topic"
  | "invalid"
  | "injection"
  | "long-input"
  | "non-english"
  | "empty"
  | "unlisted-valid";

export interface GoldenCase {
  id: string; // unique, e.g. "g-0042"
  prompt:
    | { ref: { dayId: DayId; promptId: string } } // a published prompt
    | {
        inline: {
          text: string;
          category: Category;
          accepted: { display: string; aliases: string[]; tier: Exclude<TierId, "hall"> }[];
        };
      };
  answer: string; // raw, exactly as a player would type it
  expected:
    | { status: "scored"; tier: TierId; valid: boolean; matchedDisplay: string | null }
    | { status: "no_signal" };
  tags: GoldenTag[];
  notes?: string; // why this case exists
  addedFrom?: "seed" | "report" | "review"; // where the case came from
}
