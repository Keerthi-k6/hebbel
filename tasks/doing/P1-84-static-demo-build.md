---
id: P1-84
title: Static demo build of the web app for GitHub Pages (fixture day, in-browser stand-in, no Worker)
phase: 1
workstream: ui
model: sonnet
risk: high
autonomy: L1
depends_on: []
turn_budget: 100
---

Agent: `builder-ui`. Schedule: tonight, wave A (start in the first free builder slot; disjoint from P1-73, P1-75 and P1-76). From the owner's goal of publishing v1 on a static host under the project path `/fly-through-demo/` while the Worker deploy waits. Risk is high because the fixture answers ship in the browser: that is acceptable only for this flagged demo build (anti-cheat rule, ADR-012: the server scores and accepted answers never reach the browser). The owner merges this one. Publishing the built folder is done by the queue session, not by this task. No deploy, no secrets, no new packages.

## Goal

`PUBLIC_STATIC_DEMO=1` builds the real web app into a plain `dist` folder that plays all seven fixture prompts with no Worker: the API client is replaced by an in-browser stand-in that serves the bundled fixture day and scores answers with the dev stub rules. The base path is configurable (default `/`, demo `/fly-through-demo/`), a visible line says it is a demo with sample prompts, pages stay noindex, and tests prove the demo holds only fixture content and that the flag cannot reach the real build.

## Read first

