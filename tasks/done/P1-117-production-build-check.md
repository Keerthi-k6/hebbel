---
id: P1-117
title: Production build check: the site builds for the Worker routes, private URL, no demo flag
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 40
---

## Goal

The production web build the owner runs at go-live (runbook step 8: `PUBLIC_SITE_URL=<private url> npm run build -w @hebbel/web`) is checked by tests: it builds for the Worker's static assets on the same origin, keeps the private-URL behaviour (noindex, robots disallow, placeholder origin handling), and ships no demo flag and no fixture answers.

## Read first

- `playbook/go-live.md` (step 8 and the hosting recommendation: one origin, the Worker serves the built site)
- `ops/decisions.md`: D-096 (the demo build is not published; the site stays private), D-050 (PUBLIC_SITE_URL and PUBLIC_SITE_INDEXABLE at the deploy gate)
- `app/web/astro.config.mjs` (the demo guard, the base path, the pinned defines)
- `app/web/src/layouts/site.ts`, `app/web/src/layouts/demo.ts`, `app/web/src/layouts/Base.astro`
- `app/web/src/layouts/seo-build.test.ts`, `app/web/src/layouts/demo-build.test.ts`, `app/web/src/layouts/site.test.ts`
- `app/api/wrangler.toml` (after P1-113: the assets directory this build must fill, read only)

## Allowed files

- `app/web/src/layouts/**`
- `app/web/astro.config.mjs` (only if the production build needs a pinned define; the demo defines and the dev-server deny list stay untouched)

## Acceptance criteria

- A production build with `PUBLIC_SITE_URL` set (a placeholder origin in tests, for example `https://hebbel-api.example.workers.dev`) and `PUBLIC_SITE_INDEXABLE` unset:
  - every page is `noindex, nofollow`;
  - `robots.txt` disallows everything and names the sitemap at the set origin;
  - the sitemap and canonical URLs use the set origin;
  - no built page, sitemap or robots file contains a fixture answer (the existing leak guard);
  - the static-demo stand-in module and its bundled fixture day are absent from the bundle (`PUBLIC_STATIC_DEMO` unset).
- A build without `PUBLIC_SITE_URL` keeps the placeholder origin and stays noindex (the existing behaviour; extend the coverage to the built output if it only covers the helper).
- The build output directory matches the assets directory in the production wrangler config from P1-113 (a test asserts the two paths agree, reading `app/api/wrangler.toml`; no edit to it).
- Failure paths, each planted once and shown to fail a test: a build with `PUBLIC_STATIC_DEMO=1` and `PUBLIC_SITE_INDEXABLE=true` fails the demo guard (existing, keep passing); a planted fixture answer in a built page fails the leak check (existing, keep passing); a page missing the noindex meta fails.
- The demo build script (`build:demo`) is unchanged and its tests keep passing; the demo build is not published (D-096).

## Checks

- `cd app && npm run test -- web/src/layouts`
- `cd app && npm run ci`

## Out of scope

- The owner's build and deploy (runbook steps 8 and 9), Lighthouse (owner step 11, optional), going public (`PUBLIC_SITE_INDEXABLE=true`, the Pages repo, the absolute API base and CORS).
- PNG share images (a rasteriser dependency is an owner gate, D-066), the Worker config (P1-113), the og route mount (P1-113).
