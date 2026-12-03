---
id: P2-39
title: The publish update path: republishing a verified staged day over an older published version
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-38]
turn_budget: 40
---

From the owner's content batch (relayed by the corp session, 2026-12-03): the staged 2026-12-03 is verified passing and newer than the published version (the fill's top-ups), but content:publish refuses with "2026-12-03 is already published" — publishDay has no update path. This is the first republish; the tool needs one.

## Goal

content:publish <day> --approved-by <name> updates an already-published day when the staged version is verified and newer — with every existing gate kept.

## Read first

- `app/tools/content/src/publish.ts` (publishDay: the approval gate, loadVerifiedDay, the D-071 guide-clash check, the already-published refusal at line 92)
- `app/tools/content/src/publish.test.ts` (the existing publish tests)
- `app/tools/content/src/cli.ts` (the publish command)
- `content/staging/days/2026-12-03.json` and its sealed report (the real case: staged hdbba60b0434b vs published h6140b82baf8f; private data, never publish outside the repo)

## Allowed files

- `app/tools/content/src/publish.ts`, `publish.test.ts`
- `app/tools/content/src/cli.ts` (only the publish case's usage line if needed)
- `app/tools/content/src/topics.ts`, `topics.test.ts` (the TOPIC_POOL data array only, granted by the queue session under the D-063/D-066 standing permission: the owner's content batch consumed enough pool topics that the 14-day capacity test now fails on dev head — a pre-existing failure that blocks this task's green CI and would break the next fill batch; extend the pool with broad, well-known, citable subjects per the P2-25 rule — 20+ well-known answers each, no narrow entries — until the 14-day capacity test passes with margin; no other behaviour change. Ratified extension by the queue session: the pool-size bounds test moved from "about 120" (120-140) to "about 160" (150-180) — the old 140 cap sat below the 143 the 14-day capacity test needs after the content batch's 45 used topics, so no pool size could satisfy both tests; the bound change is the necessary consequence of the grant)

## Acceptance criteria

- The update path: when the target day already exists in content/days and the staged day's contentVersion differs, publishDay treats it as an update — the same owner approval (--approved-by, no bypass), the same loadVerifiedDay currency check (the sealed report must match the staged content), the same D-071 guide-clash check — and overwrites the published day, returning an approval line that says "republished" with both versions named (old and new) for the audit.
- Refusals kept: an identical contentVersion (nothing to update) refuses with a clear message; a staged day that fails the report-currency check or the guide-clash check refuses exactly as a fresh publish does; no approval, no publish.
- Tests: the update path (a newer staged day overwrites with the republished approval line), the identical-version refusal, and the existing fresh-publish tests unchanged.
- Do NOT run the publish for 2026-12-03 in the task — the queue session runs it after the merge with the owner's approval.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing or moving any day data in this task, drafting new days, app/web, the P2-18 id, any model calls.
