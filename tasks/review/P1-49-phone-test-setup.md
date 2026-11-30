---
id: P1-49
title: Local phone test setup (same Wi-Fi, dev only)
phase: 1
workstream: ui
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-43, P1-47]
turn_budget: 50
---

Agent: `builder-ui`, with a mandatory security review. From D-039: the owner wants to play the whole flow on their phone from the Mac. This is local development only. It deploys nothing, buys nothing and creates no infrastructure. The owner merges it (high risk, because it widens who can reach the dev server).

## What stands in the way

- The dev server runs inside the dev container, and the container publishes ports on the Mac's `127.0.0.1` only (`.devcontainer/devcontainer.json`, `appPort`). A phone cannot reach that, whatever Astro binds to. The Mac's Node is too old for Astro 7 (`playbook/isolation.md`), so running the server on the Mac is not an option.
- Changing `appPort` changes the isolation boundary (ADR-015). That edit is the owner's. This task writes the exact change and the steps, and does not touch `.devcontainer/`.
- Vite's default file access root is the npm workspace root, `app/`. Today `server.fs.deny` blocks secret patterns, but `app/api/src/content/bundled.generated.ts` (the day's accepted answers, base64) and `app/api/.cache/` (local database state) are not denied. On `127.0.0.1` that was acceptable. On a Wi-Fi network anyone could fetch them through `/@fs/`. That would leak answers, so it must be closed before the port is opened.

## Goal

Make `npm run dev:lan` serve the web app and the proxied API safely enough for a phone on the same Wi-Fi, and write down how to set it up, how to undo it and what it exposes.

## Read first

- `ops/decisions.md` (D-023, D-029, D-039)
- `playbook/isolation.md` (Ports), `docs/architecture/adr/015-isolation-and-security-audit.md`, `docs/architecture/04-threat-model.md`
- `app/web/astro.config.mjs`, `app/web/src/dev-server-config.test.ts`, `app/api/RUNBOOK.md`
- `app/web/src/game/api/` (the proxy from P1-43)

## Allowed files

- `app/web/astro.config.mjs`
- `app/web/src/dev-server-config.test.ts`
- `app/web/package.json` (scripts only)
- `app/package.json` (scripts only)
- `playbook/phone-testing.md` (new)
- `playbook/isolation.md` (the Ports section only)
- `app/api/RUNBOOK.md` (a short pointer to the playbook page)

## Acceptance criteria

- `npm run dev:lan` from `app/` starts the API and the web dev server, with the web server listening on all interfaces inside the container. `npm run dev` stays as it is.
- The Worker (port 8787) is not reachable from the network. The phone reaches it only through the Astro proxy from P1-43, so there is no CORS header and no change to the Worker. The docs say the container's port 8787 stays published on `127.0.0.1`.
- `vite.server.fs.allow` is narrowed to `app/web`, `app/packages` and `app/node_modules`, and `fs.deny` additionally covers `**/bundled.generated.ts`, `**/.cache/**` and `**/api/src/**` (not a bare `**/api/**`, which would also match the web app's own `src/game/api/` client). The config test proves the allow list excludes `app/api`, `app/tools` and the repository root, and that every deny pattern is present. Failure path: a test that a path under `app/api/src/content/` is not allowed.
- `server.allowedHosts` is never `true`. Browsers reach the server by IP address, which Vite allows by default. An optional single host name can be set with an environment variable (`HEBBEL_DEV_HOST`) for people who use a `.local` name, and the test covers set and unset.
- No Content-Security-Policy is added to the dev server. The page says why: the production policy belongs to P1-19 and Phase 2 (with `connect-src 'self'`, since the API is same-origin), and a permissive dev policy would only mislead. The test confirms no `Access-Control-Allow-Origin` header is sent by the dev server.
- `playbook/phone-testing.md` holds, in order: the owner step (the exact `appPort` line to publish only 4321 on the network, either `0.0.0.0:4321:4321` or the Mac's own address in the form `<address>:4321:4321`, and a container rebuild); how to find the Mac's address; starting `npm run dev:lan`; the URL for the phone; the macOS firewall prompt for the container runtime; what to do when the router isolates Wi-Fi clients (guest networks do); and how to undo it (restore `127.0.0.1:4321:4321` and rebuild). Port 8787 stays on `127.0.0.1`.
- The same page has a security section that says in plain words: anyone on the same network can open the game and call the API through the proxy for as long as the port is published; there is no login and no encryption (plain `http`); no secrets are served (the deny and allow lists, and `app/api/.dev.vars` is never created while the port is open); use it on a home network, not a public one; stop and revert when done; nothing is deployed, no cloud account, no domain.
- The same page lists what a phone on `http://<address>` does not have, because the page is not a secure context: `crypto.randomUUID`, `crypto.subtle`, `navigator.clipboard`, `navigator.share` and service workers. It names the code that must cope (the session id in P1-43, Copy and Share in P1-46), and says that the `cf-connecting-ip` header is missing locally, so all devices share one address bucket for the per-address rate limit.
- `playbook/isolation.md` Ports section links to the new page and says the default stays loopback only.

## Checks

- `cd app && npm run ci`
- Manual step for the owner (not run by the queue): apply the `appPort` change, rebuild the container, run `npm run dev:lan`, open the URL on the phone, and confirm that `http://<address>:4321/@fs/workspace/app/api/src/content/bundled.generated.ts` returns 403 or 404 from the phone and that `http://<address>:8787/` does not answer.

## Out of scope

- Editing `.devcontainer/` (owner step), the firewall script, hosting, tunnels, a public URL, TLS, or any deploy. Those are L3 and Phase 2.
- The API client and the proxy itself (P1-43).
