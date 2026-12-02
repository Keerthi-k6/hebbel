---
id: P1-120
title: Local play stays alive: the ALLOW_FIXTURE_DAY dev-only flag
phase: 1
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-118]
turn_budget: 30
---

From decision D-100 (item 3) and D-099b. The P1-118 gate means a developer with a Groq key in the local dev vars and no published days bundled has nothing to play locally. The fix: an explicit dev-only flag.

## Goal

The local dev script passes ALLOW_FIXTURE_DAY=1 (via `wrangler dev --var`, never in wrangler.toml, never in the production environment); the fixture gate honours it; production is provably unaffected.

## Read first

- `ops/decisions.md` (D-100 item 3, D-099b)
- `app/api/src/content/days.ts` (the allowFixture flag from P1-118), `app/api/src/app.ts` (rt.localPlay)
- `app/api/package.json` (the dev script), `app/api/wrangler.toml` (read only — the flag must never appear)
- `app/api/src/app.test.ts`, `devstub.test.ts`, `worker.smoke.test.ts` (the LOCAL_PLAY harness patterns)

## Allowed files

- `app/api/src/content/days.ts`, `app/api/src/content/days.test.ts`
- `app/api/src/app.ts`, `app/api/src/app.test.ts`
- `app/api/package.json` (the dev script line only)
- `app/api/src/devstub.test.ts`, `app/api/src/worker.smoke.test.ts` (the harness env only)

## Acceptance criteria

- The local dev script passes ALLOW_FIXTURE_DAY=1 via `wrangler dev --var`; the fixture gate treats the flag as an additional allow signal (the stub signal AND the flag, or the flag alone with the stub — name the choice and its rationale; the safest is: the fixture stands in when (the stub signal OR the flag) AND the day would otherwise be missing).
- A test fails if ALLOW_FIXTURE_DAY appears in wrangler.toml or in any production deploy path.
- Production is unaffected: no JUDGE_MODE, no flag, the P1-118 production-shape tests all keep passing.
- The keyed-local case works: with a Groq key in the dev vars, the stub is off, but the flag lets the fixture day stand in for local play.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api/src`
- `cd app && npm run ci`

## Out of scope

- Dropping JUDGE_MODE from the dev script (D-100 says not yet), the content run, the P2 chain.
