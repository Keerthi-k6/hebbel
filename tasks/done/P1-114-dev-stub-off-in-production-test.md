---
id: P1-114
title: A test that fails if the dev stub judge can be enabled outside dev
phase: 2
workstream: api
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-113]
turn_budget: 30
---

## Goal

Per D-067b and D-048 Q4: the dev stub judge (local play without a key, P1-53) must be impossible to enable outside the local dev script. This task extends the existing guard so a test fails if `JUDGE_MODE dev-stub` can be enabled outside dev — in any wrangler environment, in any deployed config, or through a second occurrence of the flag anywhere in the deploy-facing configuration.

## Read first

- `ops/decisions.md`: D-048 (Q4: the dev stub is switched off by removing `JUDGE_MODE dev-stub` from the `app/api` dev script), D-067b, D-096 (the dev stub must be off in production)
- `app/api/src/devstub.ts` (the `devStubEnabled` gate: the exact flag, a fixture chain and no Groq key)
- `app/api/src/devstub.test.ts` (the existing guards, including "wrangler.toml never carries the flag")
- `app/api/package.json` (the dev script, read only), `app/api/wrangler.toml` (after P1-113, read only)
- `playbook/go-live.md` (step 10: the owner removes the flag from the dev script at key time)

## Allowed files

- `app/api/src/devstub.test.ts`

## Acceptance criteria

- The test asserts that `app/api/wrangler.toml`, in every environment block including the production block from P1-113, contains no `JUDGE_MODE` and no `fixture` `JUDGE_CHAIN`.
- The test asserts that the string `dev-stub` appears in the deploy-facing configuration only in the `dev` script of `app/api/package.json` (the single `--var JUDGE_MODE:dev-stub` occurrence). It scans `app/api/wrangler.toml`, `app/package.json`, `app/api/package.json` and `app/web/package.json`; zero occurrences also passes, so the runbook's step 10 (the owner removes the flag at key time) does not break the test.
- The existing `devStubEnabled` guards stay and keep passing: off for any flag value other than the exact string, off for a non-fixture chain, off when a Groq key exists.
- Failure paths, each planted once and shown to fail the test: `JUDGE_MODE` added to the production environment block; a second `dev-stub` occurrence in any of the scanned config files; a `fixture` chain in the production block.
- A comment in the test names the owner step it guards: removing `--var JUDGE_MODE:dev-stub` from the dev script in `app/api/package.json` when the Groq key arrives (D-048 Q4, runbook step 10).

## Checks

- `cd app && npm run test -- api/src/devstub.test.ts`
- `cd app && npm run ci`

## Out of scope

- Editing `app/api/package.json` (the flag removal happens at key time and is the runbook's step 10, owner-timed).
- Any change to `devstub.ts` behaviour, the dev script, the contracts, or the production config itself (P1-113 owns `wrangler.toml`).
- Every owner-only runbook step (the key, the secrets, the deploy).
