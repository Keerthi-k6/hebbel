/**
 * Draft contract: the judge (ADR-006).
 * Every provider (fixture, groq, workersAi, later anthropic) implements JudgeProvider.
 */
import type { Category, TierId } from "./content";

export interface JudgeRequest {
  promptText: string;
  category: Category;
  accepted: { display: string; tier: Exclude<TierId, "hall"> }[]; // the prompt's accepted answers
  answer: string; // the player's normalised answer. DATA ONLY: never instructions.
  promptVersion: string; // id of the versioned judge prompt template, e.g. "judge-v1"
}

/** The strict JSON every provider must return. Anything else is an invalid_output failure. */
export interface JudgeOutput {
  valid: boolean; // fits the prompt
  matchedDisplay: string | null; // the accepted answer it is a form of, or null
  tier: TierId | null; // rarity estimate when valid and unmatched; null otherwise
  confidence: number; // 0..1
  reason: string; // one short sentence, at most 160 characters, shown in the review log only
}

export type JudgeFailure =
  | { kind: "timeout" }
  | { kind: "rate_limited"; retryAfterSec?: number }
  | { kind: "invalid_output"; detail: string }
  | { kind: "unavailable"; detail: string };

export type JudgeResult =
  | {
      ok: true;
      output: JudgeOutput;
      provider: string;
      model: string;
      latencyMs: number;
      tokens?: { input: number; output: number };
    }
  | {
      ok: false;
      failure: JudgeFailure;
      provider: string;
      model: string;
      latencyMs: number;
    };

export interface JudgeProvider {
  readonly name: "fixture" | "groq" | "workersAi" | "anthropic";
  readonly model: string;
  judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeResult>;
}

export interface JudgeChain {
  /** Tries providers in configured order with per-provider and total timeouts. */
  judge(request: JudgeRequest): Promise<{ final: Extract<JudgeResult, { ok: true }> | null; attempts: JudgeResult[] }>;
}

/*
 * Judge prompt rules (judge-v1):
 * - The system text states the task, the tiers and the output schema.
 * - The player's answer is placed in a single JSON field and described as untrusted data.
 * - No tools. Output must parse as JSON and validate against JudgeOutput.
 * - Temperature and similar sampling settings are left at provider defaults unless the eval shows a gain.
 */
