import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  type Finding,
  isSeverity,
  type Report,
  type Severity,
  ToolError,
} from "./report.ts";

export type Spawn = typeof spawnSync;

/** Folders under app/ that hold our own code. node_modules and build output are excluded. */
export const SCAN_TARGETS = ["web/src", "api/src", "packages", "tools"];
export const EXCLUDES = [
  "node_modules",
  "dist",
  ".cache",
  ".astro",
  "tools/security/semgrep",
];

const SEMGREP_SEVERITY: Record<string, Severity> = {
  ERROR: "high",
  WARNING: "medium",
  INFO: "low",
};

type SemgrepResult = {
  check_id?: unknown;
  path?: unknown;
  start?: { line?: unknown };
  extra?: {
    severity?: unknown;
    message?: unknown;
    metadata?: { severity?: unknown; fix?: unknown };
  };
};

const str = (v: unknown, fallback: string): string =>
  typeof v === "string" && v.trim() ? v.trim() : fallback;

/** Build the argument list. Local rules only: no registry, no metrics, no version check. */
export function buildArgs(rulesDir: string, targets: string[]): string[] {
  return [
    "scan",
    "--config",
    rulesDir,
    "--metrics=off",
    "--disable-version-check",
    "--json",
    "--quiet",
    ...EXCLUDES.flatMap((e) => ["--exclude", e]),
    ...targets,
  ];
}

/** Turn Semgrep's JSON output into findings. Throws ToolError if the rules themselves failed. */
export function parseSemgrep(output: string, pathPrefix = "app/"): Finding[] {
  let data: unknown;
  try {
    data = JSON.parse(output);
  } catch {
    throw new ToolError("Semgrep did not return JSON. Nothing was written.");
  }
  if (typeof data !== "object" || data === null || !("results" in data)) {
    throw new ToolError(
      "Semgrep output has no results list. Nothing was written.",
    );
  }
  const { results, errors } = data as { results: unknown; errors?: unknown };
  if (Array.isArray(errors)) {
    const fatal = errors.filter(
      (e): e is { message?: unknown } =>
        typeof e === "object" &&
        e !== null &&
        "level" in e &&
        e.level === "error",
    );
    if (fatal.length > 0) {
      const first = str(fatal[0]?.message, "unknown error");
      throw new ToolError(
        `Semgrep reported ${fatal.length} error(s), so the scan is incomplete. First: ${first}`,
      );
    }
  }
  if (!Array.isArray(results)) {
    throw new ToolError("Semgrep results is not a list. Nothing was written.");
  }
  return (results as SemgrepResult[]).map((r) => {
    const meta = r.extra?.metadata;
    const declared = meta?.severity;
    const severity: Severity = isSeverity(declared)
      ? declared
      : (SEMGREP_SEVERITY[str(r.extra?.severity, "WARNING")] ?? "medium");
    const rule =
      str(r.check_id, "unknown-rule").split(".").pop() ?? "unknown-rule";
    const line = typeof r.start?.line === "number" ? `:${r.start.line}` : "";
    return {
      severity,
      title: `${rule}: ${str(r.extra?.message, "no message")}`,
      location: `${pathPrefix}${str(r.path, "unknown")}${line}`,
      fix: str(meta?.fix, "See the rule message."),
    };
  });
}

export type StaticContext = { appDir: string; date: string };

export function runStatic(
  ctx: StaticContext,
  spawn: Spawn = spawnSync,
): Report {
  const rulesDir = join(ctx.appDir, "tools", "security", "semgrep");
  const env = {
    ...process.env,
    SEMGREP_SEND_METRICS: "off",
    SEMGREP_ENABLE_VERSION_CHECK: "0",
  };
  const version = spawn("semgrep", ["--version"], { encoding: "utf8", env });
  if (version.error || version.status !== 0) {
    throw new ToolError(
      "Semgrep is not installed. Run this inside the dev container (see playbook/isolation.md); the image pins the version in .devcontainer/post-create.sh. Nothing was written.",
    );
  }
  const targets = SCAN_TARGETS.filter((t) => existsSync(join(ctx.appDir, t)));
  const result = spawn("semgrep", buildArgs(rulesDir, targets), {
    cwd: ctx.appDir,
    encoding: "utf8",
    env,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error) {
    throw new ToolError(`Could not run Semgrep: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const tail = String(result.stderr ?? "")
      .trim()
      .split("\n")
      .slice(-5)
      .join("\n");
    throw new ToolError(
      `Semgrep exited with code ${result.status}. Nothing was written.\n${tail}`,
    );
  }
  return {
    tool: "semgrep",
    date: ctx.date,
    version: String(version.stdout).trim(),
    target: `app/ (${targets.join(", ")}), local rules in app/tools/security/semgrep`,
    findings: parseSemgrep(String(result.stdout)),
    notes: [
      "Rules are local files: no registry access, metrics off.",
      "Static analysis only. It finds patterns, not every vulnerability.",
    ],
  };
}
