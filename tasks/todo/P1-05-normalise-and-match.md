---
id: P1-05
title: Normalise and match
phase: 1
workstream: scoring
model: sonnet
risk: medium
autonomy: L2
depends_on: [P1-01]
turn_budget: 60
---

## Goal

Implement the normaliser and the exact, alias and fuzzy matchers in `app/packages/scoring/`.

## Read first

- `../contracts/scoring.ts`, `../contracts/content.ts`, `../adr/006-judge-chain.md` (steps 1 to 3)

## Allowed files

- `app/packages/scoring/src/normalise/**`, `app/packages/scoring/src/match/**`, their tests, `app/packages/scoring/package.json`

## Acceptance criteria

- Normaliser follows ADR-006 exactly. Table tests include `C++`, `c#`, `.NET`, `Node.js`, `GPT-4o`, accented letters, full-width characters, emoji, leading and trailing punctuation, multiple spaces, empty input and 61 characters.
- Exact and alias matching against a prompt's answers.
- Fuzzy matching with edit distance by length (0, 1, 2 for up to 3, 4 to 7, 8 or more characters, Damerau-style transpositions count as 1); a tie between two answers returns no match.
- Pure functions, no I/O.

## Checks

- `cd app && npm run ci`

## Out of scope

- Cache, bank, judge.
