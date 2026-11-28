---
id: P0-09
title: Playbook skeleton
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: [P0-03]
turn_budget: 30
---

## Goal

Start the publishable playbook so the experiment is recorded from day one.

## Read first

- `../adr/010-phase-0-workflow.md`, `../../11-build-phases.md` (Phase 0 and publishing plan)

## Allowed files

- `playbook/**` (new)

## Acceptance criteria

- `README.md` (what this is, who it is for, how to reproduce), `setup.md` (each piece of the system and why), `autonomy.md` (levels and gates), `failure-log.md` (template: date, what went wrong, how it was caught, fix), `metrics.md` (generated later), `sanitise-checklist.md` (no content files, no secrets, no personal or employer data, no private repository URLs, no session ids).
- Written for a public reader, sentence case, no internal details.

## Checks

- Links resolve. The sanitisation checklist covers every item above.

## Out of scope

- Publishing anything.
