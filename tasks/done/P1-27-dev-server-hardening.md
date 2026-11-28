---
id: P1-27
title: Dev server hardening (secret files)
phase: 1
workstream: ui
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-25]
turn_budget: 30
---

From the P1-22 security review and decision D-023. The dev server runs with `--host 0.0.0.0` in the container so the forwarded port works. Vite's default file deny list covers `.env` and `.env.*` but not `.dev.vars`, so a program that can reach port 4321 could request `/@fs/` paths under `app/` and read a key file. No key file exists yet. It must merge before the owner creates `app/api/.dev.vars`.

## Goal

Make the dev server refuse to serve secret files, whatever the host setting.

## Read first

- `ops/reviews/P1-22.md` (the non-blocking finding on the dev server)
- `app/web/astro.config.mjs`
- `docs/architecture/04-threat-model.md` (T3, secrets)

## Allowed files

- `app/web/astro.config.mjs`
- `app/web/src/dev-server-config.test.ts` (new)

## Acceptance criteria

- `vite.server.fs.deny` in the Astro config lists `**/.dev.vars`, `**/.dev.vars.*`, `**/.env`, `**/.env.*`, `**/*.pem` and `**/*.key`, keeping Vite's own defaults.
- A test imports the config and asserts each of those patterns is in the deny list, and that removing one makes the test fail.
- If the dev server can be started in the container, request `/@fs/` for a throwaway file named `.dev.vars` placed in a temp folder under `app/` and confirm it is refused (403), then delete the file. If it cannot be started, say so.
- No change to the production build output.

## Checks

- `cd app && npm run ci`

## Out of scope

- The dev server host setting, the API, and any real secret file.
