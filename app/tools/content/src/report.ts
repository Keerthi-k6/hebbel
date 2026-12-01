import { createHash } from "node:crypto";
import { ContentError } from "./paths.ts";
import type { Issue, VerdictValue, VerifyReport } from "./verify.ts";

/**
 * Tamper-evidence for a verify report: a hash over every field that publish relies on,
 * `dropped` included. It stops accidental or casual edits (for example deleting a dropped
 * entry to bring an answer back). It is not authentication: anyone who can write the
 * staging folder could recompute it.
 */
export function sealReport(r: Omit<VerifyReport, "seal">): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        r.dayId,
        r.contentVersion,
        r.contentHash,
        r.passed,
        r.providers,
        r.validAnswers,
        r.issues,
        r.dropped,
        r.loadedPages,
        r.verdicts,
        r.verifiedAt,
      ]),
    )
    .digest("hex");
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function parseIssues(v: unknown, name: string): Issue[] {
  if (!Array.isArray(v)) {
    throw new ContentError(`report.${name} must be a list`);
  }
  return v.map((i: unknown) => {
    if (!isObj(i) || !isStr(i.code) || !isStr(i.message)) {
      throw new ContentError(`report.${name} has a malformed entry`);
    }
    if (
      (i.promptId !== undefined && !isStr(i.promptId)) ||
      (i.answerId !== undefined && !isStr(i.answerId))
    ) {
      throw new ContentError(`report.${name} has a malformed entry`);
    }
    return i as unknown as Issue;
  });
}

/** Validates a verify report read from disk. Never casts the whole input. */
export function parseReport(raw: unknown): VerifyReport {
  if (!isObj(raw)) throw new ContentError("verify report is not an object");
  const { dayId, contentVersion, contentHash, verifiedAt, seal } = raw;
  if (
    !isStr(dayId) ||
    !isStr(contentVersion) ||
    !isStr(contentHash) ||
    !isStr(verifiedAt) ||
    !isStr(seal)
  ) {
    throw new ContentError("verify report is missing fields");
  }
  if (typeof raw.passed !== "boolean") {
    throw new ContentError("report.passed must be a boolean");
  }
  const providers = raw.providers;
  if (
    !Array.isArray(providers) ||
    providers.length === 0 ||
    !providers.every(isStr)
  ) {
    throw new ContentError("report.providers must be a non-empty list");
  }
  const validAnswers = raw.validAnswers;
  if (
    !isObj(validAnswers) ||
    !Object.values(validAnswers).every((n) => typeof n === "number")
  ) {
    throw new ContentError("report.validAnswers must map ids to numbers");
  }
  // loadedPages (D-111) is optional so an older report still parses; the seal
  // covers it, so a report written before the field fails the seal check and
  // the day is verified again.
  const loadedPages = raw.loadedPages;
  if (
    loadedPages !== undefined &&
    (!isObj(loadedPages) ||
      !Object.values(loadedPages).every(
        (v) => Array.isArray(v) && v.every(isStr),
      ))
  ) {
    throw new ContentError(
      "report.loadedPages must map prompt ids to url lists",
    );
  }
  // verdicts (D-116) is optional so an older report still parses; the seal
  // covers it, so a report written before the field fails the seal check and
  // the day is verified again.
  const verdicts = raw.verdicts;
  if (
    verdicts !== undefined &&
    (!isObj(verdicts) ||
      !Object.values(verdicts).every(
        (v) => v === "supported" || v === "unsupported",
      ))
  ) {
    throw new ContentError(
      'report.verdicts must map cache keys to "supported" or "unsupported"',
    );
  }
  const report: VerifyReport = {
    dayId,
    contentVersion,
    contentHash,
    passed: raw.passed,
    providers,
    validAnswers: validAnswers as Record<string, number>,
    issues: parseIssues(raw.issues, "issues"),
    dropped: parseIssues(raw.dropped, "dropped"),
    loadedPages: loadedPages as Record<string, string[]> | undefined,
    verdicts: verdicts as Record<string, VerdictValue> | undefined,
    verifiedAt,
    seal,
  };
  if (sealReport(report) !== seal) {
    throw new ContentError(
      "verify report was edited after verify; rerun content:verify",
    );
  }
  return report;
}
