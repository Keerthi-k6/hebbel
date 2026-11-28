---
id: P1-32
title: Result card titles must not overflow their card
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-29]
turn_budget: 30
---

From the first frontend review (D-027, `ops/frontend-review-1.md`). On `/dev/ui` at 1440 wide, in the four-column "Every result card" grid, the word HALLUCINATION is wider than its card and spills over the neighbouring card. At 390 wide it fits.

## Goal

No card title may overflow or overlap another element at any width.

## Read first

- `ops/frontend-review-1.md`, `ops/screenshots/ui-1440x900-full.png`
- `app/web/src/components/ResultCard.tsx`, `CardGallery.tsx`, `app/web/src/styles/game.css`

## Allowed files

- `app/web/src/components/ResultCard.tsx`, `app/web/src/components/CardGallery.tsx`
- `app/web/src/styles/game.css`
- `app/web/src/components/components.test.tsx`

## Acceptance criteria

- The longest tier titles (HALLUCINATION, FINE-TUNED, SIGNAL LOST) stay inside their card at 390, 768, 1024 and 1440 wide, without shrinking so far that they are hard to read. Use a fluid size, a smaller letter spacing, or a wrap point, and keep the retro look.
- No change to the result card's content or behaviour, and reduced motion still works.
- Say in the final message how the widths were checked. A test may check that the title element has a wrap or clamp rule. The real-browser check of the four widths is what proves it.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any other layout change. Layout and spacing opinions go in the owner's review, not in this task.
