---
id: P2-29
title: The page bottom (B-09): the FAQ end and the footer links get a proper close
phase: 2
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P2-28]
turn_budget: 40
---

From decision D-117 and ops/bugs-2026-12-02.md. The owner's phone test found the page bottom — the FAQ end and the footer links — plain and cramped. It runs after P2-28 so the two never collide on the same page shell files.

## Goal

The page closes well: the FAQ end and the footer links read as a designed ending, not an afterthought, at the phone and laptop widths.

## Read first

- `ops/bugs-2026-12-02.md` (B-09 and the closing rules)
- `ops/decisions.md` (D-117)
- `app/web/src/components/FaqPanel.tsx` (the FAQ end), the footer component or layout that renders the links
- `app/web/src/pages/index.astro`, `app/web/src/styles/**` (as P2-28 leaves them)

## Allowed files

- `app/web/src/components/FaqPanel.tsx` and its test
- the footer component or layout section and its test
- `app/web/src/pages/index.astro`
- `app/web/src/styles/**`
- `app/e2e/play/mobile-layout.spec.ts` (the page-bottom step only, granted by the queue session under the D-063/D-066 standing permission: the acceptance criteria require extending the e2e layout pass P2-28 established with a page-bottom step, and that step lives in this spec — the builder's reading is confirmed)

## Acceptance criteria

- The FAQ end and the footer links have consistent spacing, alignment and hierarchy at 360, 390 and 430 px wide and at 1280 and 1440 px wide (checked in the same e2e layout pass P2-28 established, extended with a page-bottom step).
- The copy stays sentence case, dry and friendly; no new features, no shareable pixel card (parked — do not build it).
- A test covers the page-bottom layout (spacing and containment).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- B-01 to B-08 (P2-27, P2-28), any deploy, the P2-18 id.
