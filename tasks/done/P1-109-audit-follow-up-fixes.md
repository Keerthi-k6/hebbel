---
id: P1-109
title: The wiring audit's follow-up fixes: the answer-field CSS leak, the compact threshold, the menu close key
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-85]
turn_budget: 40
---

From decision D-092 (step 2) and the P1-85 audit's follow-up list. One task, as the decision allows.

## Goal

The answer input keeps its 16 px-or-more font and its spec border; the compact media threshold matches the spec's 660; the menu close key meets the 44 px target.

## Read first

- `ops/decisions.md` (D-092, and the P1-85 audit entry's follow-up list)
- `app/web/src/play/play.css` (the `.hb-field` rules at the manual-copy textarea, lines around 95), `app/web/src/styles/game.css` (the answer input's `.hb-field` rules around line 318; the compact media queries around lines 836 and 841)
- `app/web/src/play/ShareSection.tsx`, `app/web/src/components/ShareCard.tsx` (the manual-copy textareas that need their own class)
- `app/web/src/play/title.css` (the menu close key rule around line 302)
- `app/web/src/components/game-css.test.ts` (the 16 px check), `app/web/src/play/wiring-css.test.ts` (the shipped-threshold pins)

## Allowed files

- `app/web/src/play/play.css`
- `app/web/src/play/ShareSection.tsx`
- `app/web/src/components/ShareCard.tsx`
- `app/web/src/styles/game.css`
- `app/web/src/play/title.css`
- `app/web/src/components/game-css.test.ts`
- `app/web/src/play/wiring-css.test.ts`
- `app/web/src/components/TitleScreen.test.tsx` (the 38 px close-key pin only, under the D-063/D-066 standing permission: updated to 44 px with the old value as the failure path)

## Acceptance criteria

- The answer-field CSS leak: the manual-copy textarea's rules no longer match the answer input — the textarea gets its own class (or the play.css rule is scoped so it cannot reach the input), and the answer input's font-size stays at 16 px or more in every stylesheet that can match it, so iOS does not zoom on focus. The 16 px check is extended to scan every stylesheet that can match the answer input (not game.css alone), with a failure path (a planted sub-16 px rule in any scanned sheet fails it).
- The compact media threshold: the shipped rules use the spec's 660 px (the design page's max-height), replacing 680 and 560; the wiring-css pins update to 660 with the old values as failure paths.
- The menu close key: 44 px (the target), replacing 38; the test pins it.
- No other layout change: the textarea's own look stays as it is today (14 px is fine for the copy field itself), the answer input's spec border and min-height stay, and the rest of the wiring audit's tests keep passing.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## Out of scope

- The full-charge line (not a bug), the guide page's Watch-the-fly-through action (D-067: later), Playwright, the batch review.
