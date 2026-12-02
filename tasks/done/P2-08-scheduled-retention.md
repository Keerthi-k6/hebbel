---
id: P2-08
title: Scheduled retention job
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-07]
turn_budget: 40
---

## Goal

Replace the owner-run delete query with a daily scheduled job that also covers more than the `submissions` table (D-029). It is the only schedule in v1: days are bundled at deploy time and chosen by UTC date, so nothing needs a cron to publish. The job deletes only rows older than the retention window, logs counts only, and never touches counts or the score cache. Builder: the api builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 11 and 12)
- `app/api/src/worker.ts` (the entry exports only the handler), `app/api/src/storage/sessions.ts`, `app/api/src/storage/d1.test.ts` and `testkit.ts` (how D1 is faked in tests), `app/api/migrations/0001_init.sql`
- `app/api/RUNBOOK.md` (the manual delete query and the weekly review), `app/api/wrangler.toml`
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (30 days is proposed, Q9), `docs/architecture/adr/005-data-and-cache.md`

## Allowed files

- `app/api/src/retention.ts` (new), `app/api/src/retention.test.ts` (new)
- `app/api/src/worker.ts`
- `app/api/wrangler.toml`
- `app/api/RUNBOOK.md`

Do not add a config variable (the config contract is frozen). Reuse `SUBMISSION_RETENTION_DAYS` for all three tables below, and say in the pull request that reports and locks share it pending the owner's decision. If another file is needed, stop and say so.

## Acceptance criteria

1. `retention.ts` exports `runRetention(db, now, retentionDays)`: in one `batch`, deletes rows with `created_at` older than `retentionDays` from `submissions`, `locks` and `reports`, and returns the three deleted counts. It leaves `answer_counts`, `score_cache`, `bank` and `judge_budget` alone. Dates are compared as ISO strings in the same format the code writes.
2. `worker.ts` adds a `scheduled` handler next to `fetch` in the default export (no other named exports). It reads the retention days from the validated config, skips and logs `retention_skipped` when the production guard reports problems, and logs one JSON line with the three counts and nothing else.
3. `wrangler.toml` declares one cron trigger under the production environment only, daily at an off-peak minute (for example `17 3 * * *`, UTC). No cron at the top level.
4. Tests: rows older than the window are deleted from each of the three tables and newer rows stay; the boundary row; an empty database; a database error is logged by class only and does not throw out of the handler; counts, cache and bank rows are untouched; the cron expression exists once and only under the production environment (file test).
5. `RUNBOOK.md`: the manual query is replaced by a description of the job, with the manual query kept as the fallback for a local database, and a line that the deleted `locks` rows belong to days that are no longer open.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- api` (amended by the queue session: the original line `npm run test -- app/api` matches no test files because vitest filters are root-relative from app/; the builder ran the equivalent green and full CI green)

## Out of scope

- Deploying the cron (owner step: it ships with the Worker).
- Changing the retention length or per-table windows (owner decision).
- Deleting or compacting `answer_counts`.
