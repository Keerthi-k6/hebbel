---
id: P2-12
title: Cross-origin option for GitHub Pages (parked)
phase: 2
workstream: api
model: sonnet
risk: high
autonomy: L0
depends_on: [owner-decision-github-pages]
turn_budget: 50
---

Parked. This file is the record only and is not in `tasks/todo/`. It starts only if the owner chooses the GitHub Pages split (a public repo called hebbel holding built files, the API on a workers.dev address) for the public phase. The recommended private-phase design is one origin on Cloudflare and needs none of this. Starting it needs an owner message that names the decision, and a new copy in `tasks/todo/`.

## Goal

Let a site served from one origin call the API on another: an exact-origin CORS allowlist on the Worker, a client with a configurable API base URL and no proxy, and a content security policy that names that API origin.

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (section 1)
- `app/api/src/app.ts` (middleware), `app/api/src/prodguard.ts`, `app/web/src/game/api/client.ts` and `index.ts` (`API_BASE_PATH`, `credentials: "same-origin"`), `app/web/astro.config.mjs`, `app/web/src/build/headers.ts`
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`, `docs/architecture/adr/004-api-and-hosting.md`

## Allowed files

- `app/api/src/cors.ts` (new), `app/api/src/cors.test.ts` (new), `app/api/src/app.ts`, `app/api/src/app.test.ts`, `app/api/wrangler.toml`
- `app/web/src/game/api/client.ts`, `app/web/src/game/api/client.test.ts`, `app/web/src/game/api/index.ts`
- `app/web/src/build/headers.ts`, `app/web/src/build/headers.test.ts`, `app/web/package.json`

## Acceptance criteria

1. The allowed origin is one value read from the raw env (`ALLOWED_ORIGIN`, not part of the frozen config), an exact `https://` origin with no wildcard. The Worker answers preflight for `/api/v1/*` for that origin only, with `access-control-allow-origin` set to it, `vary: origin`, methods `GET, POST, OPTIONS`, headers `content-type, x-hebbel-session` (the real `SESSION_HEADER`), no credentials, and a max age of at most one day. Any other origin gets no CORS headers. The production guard refuses a wildcard, an `http://` origin or an empty value when the cross-origin option is on.
2. The client reads `PUBLIC_API_BASE` (empty means the relative path, as today) and sends no cookies cross-origin. A test shows the same-origin default is unchanged.
3. The CSP `connect-src` becomes `'self'` plus the one API origin, from the same variable; no other origin is added.
4. The Access gate does not cover a cross-origin site, so the owner must accept in writing that the public repo is public from the first push, or this option is not used in the private phase.
5. Tests include a preflight from an allowed and a disallowed origin, a request with no Origin header, and a wildcard refused by the guard.

## Checks

- `cd app && npm run ci`

## Out of scope

- Creating the public repo or pushing built files (owner step).
- Any deploy.
