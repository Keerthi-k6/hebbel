import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkPackages,
  collectPackages,
  isAllowed,
  licenceOf,
  parseAllowlist,
  runLicences,
} from "./licences.ts";
import { ToolError } from "./report.ts";

const allow = parseAllowlist("# comment\nMIT\n\nApache-2.0\nISC\n");

describe("isAllowed", () => {
  it("handles single ids, OR, AND, parentheses and WITH", () => {
    expect(isAllowed("MIT", allow)).toBe(true);
    expect(isAllowed("GPL-3.0", allow)).toBe(false);
    expect(isAllowed("(MIT OR GPL-3.0)", allow)).toBe(true);
    expect(isAllowed("MIT AND GPL-3.0", allow)).toBe(false);
    expect(isAllowed("MIT AND (ISC OR GPL-2.0)", allow)).toBe(true);
    expect(isAllowed("Apache-2.0 WITH LLVM-exception", allow)).toBe(true);
  });

  it("fails what it cannot parse", () => {
    expect(isAllowed("SEE LICENSE IN LICENSE.md", allow)).toBe(false);
    expect(isAllowed("(MIT", allow)).toBe(false);
    expect(isAllowed("", allow)).toBe(false);
  });
});

describe("licenceOf", () => {
  it("reads strings, {type} objects and legacy lists", () => {
    expect(licenceOf("MIT")).toBe("MIT");
    expect(licenceOf({ type: "ISC" })).toBe("ISC");
    expect(licenceOf([{ type: "MIT" }, { type: "Apache-2.0" }])).toBe(
      "MIT OR Apache-2.0",
    );
    expect(licenceOf(undefined)).toBeUndefined();
  });
});

describe("checkPackages", () => {
  const lock = {
    packages: {
      "": { version: "0.0.0" },
      "node_modules/ok": { version: "1.0.0" },
      "node_modules/gpl": { version: "2.0.0", dev: true },
      "node_modules/weak": { version: "1.0.0" },
      "node_modules/none": { version: "1.0.0" },
      "node_modules/a/node_modules/nested": {
        version: "3.0.0",
        license: "MIT",
      },
      "node_modules/optional-bin": { version: "1.0.0", optional: true },
      web: { link: true },
      "packages/game-core": { version: "0.0.0" },
    },
  };
  const json: Record<string, unknown> = {
    "node_modules/ok": { license: "MIT" },
    "node_modules/gpl": { license: "GPL-3.0-only" },
    "node_modules/weak": { license: "LGPL-3.0-or-later" },
    "node_modules/none": { name: "none" },
  };

  it("flags licences off the list, ranks strong copyleft as high, and skips uninstalled optionals", () => {
    const packages = collectPackages(lock, (p) => json[p]);
    expect(packages.map((p) => p.name)).toContain("nested");
    const { findings, counts, skipped } = checkPackages(packages, allow);
    const bySeverity = Object.fromEntries(
      findings.map((f) => [f.location, f.severity]),
    );
    expect(bySeverity["gpl@2.0.0 (dev)"]).toBe("high");
    expect(bySeverity["weak@1.0.0"]).toBe("medium");
    expect(bySeverity["none@1.0.0"]).toBe("medium");
    expect(findings).toHaveLength(3);
    expect(skipped).toBe(1);
    expect(counts.get("MIT")).toBe(2);
  });
});

const TMP = fileURLToPath(new URL("../../../.cache/tmp/", import.meta.url));
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("runLicences", () => {
  it("reads the lockfile and node_modules from disk", () => {
    mkdirSync(TMP, { recursive: true });
    const app = mkdtempSync(join(TMP, "licences-"));
    made.push(app);
    mkdirSync(join(app, "tools", "security"), { recursive: true });
    writeFileSync(
      join(app, "tools", "security", "licence-allowlist.txt"),
      "MIT\n",
    );
    writeFileSync(
      join(app, "package-lock.json"),
      JSON.stringify({
        packages: { "": {}, "node_modules/x": { version: "1.0.0" } },
      }),
    );
    mkdirSync(join(app, "node_modules", "x"), { recursive: true });
    writeFileSync(
      join(app, "node_modules", "x", "package.json"),
      '{"license":"AGPL-3.0"}',
    );
    const report = runLicences({ appDir: app, date: "2026-11-28" });
    expect(report.findings.map((f) => f.severity)).toEqual(["high"]);
    expect(report.sections?.[0]?.lines.join("\n")).toContain("AGPL-3.0");
  });

  it("refuses with a clear message when nothing is installed or the lockfile is missing", () => {
    mkdirSync(TMP, { recursive: true });
    const app = mkdtempSync(join(TMP, "licences-"));
    made.push(app);
    expect(() => runLicences({ appDir: app, date: "d" })).toThrow(ToolError);
    mkdirSync(join(app, "tools", "security"), { recursive: true });
    writeFileSync(
      join(app, "tools", "security", "licence-allowlist.txt"),
      "MIT\n",
    );
    writeFileSync(
      join(app, "package-lock.json"),
      JSON.stringify({ packages: { "node_modules/x": { version: "1.0.0" } } }),
    );
    expect(() => runLicences({ appDir: app, date: "d" })).toThrow(/npm ci/);
  });
});
