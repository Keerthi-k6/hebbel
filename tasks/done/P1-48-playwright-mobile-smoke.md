---
id: P1-48
title: Playwright setup and mobile smoke checks on the lab page
phase: 1
workstream: eval
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-47]
turn_budget: 60
---

Agent: `builder-eval`. From D-039 (mobile first). Lockfile order: this task adds a dev dependency, so run it alone. The full end-to-end suite stays in P1-16.

## Goal

Set up Playwright for the repository and add a few real-browser smoke checks at 390 wide with touch, run against the dev lab page, so layout and scene problems on a phone are caught by a command and not only by eye.

## Read first

- `ops/decisions.md` (D-009, D-039)
- `docs/architecture/02-test-plan.md`, `docs/architecture/adr/011-tooling-and-tests.md`
- `playbook/isolation.md` (the firewall allow list and the cache volumes), `.devcontainer/devcontainer.json`
- `app/web/src/lab/` (from P1-47, including the `window.__hebbelLab` handle)

## Allowed files

- `app/playwright.config.ts` (new)
- `app/e2e/smoke/**` (new)
- `app/package.json` (the `test:e2e` script and the `@playwright/test` dev dependency only)
- `app/package-lock.json` (the `@playwright/test` and `playwright-core` entries only)
- the dev lab stylesheet's `.lab-gallery` positioning rule only (one declaration, granted by the queue session under the D-063/D-066 standing permission: the new smoke checks caught the lab gallery overlaying the first screen — .hb-hero is position:absolute so the in-flow gallery starts at the page top, dims the HUD and intercepts pointer events, contradicting P1-47's own "below the first screen" and "page scroll works" criteria; the fix is the one declaration that offsets the gallery below the first screen, e.g. margin-top of the --hb-vh variable, in the lab's own stylesheet — dev tool only, never the game). Ratified deviation by the queue session: the declaration landed on `.lab-page { padding-top: var(--hb-vh, 100dvh); }` instead — the builder measured that margin-top collapses up through the empty .hb-root wrappers (dragging the absolute hero down) and a relative `top` is not counted in scrollable overflow, so the granted selector cannot work; same file, same one-declaration size, same intent.

## Acceptance criteria

- `@playwright/test` is a dev dependency with an exact version pin (ADR-011). The security review checks the package, its licence and its install scripts.
- Two projects: `mobile` (390 by 844, touch, mobile user agent, Chromium) and `desktop` (1440 by 900). A web server entry starts the Astro dev server for the run, and the run uses the fixture content.
- Smoke checks, each in both projects where it makes sense: the lab page loads with no console error other than a missing favicon; no horizontal scroll (`scrollWidth` equals the viewport width) at 390; the scene canvas fills the viewport; a touch tap on Play batch runs a batch and the hooks fire in the order route, signal, backward; a vertical swipe over the scene scrolls the page; with WebGL disabled the tunnel kind reads `2d` and the batch still completes; every interactive control is at least 44 by 44 pixels at 390.
- Browsers: the install path is `app/.cache/ms-playwright` (set with `PLAYWRIGHT_BROWSERS_PATH`), inside the repository. The dev container mounts a volume at `~/.cache/ms-playwright` instead, which is outside the repository, and the firewall may refuse the Playwright download host (D-009 found no browser in the container). If the browser cannot be installed inside the repository within the firewall rules, stop and say so in the final message. Do not widen the firewall, do not install anything outside the repository.
- `test:e2e` is not part of `npm run ci` (local only until Q1).
- The suite passes three times in a row.

## Checks

- `cd app && npm run test:e2e`
- `cd app && npm run ci`

## Out of scope

- The full-round scenarios (P1-16), CI execution, and any change to the app code. If a check finds a bug, report it in the final message.
