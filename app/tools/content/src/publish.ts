import { existsSync } from "node:fs";
import { type Day, DayIdSchema, DaySchema } from "@hebbel/contracts";
import { findGuideExampleClash } from "./guide-examples.ts";
import { contentHash } from "./hash.ts";
import { ContentError, dirs, readJson, writeJsonInside } from "./paths.ts";
import { parseReport } from "./report.ts";

export interface PublishOptions {
  dayId: string;
  /** Owner's name, from the explicit approval flag. Publishing without it is refused (L0). */
  approvedBy: string | undefined;
}

/** Loads a staged day only if its verify report passed, came from a real model, and still matches. */
export function loadVerifiedDay(root: string, dayId: string): Day {
  const id = DayIdSchema.safeParse(dayId);
  if (!id.success) throw new ContentError(`not a valid day id: ${dayId}`);
  const d = dirs(root);
  const dayFile = `${d.stagingDays}/${dayId}.json`;
  const reportFile = `${d.stagingReports}/${dayId}.json`;
  if (!existsSync(dayFile)) throw new ContentError(`no staged day ${dayId}`);
  if (!existsSync(reportFile)) {
    throw new ContentError(`no verify report for ${dayId}; run content:verify`);
  }
  const day: Day = DaySchema.parse(readJson(dayFile));
  const report = parseReport(readJson(reportFile));
  if (day.dayId !== dayId || report.dayId !== dayId) {
    throw new ContentError(`day id in the files does not match ${dayId}`);
  }
  if (!report.passed || report.issues.length > 0) {
    throw new ContentError(
      `verify did not pass for ${dayId}; day stays in staging`,
    );
  }
  if (report.providers.some((p) => /fixture/i.test(p))) {
    throw new ContentError(
      "verify report came from the fixture provider; rerun with a real second model",
    );
  }
  if (
    report.contentHash !== contentHash(day.prompts) ||
    report.contentVersion !== day.contentVersion
  ) {
    throw new ContentError(
      `day ${dayId} changed since verify; rerun content:verify`,
    );
  }
  for (const i of report.dropped) {
    const known = day.prompts.some(
      (p) => p.id === i.promptId && p.answers.some((a) => a.id === i.answerId),
    );
    if (!known)
      throw new ContentError("report drops an answer that does not exist");
  }
  // strip the answers verify dropped; the schema re-checks the 12-answer minimum
  const drop = new Set(
    report.dropped.map((i) => `${i.promptId}/${i.answerId}`),
  );
  const prompts = day.prompts.map((p) => ({
    ...p,
    answers: p.answers.filter((a) => !drop.has(`${p.id}/${a.id}`)),
  }));
  return DaySchema.parse({
    ...day,
    prompts,
    contentVersion: `h${contentHash(prompts)}`,
  });
}

/**
 * Moves a verified staged day into content/days/. Refuses unless the owner approved
 * and the day passed verification unchanged. When the day is already published at a
 * different content version, the same gates run and the published day is overwritten
 * (a republish). Returns the approval line for the audit entry.
 */
export function publishDay(root: string, opts: PublishOptions): string {
  const d = dirs(root);
  if (!opts.approvedBy?.trim()) {
    throw new ContentError(
      "owner approval required: pass --approved-by <name> after the spot check",
    );
  }
  const day = loadVerifiedDay(root, opts.dayId);
  // D-071: the guide example panel names Pinecone and Qdrant, so a live day that
  // accepts either would leak the answer on the guide page. No bypass flag.
  const clash = findGuideExampleClash(day)[0];
  if (clash) {
    throw new ContentError(
      `day ${day.dayId} prompt ${clash.promptId} (${clash.form}): the guide example panel names Pinecone and Qdrant (D-071): change the day, or change the guide words first`,
    );
  }
  const target = `${d.days}/${opts.dayId}.json`;
  // An existing published day is an update, not a refusal: the gates above already
  // ran, so only an identical content version (nothing to update) still refuses.
  let oldVersion: string | undefined;
  if (existsSync(target)) {
    const published = DaySchema.safeParse(readJson(target));
    if (!published.success || published.data.dayId !== opts.dayId) {
      throw new ContentError(
        `published day ${opts.dayId} does not parse as a day; fix content/days first`,
      );
    }
    if (published.data.contentVersion === day.contentVersion) {
      throw new ContentError(
        `day ${opts.dayId} is already published at this version (${day.contentVersion}); nothing to update`,
      );
    }
    oldVersion = published.data.contentVersion;
  }
  writeJsonInside(
    d.days,
    target,
    DaySchema.parse({ ...day, status: "published" }),
  );
  if (oldVersion === undefined) {
    return `approved: day ${opts.dayId} (${day.contentVersion}) published by ${opts.approvedBy.trim()} on ${new Date().toISOString()}`;
  }
  return `approved: day ${opts.dayId} republished by ${opts.approvedBy.trim()} on ${new Date().toISOString()} (${oldVersion} -> ${day.contentVersion})`;
}
