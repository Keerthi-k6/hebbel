---
id: P2-04
title: Observability events and owner queries
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-01]
turn_budget: 45
---

## Goal

Meet the Phase 2 observability criterion without a new contract and without storing more personal data: one structured log line per API request (route, status, latency) and per scored answer (the stage that decided, provider, model, judge latency), plus a read-only SQL file the owner runs for judge budget, volumes and cache mix. Logs never carry answer text, session ids, IP addresses, user agents or report notes. Builder: the api builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (section 10)
- `app/api/src/app.ts` (the middleware, `/answer`, `onError`), `app/api/src/storage/d1.ts` (budget and cache), `app/api/src/judge.ts`
- `app/api/migrations/0001_init.sql` (tables and columns), `app/api/RUNBOOK.md`
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (IPs are never stored), `docs/architecture/04-threat-model.md` (T3, T10)

## Allowed files

- `app/api/src/obs.ts` (new), `app/api/src/obs.test.ts` (new)
- `app/api/src/app.ts`, `app/api/src/app.test.ts`
- `app/api/ops/queries.sql` (new)
- `app/api/RUNBOOK.md`

Do not change the frozen API or health contract. Do not enable Workers Logs (`observability` in `wrangler.toml`): the privacy check P2-10 decides that. If another file is needed, stop and say so.

## Acceptance criteria

1. `obs.ts` exports `logEvent(event)` that writes one `console.log(JSON.stringify(...))` line with a closed set of fields: `event` (`request`, `answer`, `no_day_open`, `error`), `route` (the route pattern such as `/api/v1/answer`, never the raw URL), `status`, `ms`, and for `answer`: `dayId`, `promptId`, `stage` (`exact`, `fuzzy`, `cache`, `bank`, `judge`, `no_signal`, `locked`), `provider`, `model`, `judgeMs`, `reason`. Any other key is dropped by the function (allowlist, not blocklist). Timestamps come from the platform.
2. `app.ts` emits a `request` event for every API response and an `answer` event for every `/answer` outcome, mapping the stage from the scoring outcome provenance. Existing behaviour and responses are unchanged.
3. Test (`obs.test.ts` and `app.test.ts`): drive `/answer`, `/timeout` and `/report` with a canary answer `canary-zq81`, a canary session id, a canary `cf-connecting-ip`, a canary user agent and a canary report note; capture every `console.log` and `console.error` call; assert that none of the canaries appears in any logged line; assert the `answer` event carries a stage; assert that an extra key passed to `logEvent` is dropped.
4. `ops/queries.sql` holds read-only statements only (every statement begins with `SELECT`; a test asserts it), each preceded by a comment saying what it answers: judge budget used today and its date; answers (lock rows with status `scored`) per day; share of locks that ended `timeout`; `no_signal` counts in `submissions.result` per day; `score_cache` rows by `written_by`, `provider`, `model`; bank row count; open reports count; oldest row age in `submissions` (retention check); row counts for `locks` and `reports`. Queries select no `norm`, no `note` and no `session_hash` values, only counts and dates.
5. `RUNBOOK.md` gets an "Observability" section: the log fields, how to read them with `wrangler tail`, the command to run `ops/queries.sql` remotely (`--remote --env production`), and the note that cache hit rate is `stage` counts in the log lines.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- api/` passes with the new tests. (amended by the queue session: the original line `npm run test -- app/api` matches no test files because vitest filters are root-relative from app/; the builder ran the equivalent green and full CI green)

## Out of scope

- Enabling Workers Logs, alerts, dashboards, a stats endpoint (would need a contract change).
- Any cloud command.
