---
id: P1-61
title: Apply contract change 4 (optional onLayerLit hook)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: []
turn_budget: 30
---

Agent: `builder-core`. Gate: `ops/reviews/contract-change-4.md` says "approved" in its decision line (D-048, Q3). The owner merges this task (high risk, frozen contracts). P1-59 depends on it.

## Goal

Make the frozen renderer contract match `ops/reviews/contract-change-4.md`, and nothing more.

## Read first

- `ops/reviews/contract-change-4.md` (the whole file; it is the spec, including the hook semantics)
- `app/packages/contracts/src/renderer.ts` (`BatchHooks`)
- `app/packages/contracts/src/renderer.test.ts`
- `docs/architecture/contracts/renderer.ts`
- `docs/architecture/contracts/README.md`

## Allowed files

- `app/packages/contracts/src/renderer.ts`
- `app/packages/contracts/src/renderer.test.ts`
- `docs/architecture/contracts/renderer.ts` (the same member and comment in the draft)
- `docs/architecture/contracts/README.md` (one change-log line, after the contract change 3 line; no other edit)

## Acceptance criteria

- `BatchHooks` has the optional member `onLayerLit?(step: number, steps: number): void`, with a doc comment that states the semantics of `ops/reviews/contract-change-4.md`: `steps` at least 1, `step` from 0 to `steps - 1`, once per segment in order, all before `onRouteLaid`, no spacing guarantee, no further calls after a cancel, no answer or tier data, and a throwing hook must not stop the batch.
- The three existing hooks are unchanged. Nothing else in the renderer contract changes.
- A test in `renderer.test.ts`: an object with only the old hooks and an object that also has `onLayerLit` both satisfy `BatchHooks` (a type-level check or an `expectTypeOf` style assertion, in the style the file already uses), and a hook typed with the wrong argument types does not compile (a `// @ts-expect-error` line).
- The change log in `docs/architecture/contracts/README.md` has one new line naming this change and `ops/reviews/contract-change-4.md`.
- No file outside the allowed files changes.
- The final message lists every implementor and caller of `BatchHooks` (the renderer, `app/web/src/play/harness.ts`, `app/packages/renderers/conformance/src/checks.ts`, the dev lab in `app/web/src/components/dev/` or `app/web/src/lab/`) and confirms each still compiles.

## Checks

- `cd app && npm run ci`

## Out of scope

- Calling the hook in the renderer, using it in the director, a conformance check for it (all P1-59).
- Any change to the other contracts.
