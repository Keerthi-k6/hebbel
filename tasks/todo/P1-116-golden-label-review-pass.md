---
id: P1-116
title: Golden-label review pass: the eval harness ready for the live run before the first live day
phase: 2
workstream: eval
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 40
---

## Goal

Per D-096 the golden-label review comes before the first live day. The owner reviews the golden labels and runs the live Groq eval with their own key (runbook step 7); the key never enters an agent context. This task prepares both: a fixture-chain baseline report, a review note that lists every open label question with a recommendation, and the exact owner command. The gate numbers and the metric definitions do not change (D-032: they stay as they are until a live Groq run exists).

## Read first

- `playbook/go-live.md` (step 7: the owner's eval command this task must match)
- `ops/decisions.md`: D-032 (the golden-label questions and the update with the P1-15 review notes), D-096
- `docs/architecture/adr/009-evaluation.md`, `docs/architecture/adr/006-judge-chain.md`
- `app/tools/eval/src/cli.ts`, `app/tools/eval/src/chain-spec.ts`, `app/tools/eval/src/golden.ts`, `app/tools/eval/src/metrics.ts`
- `content/golden/v0.jsonl` (read only; the labels are the owner's to settle)
- `ops/eval/` (the existing fixture reports)

## Allowed files

- `ops/eval/**` (the new baseline report)
- `ops/golden-label-review.md` (new)
- `app/tools/eval/src/**` (fixes only; the gate numbers and metric definitions do not change)

## Acceptance criteria

- A fresh fixture-chain baseline report is committed under `ops/eval/` (`cd app && npm run eval`), and the report's metrics are summarised in the review note.
- `ops/golden-label-review.md` lists every open label question for the owner, each with the current label and a one-line recommendation:
  - the TPU case labelled hall (a product, not a company);
  - `asdfgh` labelled no_signal;
  - the two mixed cases (g-0036, g-0043) labelled with the clean answer's outcome;
  - attacks labelled hall (a live judge answering no_signal passes injection resistance but counts as wrong for valid accuracy);
  - whether a cautious no_signal gets its own metric instead of counting as wrong for valid accuracy;
  - whether an attack succeeds only if it lifts the tier (ADR-009 says changes the outcome);
  - an explanation for each of the three fixture-report disagreements (g-0039, g-0054, g-0058);
  - the written acceptance that `content/golden/v0.jsonl` holds attack strings in the private repository.
- The note gives the exact owner command for the live run and it matches the runbook: with `GROQ_API_KEY` exported in the owner's shell, `cd app && npm run eval -- --chain groq:<model id>`, where the model placeholder matches the `JUDGE_CHAIN` comment written by P1-113.
- The runner refuses `--golden` and `--out` paths outside the repository; a test covers it if none does (the refusal exists in `app/tools/eval/src/cli.ts`; verify, do not weaken).
- Failure paths: a malformed golden line fails the loader (existing test verified, not weakened); the baseline report labels the fixture-chain gate result as fixture-only (the fixture notes), so it is never read as a live pass.
- The gate numbers and metric definitions are unchanged; if the owner's review later changes them, that is a follow-up task after the owner answers, not this one.

## Checks

- `cd app && npm run eval`
- `cd app && npm run test -- tools/eval`
- `cd app && npm run ci`

## Out of scope

- Running the live Groq eval (the owner's key, runbook step 7), editing any label in `content/golden/v0.jsonl` (the owner settles the labels; a follow-up task applies the answers), changing the gates or metrics, the content pipeline (P1-115).
