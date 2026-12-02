---
id: P2-00
title: Groq model swap: the retired model replaced, one constant per role, preflight and backoff
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 60
---

From decision D-098, first in the queue before P2-01 and before the owner's content run. Groq retired llama-3.3-70b-versatile for free and developer keys on 2026-08-16 (content:generate failed with HTTP 404). The live model list from the owner's key: qwen/qwen3.8-27b, openai/gpt-oss-120b, openai/gpt-oss-20b, openai/gpt-oss-safeguard-20b, allam-2-7b.

## Goal

The three roles use live models, each a constant in one place, with a preflight that catches a retirement in one second and a backoff that survives the free tier.

## Read first

- `ops/decisions.md` (D-098 — the roles and the rules; D-100 for the smol-toml precedent: no new dependencies)
- `app/tools/content/src/provider.ts` (GROQ_MODEL at line 23, the model call, the error surface)
- `app/tools/content/src/cli.ts`, `pipeline.ts` (the generate and verify entry points where the preflight hooks in)
- `app/tools/eval/src/chain-spec.ts` (the groq:<model> chain format), the eval default chain
- `app/api/wrangler.toml` (the judge chain setting; the production block may not exist on this base — see the criteria)
- `playbook/go-live.md` (sections 2 and 5), `docs/architecture/adr/006-judge-chain.md` (the model note), `tasks/todo/P1-18-phase-1-exit.md` (the exit list)

## Allowed files

- `app/tools/content/src/provider.ts`, `app/tools/content/src/provider.test.ts`
- `app/tools/content/src/cli.ts`, `app/tools/content/src/pipeline.test.ts`
- `app/tools/eval/src/chain-spec.ts`, `app/tools/eval/src/chain-spec.test.ts` (the default chain only)
- `app/tools/eval/src/cli.ts` (the preflight call only, under the D-063/D-066 standing permission: call preflightChain after buildProviders; the hardcoded fixture fallback stays — making a bare npm run eval require a key is an owner decision)
- `app/api/wrangler.toml` (the judge chain line only)
- `playbook/go-live.md`, `docs/architecture/adr/006-judge-chain.md`, `tasks/todo/P1-18-phase-1-exit.md` (the doc lines only)

## Acceptance criteria

- The roles, each a named constant in one place: content generation `openai/gpt-oss-120b`; content verification `qwen/qwen3.8-27b` (a different family from the generator, so the check is independent); the live judge `openai/gpt-oss-20b` (the default, pending the live eval). The eval's default chain and the wrangler.toml judge chain carry the judge constant; if the production block is not on this base, set the line where the chain lives and record in the final message that P1-113's placeholder takes `groq:openai/gpt-oss-20b` at its merge.
- Reasoning models: request low reasoning effort and a JSON answer where the API supports it; never put reasoning text in the output or the logs; parse defensively (strip any reasoning field before use).
- The preflight: content:generate, content:verify and the eval list the models with the key before any work and stop with a clear message naming the configured model id and the ids on offer when it is missing. Tests use the fake provider only; no key anywhere.
- The backoff: the generator paces its calls and retries with backoff on 429 (the free-tier limits), with the retry policy a named constant.
- No new dependency (D-100's precedent): the TOML and JSON handling use what is already there.
- The docs: go-live.md sections 2 and 5, the judge ADR's model note, and the P1-18 exit list updated with the new model ids.
- Failure paths: a missing model in the preflight list stops with the message (tested against the fake provider's list); a 429 triggers the backoff (tested with the fake provider's clock); a reasoning field in a reply is stripped (tested).
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content tools/eval`
- `cd app && npm run ci`

## Out of scope

- The live eval itself (the owner runs it from the runbook), the fixture source refresh (its own task), the local-play flag (its own task), any deploy or key handling.
