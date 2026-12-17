import {
  type ChainEntry,
  ChainSpecError,
  chainLabel,
  parseChainSpec,
} from "./chain-spec";
import type { Summary } from "./metrics";
import { mark } from "./report";

/** One chain of a compare run, parsed and labelled. */
export interface CompareChain {
  /** The spec as typed, trimmed. */
  spec: string;
  entries: ChainEntry[];
  label: string;
}

/**
 * Parses the `--compare` occurrences. One occurrence carries one full chain spec, in the
 * `--chain` format. The list is not comma-joined on purpose: a spec may itself be a
 * comma-separated fallback chain ("groq:a,groq:b"), so a comma between specs would be ambiguous.
 *
 * Refusals (all ChainSpecError, so the CLI exits 2): fewer than two chains, a chain that is
 * given twice (same parsed entries, judged by the label), an invalid spec, and `--chain`
 * together with `--compare`. Messages name the offending spec and never carry a key.
 */
export function resolveCompareChains(
  specs: readonly string[],
  chainFlag: string | null,
): CompareChain[] {
  if (chainFlag !== null) {
    throw new ChainSpecError(
      `--chain and --compare cannot be used together (--chain "${chainFlag}")`,
    );
  }
  if (specs.length < 2) {
    const got = specs[0] === undefined ? "none" : `only "${specs[0]}"`;
    throw new ChainSpecError(
      `--compare needs at least two chains, one per occurrence (got ${got})`,
    );
  }
  const seen = new Map<string, string>();
  return specs.map((raw) => {
    let entries: ChainEntry[];
    try {
      entries = parseChainSpec(raw);
    } catch (e) {
      if (e instanceof ChainSpecError)
        throw new ChainSpecError(`--compare "${raw}": ${e.message}`);
      throw e;
    }
    const label = chainLabel(entries);
    const first = seen.get(label);
    if (first !== undefined) {
      throw new ChainSpecError(
        `--compare "${raw}" is the same chain as "${first}" (${label}); give two different chains`,
      );
    }
    seen.set(label, raw.trim());
    return { spec: raw.trim(), entries, label };
  });
}

/** What the report needs to know about one chain after its run. */
export interface ChainOutcome {
  chain: CompareChain;
  summary: Summary;
  /** Throttle used inside this chain, in ms. */
  throttleMs: number;
}

export interface CompareInfo {
  goldenName: string;
  startedAt: Date;
  promptVersion: string;
  /** The explicit `--throttle-ms`, or null when the defaults applied. */
  explicitThrottleMs: number | null;
  /** The gap between chains, in ms. */
  gapMs: number;
}

/** Same wording as the single-chain report's fixture disclaimer. */
const FIXTURE_DISCLAIMER =
  "This run used the fixture judge. It is a scripted stand-in, so it checks the runner and says nothing about any model. Do not use this result to choose a model.";

const cell = (value: string, status: "pass" | "fail" | "n/a") =>
  status === "n/a" ? "n/a" : `${value} (${mark(status)})`;

const esc = (s: string) => s.replace(/\|/g, "\\|");

const isFixtureOnly = (c: CompareChain) =>
  c.entries.every((e) => e.provider === "fixture");

/** Passing chains first, then by label. Array.prototype.sort is stable. */
export function sortOutcomes(
  outcomes: readonly ChainOutcome[],
): ChainOutcome[] {
  return [...outcomes].sort((a, b) => {
    if (a.summary.passed !== b.summary.passed) return a.summary.passed ? -1 : 1;
    return a.chain.label.localeCompare(b.chain.label);
  });
}

/** The side-by-side table: one row per chain, one column per gate metric, then the gate outcome. */
export function renderComparisonTable(
  outcomes: readonly ChainOutcome[],
): string[] {
  const first = outcomes[0];
  if (!first) return [];
  const heads = first.summary.metrics.map((m) => m.name);
  const lines = [
    `| Chain | ${heads.join(" | ")} | Gate |`,
    `|---|${heads.map(() => "---|").join("")}---|`,
  ];
  for (const o of sortOutcomes(outcomes)) {
    const cells = o.summary.metrics.map((m) => cell(m.value, m.status));
    lines.push(
      `| ${esc(o.chain.label)} | ${cells.join(" | ")} | ${o.summary.passed ? "Pass" : "Fail"} |`,
    );
  }
  return lines;
}

/** Markdown for a compare run. A summary only: the single-chain report keeps the case detail. */
export function renderCompareReport(
  outcomes: readonly ChainOutcome[],
  info: CompareInfo,
): string {
  const lines: string[] = [];
  const s0 = outcomes[0]?.summary;
  const passing = outcomes.filter((o) => o.summary.passed).length;
  lines.push(`# Evaluation compare report: ${outcomes.length} chains`, "");
  lines.push(
    `- Run: ${info.startedAt.toISOString()}`,
    `- Golden set: ${info.goldenName}, ${s0?.total ?? 0} cases (${s0?.scoredCases ?? 0} expect a score, ${s0?.noSignalCases ?? 0} expect no signal)`,
    `- Judge prompt version: ${info.promptVersion}`,
    `- Throttle: ${
      info.explicitThrottleMs === null
        ? "the default per chain (2200 ms between judge calls on chains that use groq, 0 ms on fixture-only chains)"
        : `${info.explicitThrottleMs} ms between judge calls`
    }`,
    `- Gap between chains: ${info.gapMs} ms`,
    `- Chains: ${outcomes.length}, ${passing} passed the gate`,
    "",
    "Golden labels are proposed, owner to review. The thresholds are working values from ADR-009.",
    "",
  );
  lines.push("## Comparison", "");
  lines.push(...renderComparisonTable(outcomes), "");
  outcomes.forEach((o, i) => {
    const s = o.summary;
    lines.push(`## Chain ${i + 1}: ${o.chain.label}`, "");
    lines.push(`Result: ${s.passed ? "gate passed" : "gate failed"}.`, "");
    if (isFixtureOnly(o.chain)) lines.push(FIXTURE_DISCLAIMER, "");
    lines.push(
      `- Throttle: ${o.throttleMs} ms between judge calls`,
      `- Cases that reached the judge: ${s.judgedCases}`,
      `- Failed provider attempts: ${s.infraFailures} (counted apart from model errors); cases retried after a rate limit: ${s.retried}`,
      s.tokens
        ? `- Tokens (as reported by the provider): ${s.tokens.input} in, ${s.tokens.output} out.`
        : "- Tokens: none reported.",
      "",
    );
    lines.push(
      "| Metric | Result | Over | Gate | Status |",
      "|---|---|---|---|---|",
    );
    for (const m of s.metrics) {
      lines.push(
        `| ${m.name} | ${m.value} | ${m.detail} | ${m.gate} | ${mark(m.status)} |`,
      );
    }
    lines.push("");
  });
  return lines.join("\n");
}
