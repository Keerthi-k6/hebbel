# API Worker runbook

Local only in Phase 1. Deploys are an owner gate.

## Production

- Production is the `[env.production]` block in `wrangler.toml`: worker name `play` (D-099), its own D1 binding and vars, `ENVIRONMENT = "production"`. Deploy it only with `npx wrangler deploy --env production` from `app/api/`; a plain `wrangler deploy` uses the top-level placeholder id and is not a deploy path.
- Every cloud command (`d1 migrations apply`, `secret put`, rollback) takes `--env production`.
- `npm run predeploy:check` (from `app/api/`) must pass before any deploy. It refuses a placeholder database id, a stale content bundle, zero published days dated today or later, and any dev flag, dev seed or offline judge chain in the config. It never runs wrangler, so it cannot touch login state.
- At runtime the Worker answers 500 `The service is not configured.` on every route while a production rule is broken (`src/prodguard.ts`): a dev stub mode, an offline judge chain, a missing or short session salt, a missing Groq key, or a content source other than bundled.
- The full sequence, the secrets and the human gates live in `playbook/go-live.md` (steps 4, 5 and 7). Deploys and secrets are owner steps; agents never run them.

## Run it

- `npm run dev` from `app/` starts the API on 8787 and the web app on 4321.
- `npm run dev -w @hebbel/api` starts only the API. It rebuilds the bundled content, applies the D1 migrations to a local database and runs `wrangler dev`.
- Local D1 state, wrangler logs and wrangler's config and cache folders all live in `app/api/.cache/wrangler/` (gitignored). The scripts set `WRANGLER_SEND_METRICS=false`, `WRANGLER_LOG_PATH` and the `XDG_*` folders for this.
- `wrangler.toml` holds the non-secret settings. `SESSION_SALT_SEED` is passed to `wrangler dev` with `--var` and is a throwaway value for local use. Real secrets (the Groq key in Phase 2) go in Worker secrets, never in `wrangler.toml`. A gitignored `.dev.vars` also works locally; agents never read it.
- The Worker serves the fixture day (`content/fixtures/`) until a published day exists in `content/days/`. After changing content, run `npm run content:build -w @hebbel/api`. `content:check` fails when the bundle is stale.

## Observability

- Every API response writes one structured JSON line to the logs (`src/obs.ts`). The fields are a closed set: `event` (`request`, `answer`, `no_day_open`, `error`), `route` (the route pattern, such as `/api/v1/answer` or `/api/v1/day/:dayId` — never the raw URL), `status` and `ms`. An `answer` line adds `dayId`, `promptId`, `stage` (`exact`, `fuzzy`, `cache`, `bank`, `judge`, `no_signal`, `locked`), and when the judge decided: `provider`, `model` and `judgeMs`. A `no_signal` answer line adds the public `reason`. An `error` line (status 500) adds the error class as `reason`.
- The lines never carry answer text, session ids, IP addresses, user agents or report notes (ADR-012). Unknown paths are logged as route `unmatched`, so a mistyped URL never lands in the log.
- Read the lines live with `npx wrangler tail --env production --format pretty` (from `app/api/`). Workers Logs stay off until task P2-10 decides what they would record.
- Cache hit rate needs no query: count `stage` values in the `answer` lines (`cache` against the rest).
- Owner queries for judge budget, volumes, cache mix and retention live in `ops/queries.sql` (read only, every statement is a `SELECT`). Run them remotely with:

  ```
  cd app/api
  npx wrangler d1 execute hebbel --remote --env production --file ops/queries.sql
  ```

## Weekly review

1. Read the reports table: `SELECT prompt_id, norm, note, created_at FROM reports ORDER BY id DESC;`
2. If `JUDGE_UNLISTED_MAX_TIER` changed since the last review, flush the judge-written cache entries first (see "When the unlisted cap changes" below).
3. Judge-written cache entries are the rows with `written_by = 'judge'`. Entries the review confirms are written (or updated) with `written_by = 'review'`. Only those can sit above `JUDGE_UNLISTED_MAX_TIER` (D-012).
4. A judge verdict of `hall` is never cached (D-021), so there is nothing to review for it. A repeated hallucination answer costs one judge call per player.

## When the unlisted cap changes (D-021)

The frozen cache entry has no confirmed marker, so the Worker reads "stored above the cap" as review-confirmed. Whenever `JUDGE_UNLISTED_MAX_TIER` changes (a lowered cap makes an old judge-written entry look confirmed; a raised cap does the same for entries stored just above the old one), do this before the new value goes live: flush the judge-written entries:

```sql
DELETE FROM score_cache WHERE written_by = 'judge';
```

Run it with `wrangler d1 execute hebbel --local --persist-to .cache/wrangler/state --command "..."` locally (Phase 2: against the remote database, an owner step). Review-written entries (`written_by = 'review'`) stay. The next player to type a flushed answer is judged again.

A "confirmed" marker belongs on the Phase 2 contract list (P1-18).

## Notes for the weekly review and reviewers

- The judge budget (`DAILY_JUDGE_BUDGET`) counts chain runs, not provider calls: a fallback from one provider to the next costs one unit. Identical concurrent answers share one chain run but each request spends a unit.
- `judge_unavailable` and `budget_exhausted` replies do not use up an attempt (D-043), so a player can retry once the judge is back. Only `low_confidence` and `unrecognised` replies count toward the three. During an outage a player can retry without limit; the rate limits and the daily judge budget bound it.
- Rate limits (per session and per IP) are held in memory per Worker instance. The IP is never stored. Per-instance counters are a known limit of the Phase 1 design; ADR-012 asks whether Cloudflare's own limiter is available on the free plan.
- Sessions that answer every prompt in under a second are not yet excluded from the counts (ADR-012). Counts already use distinct sessions only, because one lock exists per prompt and session.
- The `bank` table is not in ADR-005's list. It backs the `AnswerBank` dependency. A matched hit is served at the lower of its stored tier and the current curated tier.
- Retention runs itself in production (P2-08): a scheduled job, daily at 03:17 UTC (the only cron in v1, declared under `[env.production.triggers]` in `wrangler.toml`), deletes rows older than `SUBMISSION_RETENTION_DAYS` from `submissions`, `locks` and `reports` in one batch and logs one line with the three deleted counts. It never touches `answer_counts`, `score_cache`, `bank` or `judge_budget`. The deleted `locks` rows belong to days that are no longer open. Reports and locks share the submissions window pending the owner's decision on per-table retention. Fallback for a local database (submissions only): `DELETE FROM submissions WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days');` (match the interval to the setting).
