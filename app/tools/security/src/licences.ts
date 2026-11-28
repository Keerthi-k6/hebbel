import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Finding,
  type Report,
  type Severity,
  ToolError,
} from "./report.ts";

export type LockPackage = {
  version?: string;
  license?: unknown;
  link?: boolean;
  dev?: boolean;
  optional?: boolean;
};
export type Lock = { packages?: Record<string, LockPackage> };
export type PackageInfo = {
  name: string;
  version: string;
  path: string;
  dev: boolean;
  /** undefined: no licence field anywhere. */
  licence: string | undefined;
  installed: boolean;
  optional: boolean;
};

export function parseAllowlist(text: string): Set<string> {
  const ids = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  return new Set(ids);
}

/** Read the licence from a package.json value or a lock entry: string, {type} or a legacy list. */
export function licenceOf(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    const parts = value
      .map(licenceOf)
      .filter((v): v is string => v !== undefined);
    return parts.length ? parts.join(" OR ") : undefined;
  }
  if (typeof value === "object" && value !== null && "type" in value) {
    return licenceOf(value.type);
  }
  return undefined;
}

/**
 * Check an SPDX expression against the allowlist. OR passes if any branch does, AND needs all.
 * "X WITH exception" is judged by X. Anything we cannot parse fails.
 */
export function isAllowed(expression: string, allowed: Set<string>): boolean {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const peek = (): string | undefined => tokens[i];
  function atom(): boolean {
    const t = tokens[i++];
    if (t === undefined) throw new Error("unexpected end");
    if (t === "(") {
      const v = or();
      if (tokens[i++] !== ")") throw new Error("missing )");
      return v;
    }
    if (t === ")" || /^(AND|OR|WITH)$/i.test(t))
      throw new Error(`unexpected ${t}`);
    if (peek()?.toUpperCase() === "WITH") {
      i += 2;
    }
    return allowed.has(t.replace(/\+$/, "")) || allowed.has(t);
  }
  function and(): boolean {
    let v = atom();
    while (peek()?.toUpperCase() === "AND") {
      i++;
      const r = atom();
      v = v && r;
    }
    return v;
  }
  function or(): boolean {
    let v = and();
    while (peek()?.toUpperCase() === "OR") {
      i++;
      const r = and();
      v = v || r;
    }
    return v;
  }
  try {
    const result = or();
    return i === tokens.length && result;
  } catch {
    return false;
  }
}

/** Packages in the lockfile with their licence. `read` returns the parsed package.json, if installed. */
export function collectPackages(
  lock: Lock,
  read: (lockPath: string) => unknown,
): PackageInfo[] {
  const out: PackageInfo[] = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    // Workspace packages (web, api, packages/*) are our own code, not dependencies.
    if (!path.includes("node_modules/") || entry.link) continue;
    const name = path.slice(
      path.lastIndexOf("node_modules/") + "node_modules/".length,
    );
    const installedJson = read(path);
    const fromJson =
      typeof installedJson === "object" && installedJson !== null
        ? ((installedJson as Record<string, unknown>).license ??
          (installedJson as Record<string, unknown>).licenses)
        : undefined;
    out.push({
      name,
      version: entry.version ?? "?",
      path,
      dev: entry.dev === true,
      licence: licenceOf(fromJson) ?? licenceOf(entry.license),
      installed: installedJson !== undefined,
      optional: entry.optional === true,
    });
  }
  return out;
}

const STRONG_COPYLEFT = /AGPL|SSPL|BUSL|(?<![A-Z])GPL/;

export function checkPackages(
  packages: PackageInfo[],
  allowed: Set<string>,
): { findings: Finding[]; counts: Map<string, number>; skipped: number } {
  const findings: Finding[] = [];
  const counts = new Map<string, number>();
  let skipped = 0;
  for (const p of packages) {
    const label = `${p.name}@${p.version}${p.dev ? " (dev)" : ""}`;
    if (!p.installed && p.optional) {
      skipped++; // platform binary for another OS or CPU, not on this machine
      continue;
    }
    if (p.licence === undefined) {
      counts.set("UNKNOWN", (counts.get("UNKNOWN") ?? 0) + 1);
      findings.push({
        severity: "medium",
        title: "No licence declared",
        location: label,
        fix: "Check the package's repository. Replace it, or record the owner's decision in the status column.",
      });
      continue;
    }
    counts.set(p.licence, (counts.get(p.licence) ?? 0) + 1);
    if (!isAllowed(p.licence, allowed)) {
      const severity: Severity = STRONG_COPYLEFT.test(p.licence)
        ? "high"
        : "medium";
      findings.push({
        severity,
        title: `Licence "${p.licence}" is not on the allowlist`,
        location: label,
        fix: "Replace the package, or have the owner add the licence to app/tools/security/licence-allowlist.txt.",
      });
    }
  }
  return { findings, counts, skipped };
}

export type LicenceContext = { appDir: string; date: string };

export function runLicences(ctx: LicenceContext): Report {
  const lockPath = join(ctx.appDir, "package-lock.json");
  const allowPath = join(
    ctx.appDir,
    "tools",
    "security",
    "licence-allowlist.txt",
  );
  if (!existsSync(lockPath)) {
    throw new ToolError(
      "app/package-lock.json not found. Run npm ci first. Nothing was written.",
    );
  }
  if (!existsSync(allowPath)) {
    throw new ToolError(
      "app/tools/security/licence-allowlist.txt not found. Nothing was written.",
    );
  }
  let lock: Lock;
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8")) as Lock;
  } catch {
    throw new ToolError(
      "app/package-lock.json is not valid JSON. Nothing was written.",
    );
  }
  if (!lock.packages) {
    throw new ToolError(
      "app/package-lock.json has no packages list (lockfile version 1?). Nothing was written.",
    );
  }
  const packages = collectPackages(lock, (lockPath2) => {
    const file = join(ctx.appDir, lockPath2, "package.json");
    if (!existsSync(file)) return undefined;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as unknown;
    } catch {
      return undefined;
    }
  });
  const installedCount = packages.filter((p) => p.installed).length;
  if (installedCount === 0 && packages.length > 0) {
    throw new ToolError(
      "No packages are installed under app/node_modules. Run npm ci first. Nothing was written.",
    );
  }
  const allowed = parseAllowlist(readFileSync(allowPath, "utf8"));
  const { findings, counts, skipped } = checkPackages(packages, allowed);
  const rows = [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  return {
    tool: "licences",
    date: ctx.date,
    target: `app/package-lock.json, ${packages.length} packages`,
    findings,
    sections: [
      {
        heading: "Licences in use",
        lines: [
          "| Licence | Packages | On allowlist |",
          "|---|---|---|",
          ...rows.map(
            ([licence, n]) =>
              `| ${licence.replace(/\|/g, "\\|")} | ${n} | ${licence !== "UNKNOWN" && isAllowed(licence, allowed) ? "yes" : "no"} |`,
          ),
        ],
      },
    ],
    notes: [
      "Licence text comes from each installed package.json, falling back to the lockfile.",
      ...(skipped > 0
        ? [
            `${skipped} optional package(s) are not installed on this machine (other platforms' binaries) and were skipped. Run the audit inside the container for the Linux set.`,
          ]
        : []),
      "Allowlist: app/tools/security/licence-allowlist.txt.",
    ],
  };
}
