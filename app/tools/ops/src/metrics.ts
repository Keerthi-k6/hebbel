import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter, readText, str, writeText } from "./lib.ts";

interface Entry {
  id: string;
  agent: string;
  model: string;
  status: string;
  minutes: number | undefined;
  interventions: number;
  retries: number;
  tokens: number | undefined;
  escaped: number;
  blocked: number;
}

const num = (value: string): number => Number(value) || 0;

export function readEntries(root: string): Entry[] {
  const dir = join(root, "ops", "audit");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "TEMPLATE.md")
    .sort()
    .map((file) => {
      const { data } = parseFrontmatter(readText(join(dir, file)));
      const start = Date.parse(str(data.started));
      const end = Date.parse(str(data.finished));
      const tokens = str(data.tokens);
      return {
        id: str(data.id) || file.replace(/\.md$/, ""),
        agent: str(data.agent) || "unknown",
        model: str(data.model) || "unknown",
        status: str(data.status) || "unknown",
        minutes:
          Number.isNaN(start) || Number.isNaN(end)
            ? undefined
            : Math.round((end - start) / 60000),
        interventions: num(str(data.interventions)),
        retries: num(str(data.retries)),
        tokens: tokens ? num(tokens) : undefined,
        escaped: num(str(data.escaped_defects)),
        blocked: num(str(data.blocked_changes)),
      };
    });
}

const avg = (values: number[]): string =>
  values.length === 0
    ? "n/a"
    : (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1);

export function renderMetrics(entries: Entry[]): string {
  const done = entries.filter((e) => e.status === "done");
  const sum = (pick: (e: Entry) => number): number =>
    entries.reduce((total, e) => total + pick(e), 0);
  const timed = entries.flatMap((e) =>
    e.minutes === undefined ? [] : [e.minutes],
  );
  const rows = entries.map(
    (e) =>
      `| ${e.id} | ${e.agent} | ${e.model} | ${e.status} | ${e.minutes ?? "n/a"} | ${e.interventions} | ${e.retries} | ${e.tokens ?? "n/a"} | ${e.escaped} | ${e.blocked} |`,
  );
  return `# Metrics

Written by \`npm run metrics\` from \`ops/audit/*.md\`. Do not edit by hand.

| Measure | Value |
|---|---|
| Audit entries | ${entries.length} |
| Tasks done | ${done.length} |
| Average minutes per finished task | ${avg(timed)} |
| Interventions per task | ${entries.length ? (sum((e) => e.interventions) / entries.length).toFixed(2) : "n/a"} |
| Retries (total) | ${sum((e) => e.retries)} |
| Escaped defects | ${sum((e) => e.escaped)} |
| Blocked bad changes | ${sum((e) => e.blocked)} |

## Tasks

| Task | Agent | Model | Status | Minutes | Interventions | Retries | Tokens (est.) | Escaped defects | Blocked changes |
|---|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}
`;
}

export function writeMetrics(root: string): string {
  const entries = readEntries(root);
  writeText(join(root, "playbook", "metrics.md"), renderMetrics(entries));
  return `Wrote playbook/metrics.md from ${entries.length} audit entr${entries.length === 1 ? "y" : "ies"}.`;
}
