---
id: P1-24
title: Judge cache hardening (threat T1)
phase: 1
workstream: scoring
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-06]
turn_budget: 70
---

From decision D-012, found by both P1-06 reviews. High risk, so the owner merges it. P1-08 depends on it, so the API worker never wires an unsafe cache.

## Goal

Close the ways an injected answer can earn a lasting wrong score through the judge chain and the score cache.

## Read first

- `docs/architecture/adr/006-judge-chain.md`, `docs/architecture/04-threat-model.md` (T1)
- `ops/reviews/P1-06.md` and `ops/decisions.md` (D-007, D-012)
- `app/packages/scoring/src/score/` (the score function, the policy and the cache)

## Allowed files

- `app/packages/scoring/src/score/**`
- `app/packages/scoring/src/index.ts`

## Acceptance criteria

- A cache hit is re-checked against the current answer list: the matched id must still be in the prompt, and tiers for unlisted answers stay capped at `unlistedMaxTier`. A stale or manipulated entry never raises a score. Tests cover a removed answer, a changed tier and a hit for another prompt.
- A judge-claimed match above `unlistedMaxTier` is not cached until the weekly review has confirmed it. Until then it is scored this time only. A test shows two players submitting the same string get a judge call each, and a confirmed entry is then served from the cache.
- The request is validated before any budget is spent. Tests cover an invalid request that must not consume budget.
- The minimum confidence bar for judge-claimed matches stays as it is.
- No change to the frozen contracts. If one is needed, write `ops/reviews/contract-change-<n>.md` for the planner.
- Tests include a failure path for each change. The golden injection gate in P1-15 will test the whole chain.

## Checks

- `cd app && npm run ci`

## Out of scope

- The judge providers (P1-07), the API worker (P1-08), and the golden set (P1-15).
