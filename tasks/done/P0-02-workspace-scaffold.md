---
id: P0-02
title: Workspace scaffold
phase: 0
workstream: phase-0
model: sonnet
risk: low
autonomy: L1
depends_on: [P0-01]
turn_budget: 60
---

## Goal

Create the npm workspace at `app/` with strict TypeScript, Biome, Vitest and the base scripts, with every cache kept inside the repository.

## Read first

- `../adr/011-tooling-and-tests.md`, `../adr/001-everything-in-game-folder.md`
- `../00-overview.md` (folder layout)

## Allowed files

- `app/**` (new)
- `.gitignore` (new)
- `content/.gitkeep`, `tasks/.gitkeep`, `ops/.gitkeep`, `playbook/.gitkeep` (new)

## Acceptance criteria

- `app/package.json` defines workspaces `web`, `api`, `packages/*`, `packages/renderers/*`, `tools/*`, with placeholder packages that build.
- `app/web` is an Astro project with a React island and Tailwind CSS v4 (ADR-002), showing a placeholder page that builds. Motion is added when the interface work starts (P1-10).
- The repository root is `game/hebbel/` (ADR-001); `game/hebbel/README.md` exists with a short description and links into `docs/`.
- `tsconfig.base.json` with `strict: true`; `tsc -b` succeeds.
- `biome.json` configured; `npx biome check .` passes.
- Vitest runs one passing placeholder test.
- Scripts `ci`, `test`, `lint`, `typecheck` exist. `ci` runs lint, type check and tests (secret scan and audit are added by P0-07).
- `app/.npmrc` and scripts keep the npm cache in `app/.cache/npm`. Installing does not create files outside the repository (apart from git's own `.git` folder). Any exception is listed in the task's audit entry.
- `.gitignore` covers: `node_modules/`, `.cache/`, `.wrangler/`, `.dev.vars`, `.env*`, `dist/`, `.worktrees/`, `ops/STOP`, `content/staging/`, `*.log`.
- Direct dependencies use exact versions. The lockfile is committed.

## Checks

- `cd app && npm ci && npm run ci`

## Out of scope

- Hooks, agents, CI scripts beyond the base (later tasks).
