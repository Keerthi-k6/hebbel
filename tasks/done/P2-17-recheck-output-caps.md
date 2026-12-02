---
id: P2-17
title: The recheck role gets its own output cap, tiny replies and batching; "request too large" is permanent
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-16]
turn_budget: 50
---

From decision D-104, right after P2-16, before the P2 chain. The owner's `content:verify --force` run stopped on the recheck model: HTTP 429 "Request too large for qwen/qwen3.8-27b on OTPM: Limit 1000, Requested 1325" — one request alone exceeds the whole per-minute output limit, so retries cannot help. The P2-16 pacing and honest stop worked; the request size is the problem.

## Goal

The recheck role fits inside its model's output limits: its own cap, tiny ids-only replies, batched answers, per-role pacing, and a permanent stop on "request too large".

## Read first

- `ops/decisions.md` (D-104 — the five-part fix; D-098/D-102/D-103 for the constants and the P2-15/P2-16 machinery already in place)
- `app/tools/content/src/provider.ts` (MAX_COMPLETION_TOKENS shared by both roles; the per-role budget state from P2-16; errorFrom and the 429 classification)
- `app/tools/content/src/verify.ts` (the recheck request building, parseRecheck, RecheckUnavailableError)
- `app/tools/content/src/provider.test.ts`, `verify.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/verify.ts`, `app/tools/content/src/verify.test.ts`
- `app/tools/content/src/generate.test.ts` (the one shared-cap assertion only, under the D-063/D-066 standing permission: the recheck request's expected max_completion_tokens updated to RECHECK_MAX_COMPLETION_TOKENS, since the test pinned the shared-cap behaviour D-104 replaces)

## Acceptance criteria

- Per-role output caps: the recheck call sends its own max_completion_tokens (about 600, a named estimate, including the reasoning overhead; reasoning_effort low or none for this role); the generator keeps 8000. The cap is a per-role constant.
- Tiny replies: the recheck asks for ids only (the ids of supported answers, or a short JSON array), no explanations; a prompt with many answers splits into batches of about 4 to 6 answers per call so each reply stays small (the batch size a named constant, an estimate).
- Per-role pacing: the recheck paces by output tokens against the 1000-per-minute limit (the same budget code as P2-15/P2-16, with the role's own limits as constants).
- "Request too large" is permanent: a 429 whose message matches the too-large pattern (or whose requested exceeds the limit) is NOT retried; the run stops with a clear message naming the limit and the cap that was sent.
- Tests with the fake provider: a too-large 429 stops without retries (the failure path); batching splits a long answer list; the cap is applied per role (the generate cap unchanged).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing the recheck model (the fallback is a one-line constant and a new decision if this still fails), publishing any day, the P2 chain, any key handling.
