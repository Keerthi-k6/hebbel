import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  blockingFindings,
  type Finding,
  parseStatuses,
  renderReport,
  reportName,
  utcDate,
  writeReport,
} from "./report.ts";

const TMP = fileURLToPath(new URL("../../../.cache/tmp/", import.meta.url));
const made: string[] = [];
function scratch(): string {
  mkdirSync(TMP, { recursive: true });
  const dir = mkdtempSync(join(TMP, "security-"));
  made.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

const high: Finding = {
  severity: "high",
  title: "Bad | thing",
  location: "app/web/src/a.ts:3",
  fix: "Fix it",
};
const low: Finding = {
  severity: "low",
  title: "Minor",
  location: "x",
  fix: "y",
};

describe("report", () => {
  it("names files <date>-<tool>.md and formats the date in UTC", () => {
    expect(reportName("2026-11-28", "zap")).toBe("2026-11-28-zap.md");
    expect(utcDate(new Date("2026-11-28T23:59:59Z"))).toBe("2026-11-28");
  });

  it("renders severity, location, fix and status, and says whether main is blocked", () => {
    const md = renderReport({
      tool: "semgrep",
      date: "2026-11-28",
      target: "app",
      findings: [low, high],
    });
    expect(md).toContain("| Severity | Finding | Location | Fix | Status |");
    expect(md).toContain(
      "| high | Bad \\| thing | app/web/src/a.ts:3 | Fix it | open |",
    );
    expect(md.indexOf("| high |")).toBeLessThan(md.indexOf("| low |"));
    expect(md).toContain("blocks merge to main: yes, 1 open high or critical");
  });

  it("does not block when the high finding is accepted, and says None for no findings", () => {
    expect(
      blockingFindings([{ ...high, status: "accepted" }, low]),
    ).toHaveLength(0);
    const md = renderReport({
      tool: "headers",
      date: "d",
      target: "t",
      findings: [],
    });
    expect(md).toContain("None.");
    expect(md).toContain("blocks merge to main: no");
  });

  it("reads statuses back, including escaped pipes", () => {
    const md = renderReport({
      tool: "zap",
      date: "d",
      target: "t",
      findings: [{ ...high, status: "false-positive" }],
    });
    expect([...parseStatuses(md).values()]).toEqual(["false-positive"]);
  });

  it("keeps the owner's triage when a report is rewritten", () => {
    const root = scratch();
    const report = {
      tool: "semgrep" as const,
      date: "2026-11-28",
      target: "t",
      findings: [high],
    };
    const path = writeReport(root, report);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace("| open |", "| accepted |"),
    );
    writeReport(root, report);
    const md = readFileSync(path, "utf8");
    expect(md).toContain("| accepted |");
    expect(md).toContain("blocks merge to main: no");
  });
});
