---
id: P1-18
title: Phase 1 exit review
phase: 1
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P1-15, P1-16, P1-17, P1-19, P1-20]
turn_budget: 40
---

## Goal

Check Phase 1 against its exit criteria, update the docs, and hand the owner a demo and a decision list for Phase 2.

## Read first

- `../../11-build-phases.md` (Phase 1 exit criteria), every audit entry, `ops/eval/`, `ops/perf/`, `playbook/metrics.md`

## Allowed files

- `docs/architecture/**` (ADR status updates, new ADRs if a decision changed), `playbook/**`, `ops/phase-1-exit.md` (new)

## Acceptance criteria

- (D-029) The Phase 1 exit list records two items the P1-08 builder left open: sessions that answer every prompt in under one second are not yet excluded from the counts (ADR-012), and deleting old raw submissions after 30 days is a documented manual query, not a job. Each is either done or scheduled for Phase 2 with an owner decision.
- (D-029) The Phase 2 audit gate: the dev-only advisories and LGPL builds accepted in `ops/security/2026-11-29-api-dev-dependency-acceptance.md` are fixed, or re-accepted in writing, before launch.
- (D-021) The Phase 2 contract list names a "confirmed" marker on `CachedScore`, so a review-confirmed cache entry can be told from a judge-written one.
- Each exit criterion marked met or not, with evidence links.
- ADRs updated where reality differed from the plan.
- The owner's renderer choice and judge-model choice recorded.
- A list of decisions needed for Phase 2 (domain, Cloudflare account, re-rooting the repository if not done, access protection).
- Playbook metrics updated, failure log reviewed.

- Decide whether to write a contract-change proposal for a compact history encoding (a 7-character tier string plus a timeout bitmask, estimated 15 to 20 KB) and schedule it before launch (D-010; the 20 KB figure is an estimate).

## Checks

- The owner signs off in `ops/phase-1-exit.md`.

## Out of scope

- Phase 2 work.
