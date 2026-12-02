---
id: P1-69
title: Dev stub judge tries a looser typo match and tags it
phase: 1
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-53]
turn_budget: 40
---

From decision D-060 (item 3). The owner typed `nevdia` for the prompt "Name a company that makes AI chips" and it was not matched to `Nvidia`: the production matcher allows 1 edit for answers of 4 to 7 characters (ADR-006), and `nevdia` to `nvidia` is 2 edits, so the dev stub treated it as unlisted. Decision: the dev stub judge (local play only) also tries a looser fuzzy match before treating an answer as unlisted, and tags the result as a typo match. The production rule stays as ADR-006 until the real judge is in; the owner re-evaluates with the golden set eval harness then.

## Goal

In dev-stub mode only, a clear typo of a bank answer scores as that answer, tagged so the player and the log can see it was a typo match.

## Read first

- `ops/decisions.md` (D-060, and ADR-006 in `docs/architecture/adr/006-judge-chain.md`)
- `app/api/src/devstub.ts`, `devstub.test.ts`
- `app/packages/scoring/` (the production matcher, read only: do not change it)

## Allowed files

- `app/api/src/devstub.ts`
- `app/api/src/devstub.test.ts`

## Acceptance criteria

- The dev stub tries the looser match only after the production matcher has not matched: up to 2 edits for answers of 5 or more characters (Damerau-Levenshtein, so a transposition counts as 1 edit), bank answers only, still case-insensitive and normalised like the production path.
- A typo match is tagged in the result (a `typo` marker in the dev stub's estimate line or metadata, sentence case in any player-facing text, e.g. "typo match") so it is distinguishable from an exact match in the response and in tests.
- Answers of 4 characters keep the production rule (1 edit); a 2-edit distance on a 4-character answer must not match (failure-path test). The looser match never runs in any other judge mode: the production matcher and every non-stub path are untouched (a test or a code check proves the loose path is behind the dev-stub branch).
- Tests: `nevdia` to `nvidia` matches with the tag; a 5-character answer at 2 edits matches; a 4-character answer at 2 edits does not; a transposition (`nvida` to `nvidia`) counts as 1 edit; an answer closer to a different bank entry than the intended one picks the closer one; no match when the distance is 3 or more.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- Any change to the production matcher, the contracts, the golden set, or the judge chain.
