---
id: P0-03
title: Project CLAUDE.md
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: [P0-02]
turn_budget: 30
---

## Goal

Write `CLAUDE.md`: the short rulebook every agent reads first.

## Read first

- `../../12-architecture-brief.md`, `../../11-build-phases.md` (Phase 0), all ADRs (skim), `../02-test-plan.md`

## Allowed files

- `CLAUDE.md` (new)

## Acceptance criteria

- Under 150 lines. Sections: what Hebbel is (3 lines), the boundaries (everything inside the repository, never read or print secrets, no pushes unless allowed, human gates), the folder map, the commands (`npm run dev`, `ci`, `test`, `test:e2e`, `eval`, `task:start`, `task:finish`, `merge:dev`), coding conventions (strict TypeScript, no `any` without a comment, small modules, tests next to code), copy style (sentence case, no spaces around dashes or slashes), how to work a task (read the task file, stay in allowed files, run checks, write the audit entry), where contracts live and how to propose a contract change.
- Links to the ADRs instead of repeating them.

## Checks

- Line count under 150. Every linked path exists.

## Out of scope

- Agent definitions (P0-05).
