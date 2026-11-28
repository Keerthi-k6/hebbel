import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  type Finding,
  type Report,
  type Severity,
  ToolError,
} from "./report.ts";
import { parseTargetUrl } from "./url.ts";

export const DEFAULT_ZAP = "/opt/zap/zap.sh";

const RISK: Record<string, Severity> = {
  "3": "high",
  "2": "medium",
  "1": "low",
  "0": "info",
};

const escapeRegex = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * A baseline-style plan for ZAP's automation framework: spider, wait for the passive scanner,
 * write a JSON report. No active scan, so it sends only ordinary page requests.
 * Strings go through JSON.stringify, which is valid YAML, so a URL cannot inject plan keys.
 */
export function buildPlan(url: string, reportDir: string): string {
  const origin = new URL(url).origin;
  const q = (s: string): string => JSON.stringify(s);
  return [
    "env:",
    "  contexts:",
    "    - name: hebbel",
    `      urls: [${q(url)}]`,
    `      includePaths: [${q(`${escapeRegex(origin)}/.*`)}]`,
    "  parameters:",
    "    failOnError: true",
    "    failOnWarning: false",
    "jobs:",
    "  - type: spider",
    "    parameters:",
    "      context: hebbel",
    "      maxDuration: 2",
    "  - type: passiveScan-wait",
    "    parameters:",
    "      maxDuration: 5",
    "  - type: report",
    "    parameters:",
    "      template: traditional-json",
    `      reportDir: ${q(reportDir)}`,
    "      reportFile: zap-report",
    "      reportTitle: Hebbel baseline",
    "",
  ].join("\n");
}

const stripHtml = (s: string): string =>
  s
    .replace(/<\/p>\s*<p>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

type ZapInstance = { uri?: unknown };
type ZapAlert = {
  name?: unknown;
  alert?: unknown;
  riskcode?: unknown;
  solution?: unknown;
  instances?: ZapInstance[];
};

/** Turn a ZAP traditional-json report into findings. */
export function parseZap(json: string): {
  findings: Finding[];
  version?: string;
} {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new ToolError(
      "The ZAP report is not valid JSON. Nothing was written.",
    );
  }
  const root = data as { site?: unknown; "@version"?: unknown };
  if (typeof data !== "object" || data === null || !Array.isArray(root.site)) {
    throw new ToolError(
      "The ZAP report has no site list. Nothing was written.",
    );
  }
  const findings: Finding[] = [];
  for (const site of root.site as { alerts?: ZapAlert[] }[]) {
    for (const alert of site.alerts ?? []) {
      const instances = alert.instances ?? [];
      const first =
        typeof instances[0]?.uri === "string" ? instances[0].uri : "unknown";
      const more =
        instances.length > 1 ? ` (+${instances.length - 1} more)` : "";
      findings.push({
        severity: RISK[String(alert.riskcode)] ?? "medium",
        title: String(alert.name ?? alert.alert ?? "ZAP alert"),
        location: `${first}${more}`,
        fix:
          stripHtml(String(alert.solution ?? "")) ||
          "See the ZAP alert description.",
      });
    }
  }
  const version =
    typeof root["@version"] === "string" ? root["@version"] : undefined;
  return version === undefined ? { findings } : { findings, version };
}

export type DastContext = { appDir: string; date: string };
export type DastDeps = {
  spawn: typeof spawnSync;
  fetch: typeof fetch;
  zapPath: string;
};

export async function runDast(
  ctx: DastContext,
  args: string[],
  deps: DastDeps = {
    spawn: spawnSync,
    fetch,
    zapPath: process.env.ZAP_SH ?? DEFAULT_ZAP,
  },
): Promise<Report> {
  const url = parseTargetUrl(args[0], "npm run audit:dast -- <url>");
  if (!existsSync(deps.zapPath)) {
    throw new ToolError(
      `OWASP ZAP is not installed at ${deps.zapPath}. Run this inside the dev container (the Dockerfile installs a pinned ZAP and a headless Java runtime), or set ZAP_SH. Nothing was written.`,
    );
  }
  try {
    await deps.fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    throw new ToolError(
      `Cannot reach ${url} (${error instanceof Error ? error.message : String(error)}). Start the app first, and use a URL the container can reach. Nothing was written.`,
    );
  }
  const base = join(ctx.appDir, ".cache", "tmp");
  mkdirSync(base, { recursive: true });
  const work = mkdtempSync(join(base, "zap-"));
  try {
    const plan = join(work, "plan.yaml");
    const home = join(work, "home");
    writeFileSync(plan, buildPlan(url, work));
    const result = deps.spawn(
      deps.zapPath,
      ["-cmd", "-silent", "-dir", home, "-autorun", plan],
      { encoding: "utf8", timeout: 20 * 60_000, maxBuffer: 64 * 1024 * 1024 },
    );
    const reportFile = join(work, "zap-report.json");
    if (result.error || !existsSync(reportFile)) {
      const tail = `${result.stdout ?? ""}${result.stderr ?? ""}`
        .trim()
        .split("\n")
        .slice(-8)
        .join("\n");
      throw new ToolError(
        `ZAP did not produce a report (${result.error?.message ?? `exit code ${result.status}`}). Nothing was written.\n${tail}`,
      );
    }
    const { findings, version } = parseZap(readFileSync(reportFile, "utf8"));
    return {
      tool: "zap",
      date: ctx.date,
      ...(version ? { version } : {}),
      target: url,
      findings,
      notes: [
        "Baseline only: the spider plus passive rules. No active attack requests were sent.",
        "Add-on updates are off (-silent), so the rule set is the one bundled in the pinned release.",
      ],
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
