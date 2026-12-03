---
id: P2-34
title: Judge false negative B-22: "IBM System/360" scores hallucination — the bank forms, the prefix matching and the judge fallback
phase: 2
workstream: scoring
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 70
---

From the corp session's live play (ops/bugs-2026-12-02.md, B-22, high). "IBM System/360" for "Name a mainframe computer model introduced before the year 2000" (prompt 2026-12-02-4) scored hallucination, 0 points, no match — a clear valid answer.

## Goal

A clear valid answer never scores hallucination: the accepted forms cover what a player actually types, the matching handles a typed prefix of an accepted form, and the judge fallback refuses to call a plausible answer a hallucination.

## Read first

- `ops/bugs-2026-12-02.md` (B-22) and `ops/handoff-2026-12-03.md`
- `content/bank/2026-12-02.json` (the diagnosis head start: every accepted norm for prompt 2026-12-02-4 carries the "model 91" suffix — "ibm system/360 model 91", "system/360 model 91", even typo variants — so the plain "ibm system/360" the owner typed matches nothing; private data, never publish the content outside the repo)
- `content/days/2026-12-02.json` (the published day the bank derives from — the answer's display and alias forms)
- `app/packages/scoring/src/match/**` and `normalise/**` (the matching policy)
- `app/api/src/judge.ts` and the judge chain (the fallback that scored hallucination)
- `app/tools/content/src/bank.ts` (buildBank — how the bank forms derive from the day)
- `app/packages/scoring/src/**` tests and the golden set (the eval harness)

## Allowed files

- `app/packages/scoring/src/**` and its tests (the matching policy)
- `app/api/src/judge.ts`, `app/api/src/judge.test.ts` (the fallback)
- `content/days/2026-12-02.json`, `content/days/2026-12-03.json`, `content/days/2026-12-04.json` (alias additions only — the forms a player plausibly types; no tier or points changes, no new answers)
- `app/tools/content/src/bank.ts` and its test (only if the bank derivation must carry the new forms)
- The derived artifacts of the alias path, ratified by the queue session under the D-063/D-066 standing permission: content/bank/2026-12-02.json, content/bank/2026-12-03.json and content/bank/bank.sql (regenerated with content:bank and content:bank-sql after the alias additions — the task's own acceptance criteria name the bank regeneration; every pre-existing entry verified byte-identical) and app/api/src/content/bundled.generated.ts (regenerated with content:build, required by the api days.test.ts freshness test)

## Acceptance criteria

- The mainframe answer: "ibm system/360" (and "system/360") match the accepted answer — either as aliases added to the published day (then the bank regenerated with content:bank) or through a matching-policy fix (a typed form that is a prefix of an accepted form, or a stripped-suffix match, per the matching policy's own rules — pick the narrower fix and say which in the final message). A test covers the owner's exact typed answer scoring correctly.
- The judge fallback: a plausible-but-unlisted answer never scores hallucination outright — the fallback returns no_signal (the design's "no signal. try again") unless the judge has positive evidence of a hallucination. Check the wiring against the golden set's labels (asdfgh is no_signal per B-24's note; a plausible answer is too). A test covers the plausible-unlisted case. (B-24 owns the retry wiring; this criterion is the fallback's verdict class only — coordinate through the queue session if the same file forces a choice.)
- The re-check: for every prompt in the three published days (2026-12-02..04), try a few obvious answers each through the matching (a script or test that runs the obvious forms — the answer's own display name, its common short form — against the bank) and report any that fail to match. Fix the ones that are data gaps (aliases); report any that need a policy change.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/scoring api`
- `cd app && npm run ci`

## Out of scope

- B-24's retry-path wiring (another task), B-23's rarity rule (an owner decision), app/web (the corp session's UI lane), publishing or deploying anything, the P2-18 id.
