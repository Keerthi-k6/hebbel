---
id: P1-25
title: Web dependency upgrade (audit findings)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-10]
turn_budget: 60
---

From decision D-014. `npm audit` reports Astro (critical), sharp (high) and esbuild (low). The owner accepted the findings for the interval (see `ops/security/2026-11-28-dependency-audit-acceptance.md`) and approved this upgrade before P1-14.

## Goal

Clear the dependency audit findings without breaking the web build, the tests or the React island, keeping every direct dependency at an exact version.

## Read first

- `ops/security/2026-11-28-dependency-audit-acceptance.md`, `docs/architecture/adr/011-tooling-and-tests.md`
- `app/package.json`, `app/web/package.json`, `app/web/astro.config.mjs`

## Allowed files

- `app/web/package.json`, `app/web/astro.config.mjs`
- `app/package.json` (dependencies and the `vite` pin only)
- `app/package-lock.json`
- `app/web/src/**` (only what the upgrade forces)
- `playbook/isolation.md` (the Node version note)

## Acceptance criteria

- `npm audit --omit=dev` no longer reports a critical or high finding. List what remains, if anything, with a reason.
- Astro is at 7.4.13 or later, with the matching `@astrojs/react`, `sharp`, `esbuild`, `@tailwindcss/vite` and `tailwindcss` versions that install without peer conflicts. All direct dependencies stay at exact versions (ADR-011).
- The root `vite` pin added during Phase 0 (it kept Tailwind working with Astro 6) is kept only if it is still needed. If not, remove it and say so.
- `npm run build` in `app/web` succeeds, the placeholder or interface page renders, the React island hydrates, and `npm run ci` passes.
- The Node version the new Astro needs is recorded in `playbook/isolation.md`, and the dev container's Node meets it. If the Mac's Node is older (it was 22.17.1), say that merges and `npm run ci` on the Mac may need the container.
- Run this task on its own: no other task that changes `app/package-lock.json` may be in progress.

## Checks

- `cd app && npm ci && npm run ci`
- `cd app && npm run build`

## Out of scope

- Any change to the game, the renderers or the API.
