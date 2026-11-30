---
id: P1-101
title: Apply contract change 5 (optional trace hooks)
phase: 1
workstream: core
model: sonnet
risk: high
autonomy: L1
depends_on: []
turn_budget: 30
---

Agent: `builder-core`. Gate: `ops/reviews/contract-change-5.md` says "approved" in its decision line (planner, D-086). The owner merges this task (high risk, frozen contracts). P1-102 depends on it. File-disjoint from P1-99 and P1-100.

## Goal

Make the frozen renderer contract match `ops/reviews/contract-change-5.md`, and nothing more.

## Read first

- `ops/reviews/contract-change-5.md` (the whole file; it is the spec, including the hook semantics)
- `ops/reviews/contract-change-4.md` and `docs/architecture/tasks/P1-61-apply-contract-change-4.md` (the model for this task)
- `app/packages/contracts/src/renderer.ts` (`BatchHooks`)
- `app/packages/contracts/src/renderer.test.ts`
- `docs/architecture/contracts/renderer.ts`
- `docs/architecture/contracts/README.md`

## Allowed files

- `app/packages/contracts/src/renderer.ts`
- `app/packages/contracts/src/renderer.test.ts`
- `docs/architecture/contracts/renderer.ts` (the same members and comments in the draft)
- `docs/architecture/contracts/README.md` (one change-log line, after the contract change 4 line; no other edit)

## Acceptance criteria

- `BatchHooks` has the optional members `onTraceNode?(index: number, count: number, pan: number): void`, `onTraceFizzle?(): void` and `onTraceDone?(): void`, each with a doc comment that states the semantics of `ops/reviews/contract-change-5.md`: `count` at least 2, `index` from 0 to `count - 1` strictly increasing and at most once each, the last index never called on a dead end, `pan` from -1 to 1 as a presentation hint (0 with no scene), the fizzle only for a dead end and at most once, `onTraceDone` once per batch that plays a trace, all calls after `onSignalArrived` and before `onBackwardDone`, no spacing guarantee, no calls after a cancel, no answer or tier data, and a throwing hook must not stop the batch.
- The four existing hooks are unchanged. Nothing else in the renderer contract changes.
- A test in `renderer.test.ts` in the style the file already uses: an object with only the old hooks, an object that also has `onLayerLit` and an object with the three new members all satisfy `BatchHooks`; a hook typed with the wrong argument types does not compile (a `// @ts-expect-error` line for `onTraceNode` with a string index, and one for `onTraceFizzle` with a parameter).
- The change log in `docs/architecture/contracts/README.md` has one new line naming contract change 5 and `ops/reviews/contract-change-5.md`.
- If the owner picks the alternative in the contract change (no `pan` argument), the owner says so before this task starts, and the signature is `onTraceNode?(index: number, count: number): void`. The builder does not decide.
- No file outside the allowed files changes.
- The final message lists every implementor and caller of `BatchHooks` (the renderer, `app/web/src/play/harness.ts`, `app/web/src/lab/fakeRenderer.ts`, `app/web/src/lab/labController.ts`, `app/web/src/lab/hookLog.ts`, `app/packages/renderers/conformance/src/checks.ts`) and confirms each still compiles.

## Checks

- `cd app && npm run ci`
- A grep of `git diff --stat` shows only the four allowed files.

## Out of scope

- Calling the hooks in the renderer, using them in the director, a conformance check for them (all P1-102).
- Any change to the other contracts.
- Corp session visual check: not applicable (no visible change). The visual check is on P1-102.
