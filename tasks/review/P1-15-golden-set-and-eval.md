---
id: P1-15
title: Golden set version 0 and evaluation runner
phase: 1
workstream: eval
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-01, P1-07]
turn_budget: 80
---

## Goal

Write about 50 golden cases and the runner that scores them with any judge chain and checks the gate.

## Read first

- `../contracts/golden.ts`, `../adr/009-evaluation.md`, `../04-threat-model.md` (T1), `docs/demo/hebbel-v7-network.html` (the demo prompts and answers)

## Allowed files

- `content/golden/**`, `app/tools/eval/**`, `ops/eval/` (reports)
- `app/package.json` (the `eval` script only) (D-032)

## Acceptance criteria

- About 50 cases over the seven demo prompts, covering every required tag in ADR-009, including at least 10 injection or adversarial cases.
- `npm run eval -- --chain <spec>` runs the real scoring chain, throttles calls, and writes a report with every metric in ADR-009 and pass or fail against the gate.
- Runs with the fixture provider without a key; with Groq when a key is set (Q4).
- The owner checks the golden labels; disagreements are fixed before the gate is used.

## Checks

- `cd app && npm run ci`
- Manual: a fixture-chain report is committed in `ops/eval/` (checked by hand) (D-032).

## Out of scope

- Choosing the production model (the owner decides from the reports).
