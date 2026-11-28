---
id: P1-07
title: Groq and Workers AI judge providers
phase: 1
workstream: scoring
model: sonnet
risk: high
autonomy: L1
depends_on: [P1-06]
turn_budget: 60
---

## Goal

Implement the `groq` and `workersAi` providers behind the judge interface.

## Read first

- `../contracts/judge.ts`, `../contracts/config.ts`, `../adr/006-judge-chain.md`, Groq's and Cloudflare's current API docs

## Allowed files

- `app/packages/scoring/src/providers/groq*`, `app/packages/scoring/src/providers/workers-ai*`, their tests and recorded fixtures

## Acceptance criteria

- Groq adapter: calls the chat completions endpoint with JSON output requested, validates the reply against the judge output schema, maps HTTP 429 to `rate_limited` with the retry-after value, maps other failures to `unavailable`.
- Workers AI adapter: uses the `AI` binding when present, same validation and failure mapping; skipped cleanly when the binding is absent (Phase 1).
- The API key is read from the environment passed in, never logged, never included in errors.
- Contract tests run against recorded responses (good, malformed, rate limited, timeout). One live smoke test runs only when `GROQ_API_KEY` is set and is skipped otherwise.
- If Q4 is unanswered (no key), finish everything except the live smoke test and note it in the audit entry.

## Checks

- `cd app && npm run ci`

## Out of scope

- Choosing the production models (the evaluation decides).
