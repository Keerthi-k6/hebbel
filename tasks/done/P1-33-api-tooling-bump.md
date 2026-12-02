---
id: P1-33
title: Bump the Worker tooling (audit findings)
phase: 1
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-08]
turn_budget: 40
---

From decision D-029. The API's dev dependencies (`wrangler`, `miniflare`, with `workerd`, `undici` and a nested `sharp`) brought 3 high advisories and 5 LGPL licence findings, all dev-only. The owner accepted them for the interval (`ops/security/2026-11-29-api-dev-dependency-acceptance.md`). This task clears what can be cleared, before Phase 2, when the audit becomes a gate.

## Goal

(Update, D-029: P1-08 adds scoped `overrides` for `undici` and `sharp`, which should already make `npm audit` clean. If so, this task only removes those overrides once wrangler and miniflare ship fixed versions. Do the full bump only if the overrides turn out not to be enough.)
Upgrade the Worker tooling so the advisories are fixed, keeping every direct dependency at an exact version and the API working.

## Read first

- `ops/security/2026-11-29-api-dev-dependency-acceptance.md`, `docs/architecture/adr/011-tooling-and-tests.md`
- `app/api/package.json`, `app/package.json`, `app/package-lock.json`

## Allowed files

- `app/api/package.json`
- `app/package.json` (dev dependencies only)
- `app/package-lock.json`
- `app/api/**` (only what the upgrade forces)

## Acceptance criteria

- `npm audit` (all dependencies, not only production) reports no high or critical finding. List anything that remains with a reason.
- `wrangler`, `miniflare` and any other new direct dependency stay at exact versions (ADR-011).
- `npm run dev -w @hebbel/api` still serves `/health` and `/day/today`, and the API tests pass.
- The LGPL `sharp-libvips` findings may remain if they come only from the tooling. Say so in the final message, with the dependency path.
- Run this task on its own: no other task that changes `app/package-lock.json` may be in progress.
- The security review checks each new or changed package as before.

## Checks

- `cd app && npm ci && npm run ci`

## Out of scope

- Any change to the API's behaviour.
