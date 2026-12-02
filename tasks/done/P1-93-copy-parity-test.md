---
id: P1-93
title: The brief's miss line for the unrecognised case, and a copy parity test against the brief
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-77, P1-81]
turn_budget: 40
---

From decision D-082. The corp session compared all 107 in-scope strings of `ops/design-brief-v9.md` with the web app source; most are in, and the gaps are being filled by P1-77 (settings and help copy) and P1-81 (Hall of Fame copy). This task carries the one copy change D-082 settles, and the test that stops the rest from drifting.

## Goal

The unrecognised answer shows the brief's miss line, and a parity test parses the brief and fails when any in-scope string is missing from the app.

## Read first

- `ops/decisions.md` (D-082, and the locked judge rule in CLAUDE.md)
- `ops/design-brief-v9.md` (the copy tables; the Training Party section is out of scope)
- `app/web/src/play/PlayView.tsx`, `app/web/src/game/session/` (where the no-signal reply renders today), `app/web/src/components/Mascot.test.tsx` (the P1-88 sprite parity test — the pattern to follow)
- The copy surfaces: `app/web/src/components/TitleScreen.tsx`, `Controls.tsx`, `ResultCard.tsx`, `ShareCard.tsx`, `Landing.tsx`, `app/web/src/play/PlayView.tsx`, `ShareSection.tsx`, `app/web/src/layouts/site.ts`

## Allowed files

- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/game/session/types.ts` (the reply-kind copy constants only, if the line lives there)
- new file: `app/web/src/copy-parity.test.ts`
- `app/web/src/components/InputBar.tsx` (the no-signal message by reason only, under the D-063/D-066 standing permission per D-082 point 3: the unrecognised case shows the miss line, low confidence keeps "no signal. try again")
- `app/web/src/game/session/controller.ts` (carrying the reply reason onto the no-signal snapshot only, under the same permission: reason "unrecognised" | "low_confidence" from the judge reply)

## Acceptance criteria

- The miss line: an unrecognised answer (the reply kind that means "not on this round's list") shows "That answer isn't on this round's list. Try another." The low-confidence case keeps "no signal. try again" (the locked judge rule in CLAUDE.md). A test pins both lines to their reply kinds, with a failure path (the old single line for both cases fails).
- The copy parity test: parses `ops/design-brief-v9.md`, takes the in-scope strings (everything except the Training Party section, the deliberate deviations and the deferred sample run), and fails when one is missing from `app/web/src`, case-insensitive. The deviations each carry their reason in a short allowlist: the leave-confirmation copy (the brief's lose-the-run line is false here), the dropped restart line (one run per day), the suggestion line (needs an API change, tomorrow), the sample-run lines (D-067: later), and the wordmark/numerals rule (D-073: monospace, no pixel wordmark). A failure path proves the test: removing a pinned string (or planting a brief string that is not in the app) fails it.
- The test runs in `npm run test` (no new dependency; the brief is read as data, never executed).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src web/src/copy-parity.test.ts`
- `cd app && npm run ci`

## Out of scope

- The suggestion feature (an API and contract change, tomorrow), the sample run, Training Party, any copy beyond the miss line.
