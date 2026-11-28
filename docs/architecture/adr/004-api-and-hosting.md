# ADR-004: API and hosting

Status: accepted on 28 November 2026. Local only until Phase 2.

## Context

The game needs a small HTTP API: today's prompts, scoring an answer, a timeout reveal, a report button and a health check. It must cost nothing at launch scale, keep the model key server-side, and run locally in Phase 1 without a cloud account.

## Decision

- Cloudflare Workers for the API, with the Hono router (small, typed, made for Workers). Static assets for the web app are served from Cloudflare too.
- Phase 1 runs it locally with `wrangler dev` and local D1. No account is needed for that mode. Workers AI is the exception, because it always calls Cloudflare, so Phase 1 uses Groq and the fixture judge only.
- Versioned paths under `/api/v1/`. Contract in `../contracts/api.ts`.
- Every request body is validated against the contract schema. Unknown fields are rejected.
- The day boundary is 00:00 UTC (provisional default). Answers for the previous day are accepted for a 10-minute grace window so players are not cut off mid-round.
- Responses for today's prompts are cacheable until the next reset. Answer responses are never cached by the edge.

## Alternatives considered

- Vercel with Supabase: also free to start, but two providers to manage.
- Netlify functions: fine, but no built-in SQLite store or AI binding.
- A long-running server: costs money and needs patching.

## Consequences

- One deploy tool (Wrangler) for the API and the static site.
- Rate limiting and the daily judge budget must be implemented in the Worker (ADR-012).

## Verify

- Workers free-plan request limits and CPU time on the provider's page before Phase 2.
- Whether local `wrangler dev` writes anything outside the repository (logs, telemetry settings), and redirect it (ADR-011).
