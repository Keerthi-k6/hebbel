---
id: P2-13
title: In-Worker passphrase gate (parked fallback)
phase: 2
workstream: api
model: sonnet
risk: high
autonomy: L0
depends_on: [owner-decision-third-secret]
turn_budget: 45
---

Parked. This file is the record only and is not in `tasks/todo/`. The recommended gate is Cloudflare Access with a one-time PIN, which needs no code and no extra secret. Start this only if Access is not available to the owner without adding a card, and only after the owner agrees to a third Worker secret (the runbook promises two: the Groq key and the session salt seed). Starting it needs an owner message that names the decision, and a new copy in `tasks/todo/`.

## Goal

A gate inside the Worker so the site and the API stay private on a phone without Access. A visitor types one passphrase once and gets a signed cookie. Every page and every `/api/v1/*` call without a valid cookie gets the gate page or a 401.

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 6 and 7)
- `app/api/src/app.ts`, `app/api/src/prodguard.ts`, `app/api/src/session.ts` (how the Worker hashes with a secret), `app/api/wrangler.toml` (`run_worker_first`, from P2-02)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`, `docs/architecture/04-threat-model.md`

## Allowed files

- `app/api/src/gate.ts` (new), `app/api/src/gate.test.ts` (new), `app/api/src/app.ts`, `app/api/src/app.test.ts`
- `app/api/src/prodguard.ts`, `app/api/src/prodguard.test.ts`
- `app/api/wrangler.toml`

## Acceptance criteria

1. The secret `SITE_GATE_SECRET` is read from the raw env, never from a file. The passphrase page posts it to `/gate`, compared in constant time. On success the Worker sets a cookie with `HttpOnly`, `Secure`, `SameSite=Strict`, a path of `/`, a 30-day expiry and an HMAC-SHA-256 signature over an expiry timestamp keyed by the secret (Web Crypto, no packages).
2. `wrangler.toml` makes the Worker run first for every path while the gate is on (`run_worker_first = true`), and the gate serves static assets only after the cookie checks out, through the assets binding.
3. Failed attempts are limited per IP address and per minute in memory (the IP is not stored), with a generic failure message and a fixed delay.
4. The production guard refuses a production start with the gate switched on and `SITE_GATE_SECRET` missing or shorter than 20 characters, and with the gate off the Worker behaves exactly as before.
5. Tests: no cookie gives the gate page and a 401 on the API; a tampered or expired cookie is refused; the correct passphrase sets the cookie; a wrong one does not and is rate limited; the secret never appears in any response or log line (canary test).
6. A switch to turn the gate off for the public phase (a var, `SITE_GATE=off`), covered by a test, noted in `playbook/go-live.md` by a follow-up change.

## Checks

- `cd app && npm run ci`

## Out of scope

- Setting the secret (owner step, `wrangler secret put`).
- Any deploy.
