---
id: P1-20
title: Prototype security audit
phase: 1
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P1-14, P1-16, P0-12]
turn_budget: 60
---

## Goal

Run the Phase 1 security audit from ADR-015 against the local prototype and get every finding fixed or accepted.

## Read first

- `../adr/015-isolation-and-security-audit.md`, `../04-threat-model.md`, `../adr/012-privacy-anti-cheat-abuse.md`

## Allowed files

- `ops/security/**`, new task files in `tasks/todo/` for fixes

## Acceptance criteria

- Static analysis, the ZAP baseline scan, the headers check and the licence check run inside the dev container against the local app and API.
- Manual checks: prompt-injection cases pass, answers echoed in cards are escaped, `GET day` never leaks answers, rate limits and the judge budget work, no secret in the built bundle, minimal data stored.
- `/security-review` (or the security-reviewer checklist) run on the whole codebase.
- Each finding has a severity and either a fix task or an owner-approved acceptance. No high finding open.

## Checks

- `ops/security/phase-1-audit.md` summarises all of the above and the owner signs it off.

## Out of scope

- Production infrastructure (Phase 2 and the pre-launch audit).
