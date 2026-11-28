import { existsSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { contentHash } from "./hash.ts";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";
import type { VerifyReport } from "./verify.ts";

export interface PublishOptions {
  dayId: string;
  /** Owner's name, from the explicit approval flag. Publishing without it is refused (L0). */
  approvedBy: string | undefined;
}

/**
 * Moves a verified staged day into content/days/. Refuses unless the owner approved,
 * the verify report passed with a real second model, and the day is unchanged since.
 * Returns the approval line the owner puts in the audit entry.
 */
export function publishDay(root: string, opts: PublishOptions): string {
  const d = dirs(root);
  if (!opts.approvedBy?.trim()) {
    throw new ContentError(
      "owner approval required: pass --approved-by <name> after the spot check",
    );
  }
  const dayFile = `${d.stagingDays}/${opts.dayId}.json`;
  const reportFile = `${d.stagingReports}/${opts.dayId}.json`;
  if (!existsSync(dayFile))
    throw new ContentError(`no staged day ${opts.dayId}`);
  if (!existsSync(reportFile))
    throw new ContentError(
      `no verify report for ${opts.dayId}; run content:verify`,
    );
  const day: Day = DaySchema.parse(readJson(dayFile));
  const report = readJson(reportFile) as VerifyReport;
  if (!report.passed || report.issues.length > 0) {
    throw new ContentError(
      `verify did not pass for ${opts.dayId}; day stays in staging`,
    );
  }
  if (
    report.providers.some((p) => p === "fixture" || p.startsWith("fixture"))
  ) {
    throw new ContentError(
      "verify report came from the fixture provider; rerun with a real second model",
    );
  }
  if (
    report.contentHash !== contentHash(day.prompts) ||
    report.contentVersion !== day.contentVersion
  ) {
    throw new ContentError(
      `day ${opts.dayId} changed since verify; rerun content:verify`,
    );
  }
  const target = `${d.days}/${opts.dayId}.json`;
  if (existsSync(target))
    throw new ContentError(`${opts.dayId} is already published`);
  const published = DaySchema.parse({ ...day, status: "published" });
  writeJsonInside(d.days, target, published);
  return `approved: day ${opts.dayId} (${day.contentVersion}) published by ${opts.approvedBy.trim()} on ${new Date().toISOString()}`;
}
