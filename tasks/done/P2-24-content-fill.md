---
id: P2-24
title: content:fill chains generate, verify, top-up and redraft across days without stopping
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-23]
turn_budget: 70
---

From decision D-112, top priority, right after P2-23. The owner asked why content takes so long: the four commands (generate, verify, top-up, redraft) each need the owner's terminal. One command should run the whole flow for a range of days.

## Goal

`content:fill --from <day> --days <n> [--number <k>]` chains the existing per-day steps without stopping, so the owner can run all 14 days in one go.

## Read first

- `ops/decisions.md` (D-112 — the fill contract; D-111 for the top-up/redraft machinery it chains; D-109/D-110/D-107 for the flow underneath)
- `app/tools/content/src/cli.ts` (the four commands, the flag parsing, the preflight)
- `app/tools/content/src/generate.ts` (draftDay, topUp, redraftPrompt, rangeFor)
- `app/tools/content/src/verify.ts` (verifyDay, verifyBatch, the report seal, promptActions)
- `app/tools/content/src/report.ts` (the sealed report format)
- `app/tools/content/src/generate.test.ts`, `verify.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/fill.ts` (new), `app/tools/content/src/fill.test.ts` (new)
- `app/tools/content/src/cli.ts` (the fill command and flags)
- `app/tools/content/src/generate.ts`, `app/tools/content/src/verify.ts` (only to export what fill needs — no behaviour change to the existing commands)
- `app/package.json` (one script alias line, with the trailing ` --` per the P1-115 invariant)
- `app/tools/content/package.json` (one script line, granted by the queue session under the D-063/D-066 standing permission: the root alias delegates through `npm run -w @hebbel/tool-content`, which cannot resolve without the workspace `content:fill` script entry — the exact same shape as the five existing content scripts)

## Acceptance criteria

- `content:fill --from <day> --days <n>` processes n consecutive days starting at --from (the --number <k> form processes only day k of that range, 1-based). Days already passing (12 valid answers per prompt, per the sealed verify report) are skipped without provider calls.
- Per day, the chain is: generate if the day is not staged; verify; top-up (up to 2 rounds) for prompts under 12; redraft single prompts still under 6 valid (up to 2 redrafts per prompt); re-verify after each step that changes the day. All steps reuse the existing functions — no duplicated flow logic.
- The run continues past a failed day: a day that still fails after its top-up and redraft budget is recorded as failed and the next day starts. The run stops only for a daily limit (a named constant, an estimate, e.g. stop after 3 consecutive failed days or a provider budget stop) or a permanent provider error (the P2-20 ProviderRejectedError class and the P2-15 budget stops propagate as stops).
- Never publishes: fill touches content/staging only; no publish, no bank write, no day moves to content/days.
- Output: one summary table at the end (per day: skipped / passed / failed, valid-answer counts per prompt, the steps run) and content/staging/fill-summary.md written with the same table plus the exact follow-up commands for any failing prompt.
- Fake-provider tests: the full chain for a fresh day; the skip of a passing day; the --number form; a day that fails after its budget and the run continuing to the next day; the consecutive-failure stop; the permanent-error stop; the summary table and fill-summary.md content; no publish call anywhere in the chain.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing any per-step behaviour (the four commands keep their exact semantics), changing either model or the caps, lowering the 12 minimum, publishing any day, the P2-18/P2-19 ids, any key handling.
