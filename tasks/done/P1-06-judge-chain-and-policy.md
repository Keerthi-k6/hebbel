---
id: P1-06
title: Judge chain, policy and scoring function
phase: 1
workstream: scoring
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-05]
turn_budget: 90
---

## Goal

Implement `scoreAnswer`, the judge chain with timeouts and budget, the fixture provider and the policy layer.

## Read first

- `../contracts/scoring.ts`, `../contracts/judge.ts`, `../adr/006-judge-chain.md`, `../04-threat-model.md` (T1, T6)

## Allowed files

- `app/packages/scoring/src/**` except `providers/groq*` and `providers/workers-ai*`, plus tests

## Acceptance criteria

- `scoreAnswer` runs normalise, exact or alias, fuzzy, cache, bank, judge chain, policy, in that order, and records provenance.
- `JudgeChain` tries providers in order with per-provider and total timeouts (AbortSignal), handles rate limits and invalid output as failures, and de-duplicates identical concurrent requests.
- Fixture provider returns scripted outputs keyed by answer, for tests and offline work.
- Policy: below 0.6 confidence `no_signal`; invalid scores as hallucination only at 0.8 or more; matched answers take the curated tier; unlisted valid answers capped at the configured max tier (default Emergent); budget exhausted gives `no_signal`.
- The judge prompt template `judge-v1` lives in the package, places the answer in a JSON data field, and states that it is untrusted data.
- Tests cover every `no_signal` reason, every policy threshold, chain fallback, timeout, budget and de-duplication.

## Checks

- `cd app && npm run ci`

## Out of scope

- Real providers (P1-07), storage implementations (P1-08).
