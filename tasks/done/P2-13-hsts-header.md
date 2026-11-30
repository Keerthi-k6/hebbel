---
id: P2-13
title: Strict-Transport-Security in the live header set
phase: 2
workstream: phase-0
model: sonnet
risk: low
autonomy: L2
depends_on: []
turn_budget: 30
---

## Goal

Add `Strict-Transport-Security: max-age=31536000` to the `_headers` set the live build writes (P2-03), so the shipped header set matches what `audit:headers` expects on https. Decided in ops/security/go-live-privacy-check.md section 5: no `includeSubDomains`, no `preload` for v1.

## Read first

- `ops/security/go-live-privacy-check.md` (section 5, the decision)
- `app/web/src/build/headers.ts` (the generator and its header comment rules)
- `app/tools/security/src/headers.ts` (the check that flags a missing or short HSTS on https)

## Allowed files

- `app/web/src/build/headers.ts`, `app/web/src/build/headers.test.ts`

## Acceptance criteria

1. `buildHeadersFile` emits `Strict-Transport-Security: max-age=31536000` on every path, private and indexable builds alike.
2. The test covers the new line and keeps at least one failure path (for example the max-age value is asserted exactly, so a weakened value fails).
3. No other header changes.

## Checks

- `cd app && npm run ci`

(Amendment note by the queue session: the original line carried trailing prose, which the finish script's parser rejects; the check itself is unchanged.)

## Out of scope

- The Worker's own `x-content-type-options` and `cache-control` headers (app.ts, untouched).
- HSTS on a future custom domain (revisit when the domain is chosen).