- `ops/decisions.md` (D-066, D-043, D-045b), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`, `docs/architecture/adr/006-judge-chain.md`, `docs/design/v9-spec.md` (section 9)
- `app/web/src/game/api/client.ts`, `index.ts`, `errors.ts` (the `ApiClient` interface the stand-in implements), `client.test.ts`
- `app/web/src/play/PlayIsland.tsx` (read only: it builds the client with `createApiClient` from `../game/api`; do not edit it, switch inside `game/api/index.ts`)
- `app/api/src/devstub.ts`, `devstub.test.ts` (the tier hash, share, the typo match and their constants), `app/api/src/judge.ts` (`FIXTURE_JUDGE_SCRIPT`), `app/api/src/project.ts`, `app/api/src/app.ts` (how `/day/*`, `/answer`, `/timeout` shape their replies and when a prompt locks), `app/api/src/content/days.ts`
- `content/fixtures/` (the fixture day: the only content the demo may bundle), `app/packages/contracts/src/api.ts`, `content.ts`
- `app/web/astro.config.mjs`, `app/web/package.json`, `app/web/src/layouts/Base.astro`, `app/web/src/layouts/SiteCopy.astro`, `app/web/src/layouts/site.ts`, `app/web/src/layouts/seo-build.test.ts` (the existing build test pattern), `app/web/src/play/vite-env.d.ts`

## Allowed files

- `app/web/src/game/api/index.ts`
- new files: `app/web/src/game/api/static-demo.ts`, `app/web/src/game/api/static-demo.test.ts` (the stand-in client)
- new files: `app/web/src/layouts/demo.ts`, `app/web/src/layouts/demo.test.ts` (flag reading, base path helper, the demo line text, the guard)
- new file: `app/web/src/layouts/demo-build.test.ts` (builds with and without the flag into temporary folders and scans the output)
- `app/web/astro.config.mjs` (the `base` option, the flag guard)
- `app/web/package.json` (the `scripts` block only: add `build:demo`; no dependency changes)
- `app/web/src/layouts/Base.astro` (the demo line and base-aware icon link), `app/web/src/layouts/SiteCopy.astro` (base-aware links)
- `app/web/src/play/vite-env.d.ts` (typing for the two env variables)

## Acceptance criteria

- Flag and base: the stand-in is selected only when `import.meta.env.PUBLIC_STATIC_DEMO === "1"`. The base path comes from `PUBLIC_BASE_PATH` (default `/`; the demo script sets `/fly-through-demo/`), normalised to a leading and trailing slash. `npm run build:demo -w @hebbel/web` sets both inline (no new package such as cross-env) and writes a plain `app/web/dist` folder.
- Stand-in client: implements the full `ApiClient` (`getToday`, `getDay`, `answer`, `timeout`, `report`, `health`). `getToday` and `getDay` return the fixture day as a public day (no accepted answers, no aliases) validated with `GetDayResponseSchema`. `answer` normalises, matches against the fixture prompt's accepted answers and aliases (same normaliser as the Worker), applies the dev stub's loose typo match and hash-based tiers for unlisted answers, keeps the scripted fixture replies (`bananas` hallucination, `elixir` fine, `asdfgh` no signal), allows up to 3 no-signal attempts, returns `locked` for a prompt already scored, and every reply is validated with `AnswerResponseSchema`. `timeout` returns a valid `signal_lost`. The rarity reveal is marked as an estimate, as the dev stub does. Locks live in memory and in one local-storage key; nothing else persists beyond the player state the game already keeps.
- Parity with the Worker rules: tests import `app/api/src/devstub.ts` (tests only, never the shipped code) and assert the stand-in's tier, share and typo match equal the Worker's for a list of answers (name the list, at least 12 answers including a typo, an alias, an unlisted answer and the three scripted ones). If the web app cannot import the shared scoring helpers without a package change, copy the small pure helpers into `static-demo.ts` and keep the parity test as the guard. If that still needs a dependency or a `tsconfig` reference change, stop and report: do not add a package.
- Demo line: with the flag, every page shows a visible line "This is a demo with sample prompts. Your scores stay on this device." (sentence case; a test asserts the exact text appears in the built home page and is absent without the flag).
- Noindex kept: the built demo pages keep `content="noindex, nofollow"` and `robots.txt` disallows everything (the existing default); a test asserts it for the demo build.
- Fixture content only: a build test scans the demo `dist` and asserts (a) the fixture day is present, (b) no string from any file in `content/days/`, `content/bank/` or `content/golden/` appears (read the directories when present; assert each file's identifying strings are absent; when a directory is empty or missing the test says so and still passes), (c) no key-like text (`gsk_`, `sk-`, `GROQ_API_KEY` values, `.dev.vars`), (d) no `app/api` Worker code (the strings `createApp`, `D1Database`, `wrangler`).
- Never in the real build: a build test without the flag asserts the output contains none of the fixture's accepted answers, none of the stand-in's marker string (name it, for example `__HEBBEL_STATIC_DEMO__`), and no demo line. A guard test asserts the flag together with `PUBLIC_SITE_INDEXABLE=true` makes the config throw, and that `PUBLIC_STATIC_DEMO` appears nowhere in `app/api/wrangler.toml`, any deploy script or CI workflow, and in `app/web/package.json` only inside `build:demo`.
- Base path correctness: in the demo build every asset, script and internal link that this task owns (`Base.astro`, `SiteCopy.astro`) starts with the base path. A test greps the built home page for root-absolute `href="/` and `src="/` that lack the base and lists any it finds; links in files owned by other tasks (for example `Landing.tsx`) are reported in the task's final message, not edited here.
- Existing behaviour: with no flag, `createApiClient` is exactly today's client (the existing client tests pass unchanged) and the dead branch is removed from the production bundle. `npm run ci` passes.

## Checks

- `cd app && npm run test -- web/src/game/api web/src/layouts`
- `cd app && npm run ci`
- Manual step for the owner's Mac (not run by the queue): `cd app && npm run build:demo -w @hebbel/web`, serve `app/web/dist` under `/fly-through-demo/` with any static server, and play seven prompts including a typo, a timeout and a nonsense answer.

## Out of scope

- Publishing, the demo repository, GitHub Pages settings (the queue session and the owner), the Worker, D1, any deploy, real judge providers, content from `content/days`, `content/bank` or `content/golden`, new packages, edits to `PlayIsland.tsx`, the contracts, links owned by other tasks.
