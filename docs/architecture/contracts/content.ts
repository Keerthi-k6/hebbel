/**
 * Draft contract: tiers and day content.
 * Implemented with runtime validation in app/packages/contracts (task P1-01).
 */

export type TierId = "hall" | "slop" | "baseline" | "fine" | "emergent" | "frontier";

export interface TierInfo {
  id: TierId;
  index: 0 | 1 | 2 | 3 | 4 | 5;
  name: string; // display name, sentence case
  points: number; // score, 1 point = 1B parameters
  weight: number; // route weight in the network (presentation only)
  lossFactor: number; // loss is multiplied by this (presentation only)
  glyph: string; // share-strip glyph
  color: string; // share-strip colour
}

/** Working values from 10-locked-theme.md. */
export const TIERS: Record<TierId, TierInfo> = {
  hall: { id: "hall", index: 0, name: "Hallucination", points: 0, weight: 0, lossFactor: 1.12, glyph: "×", color: "#e5484d" },
  slop: { id: "slop", index: 1, name: "Slop", points: 5, weight: 0.05, lossFactor: 0.98, glyph: "■", color: "#a9825b" },
  baseline: { id: "baseline", index: 2, name: "Baseline", points: 20, weight: 0.2, lossFactor: 0.92, glyph: "□", color: "#2fbf6a" },
  fine: { id: "fine", index: 3, name: "Fine-tuned", points: 45, weight: 0.45, lossFactor: 0.82, glyph: "▨", color: "#3b82f6" },
  emergent: { id: "emergent", index: 4, name: "Emergent", points: 70, weight: 0.7, lossFactor: 0.72, glyph: "◆", color: "#b57bff" },
  frontier: { id: "frontier", index: 5, name: "Frontier", points: 100, weight: 1, lossFactor: 0.6, glyph: "✚", color: "#f5c542" },
};

/** UTC date, YYYY-MM-DD. */
export type DayId = string;

export type Category = "ai" | "software" | "tools" | "companies" | "research" | "history" | "news";

export interface Source {
  url: string; // must load and mention the answer (checked by content:verify)
  title?: string;
  checkedAt?: string; // ISO time of the last successful check
}

export interface AcceptedAnswer {
  id: string; // stable within the prompt, e.g. "qdrant"
  display: string; // how it is shown, e.g. "Qdrant"
  aliases: string[]; // normalised forms that map to this answer (the normalised display is implied)
  tier: Exclude<TierId, "hall">;
  estShare: number; // estimated share of players, 0..1, used until real counts exist
  sources: Source[]; // at least one
  origin: "curated" | "bank" | "judge-reviewed";
  notes?: string;
}

export interface Prompt {
  id: string; // globally unique, e.g. "2026-12-01-3"
  dayId: DayId;
  position: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  text: string; // sentence case, e.g. "Name a vector database"
  category: Category;
  evergreen: boolean;
  accessible: boolean; // a newcomer can answer it; every day has at least two
  answers: AcceptedAnswer[]; // at least 12 (working value)
  explanation?: string; // shown on the reveal
}

export interface Day {
  schemaVersion: 1;
  dayId: DayId;
  number: number; // Hebbel #n
  status: "draft" | "published" | "quarantined";
  contentVersion: string; // changes whenever the day is edited
  prompts: Prompt[]; // exactly 7, positions 1..7
  createdBy: { pipelineVersion: string; models: string[] };
}

/** A pre-scored answer for a prompt (ADR-007 bank stage). */
export interface BankEntry {
  promptId: string;
  norm: string; // normalised answer
  outcome:
    | { kind: "scored"; tier: TierId; matchedAnswerId: string | null }
    | { kind: "no_signal" };
}

/** What clients receive. Never contains answers, aliases, tiers or shares. */
export interface PublicPrompt {
  id: string;
  position: Prompt["position"];
  text: string;
  category: Category;
}

export interface PublicDay {
  dayId: DayId;
  number: number;
  prompts: PublicPrompt[];
  timerSeconds: number; // 25 (working value)
  contentVersion: string;
}

/*
 * Validation rules (enforced by the schema and content:verify):
 * - exactly 7 prompts with positions 1..7 and unique ids
 * - at least 2 prompts with accessible = true
 * - each prompt has at least 12 answers, each with at least one source
 * - aliases are unique across a prompt after normalisation
 * - estShare values are within 0..1
 */
