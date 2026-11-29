---
id: P1-53
title: Dev-only stub judge so the local game plays end to end without a Groq key
phase: 1
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-50, P1-51]
turn_budget: 70
---

Agent: `builder-api`. From the owner's finding that any answer not in the bank ends in "The judge is resting" (there is no Groq key yet, Q4), so the owner cannot play all seven prompts. The Groq key comes later; this stub must be switched off then (see the last acceptance bullet).

## Goal

When the local Worker runs with an explicit dev flag and no Groq key, an answer that the bank cannot match is accepted as a player-typed answer with a deterministic tier and a plausible rare share, so every answer produces a tier. The result is marked as a dev estimate. Production config can never turn it on.

## Read first

- `ops/decisions.md` (D-011 item 2, D-043, D-045, D-045b: listed answers only in public lists)
- `docs/architecture/adr/006-judge-chain.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`
- `app/api/src/judge.ts` (`buildJudge`, `FIXTURE_JUDGE_SCRIPT`), `app/api/src/app.ts` (the `/answer` route), `app/api/src/project.ts`, `app/api/src/rarity.ts`, `app/api/src/storage/d1.ts` (`createScoreCache`)
- `app/packages/scoring/src/judge/fixture.ts` (an unscripted answer returns `unavailable`, which is the cause of the dead end)
- `app/packages/contracts/src/config.ts` (the env schema is a plain `z.object`, so an unknown key such as `JUDGE_MODE` is stripped, not rejected; it needs no contract change if the Worker reads it from the raw env)

## Allowed files

- `app/api/src/**` (a new `devstub.ts` and its test; edits to `judge.ts`, `env.ts`, `project.ts`, `rarity.ts`, `app.ts` and their tests)
- `app/api/package.json` (the `dev` script only: add `--var JUDGE_MODE:dev-stub`)

`app/api/wrangler.toml` is not allowed: the flag must not live in the file that a deploy would read.

## Acceptance criteria

- The stub is on only when all three hold: the raw env has `JUDGE_MODE` exactly equal to `dev-stub`, `JUDGE_CHAIN` is exactly `fixture`, and `GROQ_API_KEY` is absent. Tests show it stays off when the chain names `groq` or `workersAi`, when a key is present, and when the flag has any other value. A test reads `wrangler.toml` and fails if `JUDGE_MODE` appears there. The flag is set only by the local `dev` script.
- Order of work does not change: the existing normalise and fuzzy match against the bank run first (alias, typo tolerance, accepted answers). The stub replaces only the judge call, and scripted fixture replies keep winning (`bananas` is a hallucination, `elixir` is fine, `asdfgh` is no signal, so the no-signal path stays testable).
- For any other answer the stub returns a valid verdict with a tier chosen from a hash of the normalised answer, never above `JUDGE_UNLISTED_MAX_TIER`. Weights lean to the rarer tiers so the game feels like it should (estimate, tune by playing): slop 20 percent, baseline 30, fine 30, emergent 20. The same answer gives the same tier and the same share across calls and restarts, and different answers differ. A string with no letters or digits stays no signal.
- The provider keeps the name `fixture` (the provider names are frozen in the contracts) and uses the model name `dev-stub-v1`, so provenance shows it.
- The reply marks itself: the explanation for a stub-scored answer ends with "Dev stub: the tier and the percentage are estimates for local play, not a real judgement." and `rarity.estimated` is `true` with a share from the hash (about 0.2 to 6 percent, estimate). If the explanation schema has a length limit that this breaks, stop and say so. The web client already prints "estimate" for `estimated: true`.
- No cache contamination: stub verdicts are never written to the persistent score cache, or the cache key carries the model so a Groq chain cannot read them. A test proves a real chain does not return a cached stub verdict.
- Stub-scored answers do not enter any public rarity list (D-045b: listed answers only).
- With the stub off, every existing test still passes unchanged: a judge outage still gives `judge_unavailable` and never counts as an attempt (D-043). A new test runs all seven fixture prompts with the stub on and gets a scored reply each time.
- The worker smoke test (`worker.smoke.test.ts`) still passes.

## Checks

- `cd app && npm run test -- api/src`
- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): restart `npm run dev`, type `fortranish99` for "Name a programming language" and see a card with the dev-stub line. Then start the Worker without the flag and see the old "judge is resting" behaviour.

## Out of scope

- The Groq provider, the key, any deploy or infrastructure change (owner gates).
- Changes to the contracts, to the fuzzy matching rules or to the scoring package.
- The play island behaviour while a judge is down (P1-54).
- Removal of the stub when the key arrives: the owner (or a later task) deletes the `--var JUDGE_MODE:dev-stub` flag from the dev script then. It is on the exit list for Phase 1.
