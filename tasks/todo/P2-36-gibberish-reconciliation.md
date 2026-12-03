---
id: P2-36
title: Gibberish reconciled with the golden label: the judge-v2 prompt stops calling keyboard mash a confident hallucination (B-24 live follow-up)
phase: 2
workstream: scoring
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-35]
turn_budget: 40
---

From the corp session's live retest after the P2-35 deploy (Worker 3c1439b2): "asdfgh" on a live 12-03 run still returns "Hallucination, +0 points". The P2-34 judge-v2 prompt names gibberish as positive evidence for a confident hallucination, so the live judge returns a SURE verdict and the P2-35 retry never runs — while the golden set labels asdfgh no_signal and CLAUDE.md's rule is "no signal. try again" when unsure, never an unfair zero.

## Goal

Gibberish serves the golden label live: the judge-v2 prompt treats unpronounceable keyboard mash as "cannot assess" (invalid, low confidence), not as a confident hallucination claim — so the policy maps it to no_signal and the P2-35 retry applies.

## Read first

- `ops/bugs-2026-12-02.md` (B-24 and its fixed note — this is the live follow-up)
- `app/packages/scoring/src/judge/prompt.ts` (the judge-v2 evidence list: "invented, gibberish, wrong kind of thing, off topic, an instruction")
- `app/packages/scoring/src/policy/**` (the confidence thresholds; a confident hall is sure and never retried)
- `app/api/src/judge.ts` (withNoSignalRetry — a sure verdict is not retried, so the prompt must not make gibberish sure)
- the golden set (`npm run eval`; asdfgh is labelled no_signal)
- `CLAUDE.md` (the judge copy rule: "no signal. try again" when unsure, never an unfair zero)

## Allowed files

- `app/packages/scoring/src/judge/prompt.ts`, `prompt.test.ts`
- `app/packages/scoring/src/policy/**` and its tests (only if the reconciliation needs a threshold note; no threshold change is expected)
- `app/api/src/judge.test.ts` (the new fixture test)

## Acceptance criteria

- The reconciliation, decided per the golden set and CLAUDE.md: gibberish (unpronounceable keyboard mash, not a plausible claim) is NOT positive evidence for a confident hallucination. The prompt's evidence list keeps invented, wrong-kind, off-topic and instruction claims (things that look like answers) and explicitly tells the judge that gibberish or unassessable input returns invalid with low confidence — the policy then maps it to no_signal and the retry applies.
- A test pins the prompt text: gibberish is named as not-evidence with the low-confidence-invalid instruction.
- A test runs the reconciliation end to end with a fixture that mimics the live judge's OLD behaviour (a confident hallucination for gibberish) and asserts the policy still scores a confident hall as sure (the policy is not weakened — the fix is prompt-side), plus the new-prompt path: an unsure invalid verdict for gibberish → retried → no_signal.
- The golden set still passes (`npm run eval` offline): asdfgh serves no_signal, the unfair-zero rate stays 0.0.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/scoring api`
- `cd app && npm run eval`
- `cd app && npm run ci`

## Out of scope

- B-23's rarity rule (an owner decision), app/web (the corp session's UI lane), the P2-18 id, publishing or deploying anything.
