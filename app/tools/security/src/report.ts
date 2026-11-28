import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SEVERITIES = [
  "critical",
  "high",
  "medium",
  "low",
  "info",
] as const;
export type Severity = (typeof SEVERITIES)[number];
export const TOOLS = ["semgrep", "zap", "headers", "licences"] as const;
export type ToolName = (typeof TOOLS)[number];

export type Finding = {
  severity: Severity;
  title: string;
  location: string;
  fix: string;
  /** open, fixed, accepted or false-positive. New findings are open. */
  status?: string;
};

export type Report = {
  tool: ToolName;
  date: string;
  /** What was scanned: a URL, or a description of the source scanned. */
  target: string;
  version?: string;
  findings: Finding[];
  notes?: string[];
  sections?: { heading: string; lines: string[] }[];
};

/** A refusal or a failed tool. The CLI prints the message and exits 1; no report is written. */
export class ToolError extends Error {}

export function isSeverity(value: unknown): value is Severity {
  return SEVERITIES.some((s) => s === value);
}

const rank = (s: Severity): number => SEVERITIES.indexOf(s);

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      rank(a.severity) - rank(b.severity) ||
      a.location.localeCompare(b.location) ||
      a.title.localeCompare(b.title),
  );
}

/** High findings block a merge to main (ADR-015) unless fixed, accepted or marked false-positive. */
export function blockingFindings(findings: Finding[]): Finding[] {
  return findings.filter(
    (f) =>
      (f.severity === "critical" || f.severity === "high") &&
      (f.status ?? "open") === "open",
  );
}

export function utcDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export const reportName = (date: string, tool: ToolName): string =>
  `${date}-${tool}.md`;

/** Make a value safe inside one table cell. */
export function cell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "-";
}

const findingKey = (f: Pick<Finding, "title" | "location">): string =>
  `${cell(f.title)}\u0000${cell(f.location)}`;

/**
 * Read back the status column of an earlier report, so a re-run on the same day keeps the
 * owner's triage. Keyed by title and location.
 */
export function parseStatuses(markdown: string): Map<string, string> {
  const statuses = new Map<string, string>();
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line
      .slice(1, line.lastIndexOf("|"))
      .split(/(?<!\\)\|/)
      .map((c) => c.trim());
    const [severity, title, location, , status] = cells;
    if (cells.length !== 5 || !isSeverity(severity)) continue;
    if (title !== undefined && location !== undefined && status) {
      statuses.set(`${title}\u0000${location}`, status);
    }
  }
  return statuses;
}

export function renderReport(report: Report): string {
  const findings = sortFindings(report.findings);
  const counts = SEVERITIES.map(
    (s) => `${s} ${findings.filter((f) => f.severity === s).length}`,
  ).join(", ");
  const blocking = blockingFindings(findings).length;
  const lines = [
    `# Security audit: ${report.tool}, ${report.date}`,
    "",
    `- tool: ${report.tool}${report.version ? ` ${report.version}` : ""}`,
    `- target: ${report.target}`,
    `- findings: ${findings.length} (${counts})`,
    `- blocks merge to main: ${blocking > 0 ? `yes, ${blocking} open high or critical` : "no"}`,
    "",
    "Format and the high-blocks-main rule: `ops/security/TEMPLATE.md`.",
    "",
    "## Findings",
    "",
  ];
  if (findings.length === 0) {
    lines.push("None.", "");
  } else {
    lines.push(
      "| Severity | Finding | Location | Fix | Status |",
      "|---|---|---|---|---|",
    );
    for (const f of findings) {
      lines.push(
        `| ${f.severity} | ${cell(f.title)} | ${cell(f.location)} | ${cell(f.fix)} | ${cell(f.status ?? "open")} |`,
      );
    }
    lines.push("");
  }
  for (const section of report.sections ?? []) {
    lines.push(`## ${section.heading}`, "", ...section.lines, "");
  }
  if (report.notes?.length) {
    lines.push("## Notes", "", ...report.notes.map((n) => `- ${n}`), "");
  }
  return lines.join("\n");
}

/** Write ops/security/<date>-<tool>.md and return its path. */
export function writeReport(root: string, report: Report): string {
  const dir = join(root, "ops", "security");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, reportName(report.date, report.tool));
  const previous = existsSync(path)
    ? parseStatuses(readFileSync(path, "utf8"))
    : new Map<string, string>();
  const findings = report.findings.map((f) => ({
    ...f,
    status: previous.get(findingKey(f)) ?? f.status ?? "open",
  }));
  writeFileSync(path, renderReport({ ...report, findings }));
  return path;
}
