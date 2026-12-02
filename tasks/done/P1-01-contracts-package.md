---
id: P1-01
title: Contracts package (freeze)
phase: 1
workstream: contracts
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-10]
turn_budget: 70
---

## Goal

Implement every draft contract as runtime schemas and types in `app/packages/contracts/`, then freeze them.

## Read first

- `../contracts/*.ts`, `../contracts/README.md`, all ADRs

## Allowed files

- `app/packages/contracts/**`
- `app/package-lock.json` (only the `zod` entry; owner decision D-001)
- `docs/architecture/contracts/README.md` (record the freeze)

## Acceptance criteria

- zod schemas for content, scoring outcomes, judge output, API requests and responses, golden cases, player state, challenge payload and config parsing. TypeScript types inferred from the schemas match the drafts (type tests).
- `TIERS` exported as a constant with the working values.
- JSON Schema exported for the judge output (used in provider prompts) and the content day file.
- Valid and invalid fixtures for every schema, with tests.
- No runtime dependencies beyond zod.
- The planner reviews it (Opus). On approval, the freeze date is recorded in `../contracts/README.md`.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any behaviour beyond validation.
