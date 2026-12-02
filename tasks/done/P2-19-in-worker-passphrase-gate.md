---
id: P2-19
title: The in-Worker passphrase gate for the private phase (go-live 6b, D-115)
phase: 2
workstream: api
model: sonnet
risk: high
autonomy: L1
depends_on: [P2-01, P2-02, P2-03, P2-06]
turn_budget: 80
---

From decision D-115 and playbook/go-live.md section 6b. Zero Trust Free asks the owner for a payment method at sign-up and the owner does not add a card, so the Access gate is out and the in-Worker passphrase gate is go. The owner needs this before the deploy.

## Goal

A whole-origin passphrase gate in the Worker: every request — static assets and /api/v1 alike — passes only with the gate cookie; the gate is off in local dev and tests, fail closed in production, and costs exactly one extra Worker secret.

## Read first

- `ops/decisions.md` (D-115 — the go decision and the shape; D-105/D-106 for the standing rules)
- `playbook/go-live.md` (section 6b — this task; sections 7 and 12 — the secrets and the smoke script; section 14 — the public switch)
- `app/api/src/app.ts` (the middleware chain: prodguard first, then the P2-04 request event)
- `app/api/src/prodguard.ts` (the raw-env read pattern, the fail-closed production rules)
- `app/api/src/session.ts` (the SESSION_SALT_SEED derivation — the HMAC key comes from the same seed)
- `app/api/wrangler.toml` (the production block; no secret ever as a var)
- `app/tools/ops/src/smoke.ts` (the cookie handling — HEBBEL_SMOKE_COOKIE)
- `app/api/scripts/predeploy-check.mjs` (the deploy-path rules)
- `ops/security/go-live-audit.md` (the auth area this gate replaces)

## Allowed files

- `app/api/src/gate.ts` (new), `app/api/src/gate.test.ts` (new)
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (the middleware wiring)
- `app/api/src/worker.ts` (only if the gate must hook the asset serving path there)
- `app/api/wrangler.toml` (the public-switch variable only; no secret, no JUDGE_MODE, no ALLOW_FIXTURE_DAY — the P1-114/P1-120/P2-01 guards must keep passing; extended by the queue session under the D-063/D-066 standing permission to cover the [env.production.assets] block change to binding = "ASSETS" + run_worker_first = true — the mechanical requirement of the whole-origin acceptance criterion, since without the Worker running first the assets bypass the gate entirely)
- `app/api/src/config.test.ts` (the one planted assets-block string only, granted by the queue session under the D-063/D-066 standing permission: its failure-path test plants the exact assets-block text and its comment says to keep it in sync when the block changes; the plant was synced to the new block, no guard weakened. Noted follow-up for the batch review: the noSecretVars list is still fixed at two names — the predeploy whole-file rule covers ACCESS_PASSPHRASE for the deploy path, but the config test's list may want the third name)
- `app/api/scripts/predeploy-check.mjs`, `app/api/scripts/predeploy-check.test.ts` (the gate rules for the deploy path)
- `app/tools/ops/src/smoke.ts`, `app/tools/ops/src/smoke.test.ts` (the gate cookie)
- `playbook/go-live.md` (sections 6, 6b, 7, 12, 14: the Access steps replaced by the passphrase steps, the third secret ACCESS_PASSPHRASE added, the smoke cookie note, the public-switch note)
- `ops/security/go-live-audit.md` (the auth area rewritten for the passphrase gate)

## Acceptance criteria

- Whole-origin gate: in production every path — assets, /, /api/v1/* — requires the gate cookie; without it the Worker serves the passphrase page (or a redirect to it) with 403 or 302, never the game, never an API body. The gate runs before the routes and before the P2-04 request event logs anything about a gated request beyond the gate line.
- The cookie: HttpOnly, Secure, SameSite=Strict, signed with an HMAC keyed from SESSION_SALT_SEED (the same derivation pattern as session.ts, a distinct purpose string), with an expiry (a named constant, an estimate — for example 30 days, comfortable on a phone); the signature is verified on every request and a bad or expired cookie is treated as absent.
- The passphrase check: the submitted passphrase is compared in constant time against ACCESS_PASSPHRASE read from the raw env (never a var, never logged, never echoed); a wrong passphrase fails closed with a generic message and pacing (a short delay or attempt budget, a named estimate) so it cannot be brute-forced cheaply; the passphrase never appears in any log, error or test fixture.
- Fail closed: with ENVIRONMENT=production and ACCESS_PASSPHRASE missing or empty, prodguard reports a problem and every route stays 500-closed (the existing not-configured body) — the gate never silently opens. The predeploy check fails on a missing gate rule in the same way it fails on the other production rules.
- Off in local dev and tests: with no ENVIRONMENT=production the gate is inert (the dev flow, the e2e suites and the smoke script run unchanged); the public-switch variable (the P2-03 PUBLIC_SITE_INDEXABLE pattern — a gate-specific variable, for example GATE_ENABLED, read from the raw env) lets the owner turn the gate off for the public phase without a code change, and the predeploy check knows both states.
- noindex/no-store: the passphrase page and every gated response carry no-store; the site's noindex default (P2-03) is unaffected.
- Smoke script: the smoke script sends its cookie through the existing HEBBEL_SMOKE_COOKIE path and the gate accepts a valid signed cookie; the smoke tests cover the gated and open states.
- Tests: the gate middleware (no cookie -> the passphrase page, no API body; valid cookie -> through; bad signature -> gated; expired -> gated; wrong passphrase -> fail closed with pacing; constant-time comparison asserted by structure, not timing); the fail-closed production rule; the off-in-dev rule; the public-switch states; the predeploy rules; the smoke cookie path. The passphrase value in tests is a fixture, never a real secret.
- `npm run ci` passes, including the P1-114/P1-120/P2-01 wrangler.toml guards.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- Cloudflare Access (out per D-115), changing the two existing secrets, publishing any day, the P2-18 id, any deploy or login command, the judge chain.
