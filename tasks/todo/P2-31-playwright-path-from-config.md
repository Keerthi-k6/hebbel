---
id: P2-31
title: The Playwright browsers path and package presence resolve from the repo config, not the caller's environment
phase: 2
workstream: eval
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 40
---

From the owner, relayed by the corp session after the P2-29 e2e blockage. Twice now a green suite could not run: the P2-28 finish wedged for hours because the caller's environment did not set PLAYWRIGHT_BROWSERS_PATH (the config re-anchors relative values, but an unset variable leaves the worktree-local cache, which was empty), and the P2-29 e2e step could not run at all because @playwright/test had vanished from every reachable node_modules.

## Goal

An e2e run works from any checkout and any caller: the browsers path resolves from the repository, and a missing Playwright install fails with one clear line instead of a wedge or a silent skip.

## Read first

- `app/playwright.config.ts` (the current PLAYWRIGHT_BROWSERS_PATH re-anchoring from P1-48)
- `app/e2e/smoke/dev-server.mjs`, `app/e2e/play/dev-server.mjs`, `app/e2e/full/api-server.mjs` (the webServer entries and their startup messages)
- `app/package.json` (the test:e2e script)
- `ops/orchestrator-log.md` (the 2026-12-02 entries: the P2-28 finish wedge and the P2-29 blockage)

## Allowed files

- `app/playwright.config.ts`
- `app/package.json` (the test:e2e script line only)
- `app/e2e/**` (the dev-server scripts' startup and error messages)
- a new small guard script under `app/tools/` (for example `app/tools/ops/src/e2e-check.ts`) and its test

## Acceptance criteria

- Browsers path from the repo: the config resolves the browsers directory from the repository root (an absolute path derived from the config file's own location, with the existing relative-value re-anchoring kept), so an unset or worktree-relative PLAYWRIGHT_BROWSERS_PATH cannot point at an empty cache. If the resolved directory lacks the pinned browser build, the run stops before launching with one clear line naming the expected path and build.
- Package presence guard: `npm run test:e2e` first checks that @playwright/test resolves and that the pinned browser build exists, and fails with one clear line (what is missing, and the exact command that fixes it) instead of a webServer wedge or per-test launch errors. The guard is a unit-tested pure function plus a thin CLI hook.
- The unit tests cover the path resolution (repo root, worktree, unset variable) and the guard's messages; `npm run ci` passes. The full e2e suite is not a check for this task (the package may still be unavailable on this Mac); the guard's behaviour on a missing package is what the unit tests prove.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools`
- `cd app && npm run ci`

## Out of scope

- Installing Playwright or its browsers (the registry is unreachable from this Mac; the owner restores the package when the network allows), changing any spec, the P2-18 id, any deploy.
