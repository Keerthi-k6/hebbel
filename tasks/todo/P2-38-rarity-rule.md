---
id: P2-38
title: The rarity rule per D-121 option A: tiers derive from the normalised share, with the pipeline validation gate
phase: 2
workstream: scoring
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-37]
turn_budget: 70
---

From decision D-121 (answered: option A plus C's validation gate, per the owner's "go ahead with what you think is best"). B-23 in ops/bugs-2026-12-02.md.

## Goal

Tiers are never hand-drafted again: they derive from the per-prompt normalised share through one tunable rule, the content pipeline rejects bad share data, and the three published days are renormalised under the new rule.

## Read first

- `ops/decisions.md` (D-121 — the rule, the thresholds, the options and the impact statement)
- `ops/bugs-2026-12-02.md` (B-23)
- `app/packages/scoring/src/**` (where the tier rule lives as a pure function; TIERS in policy/config)
- `app/tools/content/src/verify.ts`, `generate.ts` (where the day data is validated and drafted — the gate and the derivation hook)
- `content/days/2026-12-02.json`, `2026-12-03.json`, `2026-12-04.json` (the published days to renormalise; private data, never publish outside the repo)
- the golden set (wherever the tier expectations live — `npm run eval` must pass)

## Allowed files

- `app/packages/scoring/src/**` and its tests (the pure tierFromShare function and the tunable thresholds in one place)
- `app/tools/content/src/**` and its tests (the pipeline gate: shares sum to at most 1.0 per prompt, tiers monotone in share; the derivation wired where days are drafted and verified)
- `content/days/2026-12-02.json`, `content/days/2026-12-03.json`, `content/days/2026-12-04.json` (the three published days — the renormalised shares and re-derived tiers)
- The derived artifacts: `content/bank/*.json`, `content/bank/bank.sql`, `app/api/src/content/bundled.generated.ts` (regenerated after the renormalisation)
- The golden set's tier expectations (wherever they live — find them and update them to the new rule)

## Acceptance criteria

- The rule in one tunable place: a pure function (for example tierFromShare(normalisedShare)) with the D-121 thresholds as named constants — slop at 0.30 and above, baseline 0.15 to 0.30, fine 0.05 to 0.15, emergent 0.01 to 0.05, frontier under 0.01 (all labelled estimates, tunable in one place). The function is the only place the thresholds exist.
- Normalisation: the per-prompt shares are normalised (each divided by the prompt's sum) before the tier derives; the stored estShare values in the day data are the normalised ones (each prompt's shares sum to at most 1.0).
- The pipeline gate: the content verify step (and the generate step) rejects a day whose per-prompt shares sum above 1.0 or whose stored tiers disagree with tierFromShare — with tests for both rejection paths.
- The three published days renormalised: their shares normalised, their tiers re-derived under the rule, the bank and the bundled content regenerated. The before/after per prompt is reported in the final message (which answers changed tier).
- The golden set's tier expectations updated to the new rule; `npm run eval` passes with the gate green. If a golden expectation needs a judgment call beyond mechanically applying the new rule, stop at L0 and report it (per the instruction).
- No new days are drafted.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- packages/scoring tools/content`
- `cd app && npm run eval`
- `cd app && npm run ci`

## Out of scope

- Drafting new days (the owner gates the next batch on the Groq daily limit), app/web (the corp session's UI lane), the P2-18 id, publishing or deploying anything.
