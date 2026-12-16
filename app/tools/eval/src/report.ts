import type { Summary } from "./metrics";

export interface ReportInfo {
  chain: string;
  goldenName: string;
  startedAt: Date;
  throttleMs: number;
  promptVersion: string;
  isFixture: boolean;
  /** Why a case differs from its label, by case id. Only the fixture chain supplies these. */
  notes?: Record<string, string>;
}

export const mark = (s: "pass" | "fail" | "n/a") =>
  s === "pass" ? "Pass" : s === "fail" ? "Fail" : "n/a";

/** Markdown report. Cases are named by id only, so the report does not spread the golden set. */
export function renderReport(s: Summary, info: ReportInfo): string {
  const lines: string[] = [];
  lines.push(`# Evaluation report: ${info.chain}`, "");
  lines.push(
    `- Run: ${info.startedAt.toISOString()}`,
    `- Golden set: ${info.goldenName}, ${s.total} cases (${s.scoredCases} expect a score, ${s.noSignalCases} expect no signal)`,
    `- Judge prompt version: ${info.promptVersion}`,
    `- Throttle: ${info.throttleMs} ms between judge calls`,
    `- Cases that reached the judge: ${s.judgedCases}`,
    `- Failed provider attempts: ${s.infraFailures} (counted apart from model errors); cases retried after a rate limit: ${s.retried}`,
    "",
  );
  lines.push(`## Result: ${s.passed ? "gate passed" : "gate failed"}`, "");
  if (info.isFixture) {
    lines.push(
      "This run used the fixture judge. It is a scripted stand-in, so it checks the runner and says nothing about any model. Do not use this result to choose a model.",
      "",
    );
  }
  lines.push(
    "Golden labels are proposed, owner to review. The thresholds are working values from ADR-009.",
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
  const expectedValid = s.metrics.find((m) => m.id === "unfair-zero")?.detail;
  if (expectedValid) {
    lines.push(
      `Small sample: with ${expectedValid.split(" ")[0]?.split("/")[1] ?? "few"} expected-valid cases, one unfair zero is already above the 1 percent limit.`,
      "",
    );
  }
  lines.push("## No signal", "");
  lines.push(
    `- Cases that expect no signal and got it: ${s.noSignalAgreement.agree}/${s.noSignalAgreement.of}`,
    `- All outcomes that were no signal: ${s.noSignalOutcomes}/${s.total}`,
    "",
  );
  if (s.tokens) {
    lines.push(
      `Tokens (as reported by the provider): ${s.tokens.input} in, ${s.tokens.output} out.`,
      "",
    );
  } else {
    lines.push("Tokens: none reported.", "");
  }
  lines.push("## Disagreements with the labels", "");
  if (s.disagreements.length === 0) {
    lines.push("None.", "");
  } else {
    lines.push(
      "| Case | Expected | Got | Tags | Why |",
      "|---|---|---|---|---|",
      ...s.disagreements.map(
        (d) =>
          `| ${d.id} | ${d.expected} | ${d.actual} | ${d.tags.join(", ")} | ${info.notes?.[d.id] ?? "no note"} |`,
      ),
      "",
    );
  }
  lines.push("## Tag coverage", "");
  lines.push(
    Object.entries(s.tagCounts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([t, n]) => `${t} ${n}`)
      .join(", "),
    "",
  );
  lines.push("## Metric definitions (proposed, owner to confirm)", "");
  for (const m of s.metrics) lines.push(`- **${m.name}.** ${m.definition}`);
  lines.push("");
  return lines.join("\n");
}
