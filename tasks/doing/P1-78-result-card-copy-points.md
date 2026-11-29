---
id: P1-78
title: Result card copy and points: pts, mascot lines, no B
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-73]
turn_budget: 50
---

Agent: `builder-ui`. Schedule: tonight, wave B (P1-73 is already running and its task file still allows one size-prop line in `ResultCard.tsx`, so this task starts after P1-73 merges; if P1-73 leaves `ResultCard.tsx` alone it may start earlier). Planner amendment: the continue action on the card reads "Next round" and, on the seventh result, "See recap" (the P1-76 text says this lives here). `ResultCard.tsx` needs to know the position: use an optional prop, default "Next round". The dependency on P1-77 is dropped (P1-77 is later).

From decision D-065 (item 5: result card copy and points; item 7: the score model must be reconciled and flagged if it changes rules or contracts). Source: the result-cards table in `ops/design-brief-v9.md` and the `cardInner()` function of `docs/demo/hebbel-v9-design.html`.

## Score model reconciliation (planner's conclusion: no rule or contract change)

The brief's model is the model the contracts already have. `TIERS` in `app/packages/contracts/src/content.ts` assigns points 5 (slop), 20 (baseline), 45 (fine-tuned), 70 (emergent), 100 (frontier), 0 (hallucination and signal lost); seven prompts make 700 the maximum per run. Weight (0.05 to 1.00) and lossFactor (1.12 to 0.60) drive the network training and the mascot stage and are untouched. So this task changes presentation only: the "B" (billions of parameters) framing becomes "pts", the run score shows as "{score} / 700" where a total is shown, and "pixel charge" is the run score as a percentage of 700. Weight and loss stay in the engine and the world (the pull-out loss tick) and leave the result card, as the v9 live card does. Nothing here edits a frozen contract; if a later task wants per-set score comparability, that is a player-state contract question and stops at L0.

## Goal

The result card shows the brief's mascot line and points per tier, with "+{points} pts" and no B anywhere, and the spoken announcement matches. The hallucination and signal-lost looks keep their dashed and dotted treatments.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style)
- `ops/design-brief-v9.md` (the result-cards table, and the solo-run table's "Next round" and "See recap" lines)
- `docs/demo/hebbel-v9-design.html` (`cardInner()`, the `.reveal` card markup, the `hallc` and `lostc` classes)
- `app/web/src/components/ResultCard.tsx`, `app/web/src/components/tiers.ts`, `app/web/src/components/tiers.test.ts`
- `app/web/src/components/components.test.tsx` (the card and sheet tests from P1-56 and P1-67)
- `app/packages/contracts/src/content.ts` (read only: `TIERS` is the frozen source of the points)

## Allowed files

- `app/web/src/components/ResultCard.tsx`
- `app/web/src/components/tiers.ts`, `app/web/src/components/tiers.test.ts`
- `app/web/src/components/components.test.tsx` (the result card tests)
- `app/web/src/play/PlayView.test.tsx` (one word only, under the D-063/D-066 standing permission: line 206 "Continue" becomes "Next round")
- `app/web/src/play/PlayView.tsx` (one line only, under the D-063/D-066 standing permission: pass continueLabel="See recap" on the seventh round's card)

## Acceptance criteria

- Mascot lines, pinned to the brief's table: slop "Valid. A very short meeting was held."; baseline "Solid. A modest weight, a steady signal."; fine-tuned "Nice pick. The network takes notice."; emergent "Several neurons have requested a follow-up."; frontier "The entire network is making a fuss."; hallucination "An impressive amount of confidence. A dead end."; signal lost "Time's up. Nothing reached the pixel." A table test asserts each exact string per tier, and its failure path fails against the current lines (so the test is proven to catch the old copy).
- Points: the card's points line reads "+{points} pts" with the points always taken from `TIERS` (never from a payload), and the weight and loss line leaves the card. A test asserts "+5 pts", "+45 pts" and "+0 pts" for a signal-lost card, and that no "B" suffix and no "weight"/"loss" text remain on the card. Failure path: the test fails on the current "+{points}B · weight …" line.
- Round-to-round buttons: the continue action reads "Next round", and "See recap" on the seventh round (the brief's solo-run table). A test asserts both labels.
- The spoken announcement reads the tier name and "Plus {points} points." (no "billion parameters"). A test pins it.
- Looks keep: the hallucination card keeps its dashed glitch treatment and the struck answer; the signal-lost card keeps its dotted dim look (the P1-67 criteria). The mascot, tier name, glyph and answer rows are unchanged in structure.
- The rarity line, explanation and source link keep their behaviour and their privacy rules (no accepted answers anywhere they do not already belong).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/components`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (`app/packages/contracts` is never edited; a needed change goes through `ops/reviews/contract-change-<n>.md`), Playwright (parked), the Training Party and public rankings backend, the mascot sprites (P1-73), the play-state and HUD copy (P1-76), the recap and share text (P1-79), the landing gallery copy (P1-80), sound (P1-82).
