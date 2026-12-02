---
id: P1-20
title: Prototype security audit
phase: 1
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P1-14, P1-16, P1-49, P0-12]
turn_budget: 60
---

Changed for the v8 design (D-039): the audit also covers the local phone test setup (P1-49), because it opens the dev server to the home network.

## Goal

Run the Phase 1 security audit from ADR-015 against the local prototype and get every finding fixed or accepted.

## Read first

- `docs/architecture/adr/015-isolation-and-security-audit.md`, `docs/architecture/04-threat-model.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`
- `playbook/phone-testing.md` (from P1-49)

## Allowed files

- `ops/security/**`, new task files in `tasks/todo/` for fixes

## Acceptance criteria

- Static analysis, the ZAP baseline scan, the headers check and the licence check run inside the dev container against the local app and API.
- Manual checks: prompt-injection cases pass, answers echoed in cards are escaped, `GET day` never leaks answers, rate limits and the judge budget work, no secret in the built bundle, minimal data stored.
- LAN exposure (D-039): with port 4321 published on the network as `playbook/phone-testing.md` describes, `/@fs/` requests for `app/api/src/content/bundled.generated.ts`, `app/api/.cache/` and any `.dev.vars` are refused from another device; port 8787 does not answer from the network; the dev server sends no `Access-Control-Allow-Origin` header; the findings and the revert step are written down.
- The renderer and the island hold no accepted answers and log no answer text (checked in the built bundle and in the console during a full round).
- `/security-review` (or the security-reviewer checklist) run on the whole codebase.
- Each finding has a severity and either a fix task or an owner-approved acceptance. No high finding open.

## Checks

- `cd app && npm run audit:static`
- Manual step for the owner: `ops/security/phase-1-audit.md` summarises all of the above, and the owner signs it off.

## Out of scope

- Production infrastructure (Phase 2 and the pre-launch audit).
