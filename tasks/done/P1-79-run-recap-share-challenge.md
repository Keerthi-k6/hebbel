---
id: P1-79
title: Run recap: score / 700, pixel charge, copy result, challenge, personal best
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-78, P1-76]
turn_budget: 80
---

Agent: `builder-ui`. Schedule: tonight, wave C (after P1-76: both edit `PlayView.tsx`). Planner amendment: "Train again" is not built, in the recap or in the below-target line. The game allows one run per day, a finished day reopens at this recap, and a repeat run would need controller and server-lock changes (an owner question, not a silent change). The recap's primary actions are "Copy result" and "Challenge a friend"; the secondary ones "View answers" and "View Hall of Fame"; below target reads "{difference} pts short." with no action. Where the criteria below name "Train again", this amendment wins. The recipient screen's "Same seven prompts." line appears only when the challenge day equals the player's day (`compareRuns(...).sameDay`); otherwise it reads "A different day, so the prompts differ." (the existing P1-46 wording).

From decision D-065 (item 5: the run recap with the copy result and the challenge link, reconciled with P1-46). Source: the `#recap` section of `docs/demo/hebbel-v9-design.html` (`displayRecap()`, the copy and challenge handlers, `.rec-frame`), the run-recap table and the share-text block in `ops/design-brief-v9.md`.

Reconciliation with P1-46: the challenge encoding (`encodeChallenge`/`decodeChallenge`, the `#c=` fragment) and its privacy rules stay exactly as built. What changes is the copy around them and the share text format. The brief's recipient line names the challenger ("{player} scored {score}. Can you beat it?"); the challenge payload carries no name and adding one would change `ChallengePayloadSchema` in the frozen contracts — so this task ships the nameless form ("A friend scored {score}. Can you beat it?") and the named form stays an L0 question, not a silent contract change.

## Goal

The epoch-end view becomes the v9 recap: "Training complete", the score as "{score} / 700", "Pixel charge · {charge}%", the seven round tiles with numbers, glyphs and points, the private View answers, the copy result and challenge actions with the brief's copy, the personal-best lines, and the new share text format. Answers never reach the share text or the challenge link.

## Read first

- `ops/decisions.md` (D-065), `CLAUDE.md` (copy style)
- `ops/design-brief-v9.md` (the run-recap table and the share-text block)
- `docs/demo/hebbel-v9-design.html` (the `#recap` markup, `displayRecap()`, the `copyRecap` and `copyInvite` handlers)
- `app/web/src/play/PlayView.tsx` (the `epoch_end` panel), `PlayView.test.tsx`
- `app/web/src/play/ShareSection.tsx`, `share-model.ts`, `challenge.ts`, `share.test.tsx`, `share-env.ts`
- `app/web/src/components/share-text.ts`, `share-text.test.ts`, `ShareCard.tsx`, `components.test.tsx` (the ShareCard tests)
- `app/web/src/components/Landing.tsx` (the share example), `app/web/src/lab/fixtures.ts`, `app/web/src/lab/LabGallery.tsx` (the lab share fixture)
- `app/web/src/play/saved.ts`, `saved.test.ts` (where the stored state is read)

## Allowed files

- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/play/ShareSection.tsx`, `app/web/src/play/share-model.ts`, `app/web/src/play/challenge.ts`, `app/web/src/play/share.test.tsx`
- `app/web/src/components/share-text.ts`, `app/web/src/components/share-text.test.ts`
- `app/web/src/components/ShareCard.tsx`, `app/web/src/components/components.test.tsx` (the ShareCard and recap-facing tests)
- `app/web/src/components/Landing.tsx`, `app/web/src/components/Landing.test.tsx` (the share example and its lede only; the full landing rework is P1-80)
- `app/web/src/lab/fixtures.ts`, `app/web/src/lab/fixtures.test.ts`, `app/web/src/lab/LabGallery.tsx` (the lab share fixture shape only)
- `app/web/src/lab/LabGallery.test.tsx` (one assertion only, under the D-063/D-066 standing permission: the pinned old mascot line replaced by the new share block, forced by the sanctioned fixture shape change)
- new files: `app/web/src/play/personal-best.ts`, `app/web/src/play/personal-best.test.ts`
- `app/web/src/play/saved.ts`, `app/web/src/play/saved.test.ts` (if the stored-state reader needs a wider return)

## Acceptance criteria

- Recap copy, pinned to the brief: the label "Training complete"; the score as "{score} / 700"; the line "Pixel charge · {charge}%" with charge the run score as a percentage of 700; the strip label "Your signal"; primary actions "Copy result", "Challenge a friend", "Train again"; secondary actions "View answers" and a "View Hall of Fame" link (the landing section it targets lands in P1-80; the link may point at the anchor ahead of it). Tests assert each exact string.
- Tiles for accessibility: each of the seven tiles carries its round number, tier glyph and points for assistive tech (the brief's rule), in play order. A test asserts the accessible label of each tile, e.g. "Round 3 · Fine-tuned · 45 pts".
- Personal best: a pure helper in `app/web/src/play/personal-best.ts` derives the personal best and the last finished run from the stored player state (the maximum `points` over `history`; no stored shape changes, no new storage keys). The recap shows "Personal best set." on a first record, "New personal best. +{difference} pts" on an improvement, "Full charge. All seven answers reached Frontier." at 700, and "The pixel is still waiting. Give it another shot." at zero. Tests cover all four, plus the failure path: a corrupt or missing state reads as no record and never throws.
- Copy result: the share text follows the brief's block exactly — "HEBBEL · {score} / 700", the seven glyphs on the second line, "Pixel charge · {charge}%" on the third — and nothing else: no mascot line, no epoch or loss line, no answers, no prompt text. `buildShareText` and its tests are reworked to this format; the ShareCard, the landing example and the lab fixture follow the new input shape. Success shows "Result copied."; the no-clipboard fallback keeps P1-46's select-and-copy behaviour with the line "Select the result and copy it.". Failure path: a test fails if any answer text or prompt text reaches the share string.
- Challenge: the actions read "Challenge a friend", the setup line "Set a score to beat · {score} pts. Your friend gets the same seven prompts.", the link action "Copy challenge link", success "Challenge link copied.". The comparison lines read "You beat the challenge. +{difference} pts", "You tied the challenge." and "{difference} pts short." with a "Train again" action. The recipient intro reads "A friend scored {score}. Can you beat it? Same seven prompts. Same time limit." (the nameless form; see the note above). An invalid link shows "This challenge link couldn't be opened. · Back to title". Tests assert each string, and the existing privacy tests (no answers in the link, a malformed or oversized link ignored) keep passing.
- View answers: a private expandable list of the player's seven answers with their tiers and points, from the round just played, visible only on the player's own screen. A test asserts it is collapsed by default and that it renders only in the recap.
- The trained pixel and the network stay in view behind the recap (the recap sits in the existing dock/panel layer; no full-screen takeover). `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/play web/src/components web/src/lab`
- `cd app && npm run ci`

## Out of scope

- The tunnel renderer's core, the frozen contracts (the challenge payload and the player-state schema are never edited here; the named-challenger form and per-set comparability are L0 questions for `ops/decisions.md`), Playwright (parked), the Training Party and public rankings backend, the Hall of Fame section (P1-81), the landing rework (P1-80), the in-game play copy (P1-76), sound (P1-82).
