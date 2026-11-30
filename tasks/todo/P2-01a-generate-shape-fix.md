---
id: P2-01a
title: content:generate produces a schema-valid seven-prompt day with a reasoning model
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-00]
turn_budget: 60
---

From decision D-101, first in the queue before the P2 chain. The owner's re-run of content:generate with a valid key (the preflight passed, the key check 200) failed the content schema: `prompts: Too small: expected array to have exactly 7 items`, nothing staged. The authentication and the model are fine; the generated answer has the wrong shape.

## Goal

content:generate reliably produces a schema-valid seven-prompt day with gpt-oss-120b, with per-attempt diagnostics and a repair path, and never writes a partial day to staging.

## Read first

- `ops/decisions.md` (D-101 — the likely causes in check order and the fix; D-098 for the model constants)
- `app/tools/content/src/provider.ts` (the request body: max_completion_tokens, reasoning_effort, response_format; stripReasoning; the 429 backoff from P2-00)
- `app/tools/content/src/generate.ts` (the day assembly, the schema validation, the staging write)
- `app/tools/content/src/cli.ts` (the generate entry, the preflight)
- `app/packages/contracts/src/content.ts` (the day schema: seven prompts, the answer shapes)
- `app/tools/content/src/provider.test.ts`, `pipeline.test.ts` (the fake-provider test patterns)

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts` (new or existing)
- `app/tools/content/src/cli.ts`
- `app/tools/content/src/pipeline.test.ts`

## Acceptance criteria

- The token limit: max_completion_tokens raised to a safe value for seven prompts with twelve answers each (several thousand — name the constant, an estimate), with the low reasoning effort already set; a truncated reply (finish_reason "length") is detected and handled, not parsed into a partial day.
- The response format: JSON mode (response_format json_object or json_schema where the API supports it) so the parser cannot take only the first object.
- The shape: EITHER one call per prompt (seven calls per day, one per category slot, assembled into the day — which also stays under the free-tier token-per-minute limit and makes a retry cheap) OR one call with a repair path: on a count or schema failure retry up to three times with feedback naming what was wrong ("you returned N prompts, return exactly 7"), keeping the draft closest to valid. Never write a partial day to staging.
- The diagnostics: for each attempt print, without any secret, the model id, the finish reason, the token usage and the number of prompts returned; the same numbers in the failure message.
- The 429 backoff (from P2-00) covers the new call pattern; the pacing constant adjusts if the call count changes.
- The verify model (qwen3.8-27b) gets the same finish-reason check.
- Tests with the fake provider: a reply with five prompts then seven (the repair works); a truncated reply (finish_reason length) then a good one; a reply with reasoning text around the JSON; three failures give a clear error and nothing in staging (the failure path).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- The live run itself (the owner re-runs it after the merge), the fixture refresh (P1-119), the P2 chain, any key handling.
