# API Worker runbook

Local only in Phase 1. Deploys are an owner gate.

## Run it

- `npm run dev` from `app/` starts the API on 8787 and the web app on 4321.
- `npm run dev -w @hebbel/api` starts only the API. It rebuilds the bundled content, applies the D1 migrations to a local database and runs `wrangler dev`.
- Local D1 state, wrangler logs and wrangler's config and cache folders all live in `app/api/.cache/wrangler/` (gitignored). The scripts set `WRANGLER_SEND_METRICS=false`, `WRANGLER_LOG_PATH` and the `XDG_*` folders for this.
- `SESSION_SALT_SEED` is passed to `wrangler dev` with `--var` and is a throwaway value for local use. Real secrets (the Groq key in Phase 2) go in Worker secrets, never in `wrangler.toml`. A gitignored `.dev.vars` also works locally; agents never read it.
- The Worker serves the fixture day (`content/fixtures/`) until a published day exists in `content/days/`. After changing content, run `npm run content:build -w @hebbel/api`. `content:check` fails when the bundle is stale.

## Weekly review

1. Read the reports table: `SELECT prompt_id, norm, note, created_at FROM reports ORDER BY id DESC;`
2. Judge-written cache entries are the rows with `written_by = 'judge'`. Entries the review confirms are written (or updated) with `written_by = 'review'`. Only those can sit above `JUDGE_UNLISTED_MAX_TIER` (D-012).
3. A `judge` verdict of `hall` is never cached (D-021), so there is nothing to review for it. A repeated hallucination answer costs one judge call per player.

## When the unlisted cap changes (D-021)

The frozen cache entry has no confirmed marker, so the Worker reads "stored above the cap" as review-confirmed. If `JUDGE_UNLISTED_MAX_TIER` is lowered, an entry the judge wrote under the old cap would then pass as confirmed. Before the new value goes live, flush the judge-written entries:

```sql
DELETE FROM score_cache WHERE written_by = 'judge';
```

Run it with `wrangler d1 execute hebbel --local --persist-to .cache/wrangler/state --command "..."` locally (Phase 2: against the remote database, an owner step). Review-written entries (`written_by = 'review'`) stay. The next player to type a flushed answer is judged again.

A "confirmed" marker belongs on the Phase 2 contract list (P1-18).

## Notes for the weekly review and reviewers

- The judge budget (`DAILY_JUDGE_BUDGET`) counts chain runs, not provider calls: a fallback from one provider to the next costs one unit. Identical concurrent answers share one chain run but each request spends a unit.
- Rate limits (per session and per IP) are held in memory per Worker instance. The IP is never stored. Per-instance counters are a known limit of the Phase 1 design; ADR-012 asks whether Cloudflare's own limiter is available on the free plan.
- Sessions that answer every prompt in under a second are not yet excluded from the counts (ADR-012). Counts already use distinct sessions only, because one lock exists per prompt and session.
- The `bank` table is not in ADR-005's list. It backs the `AnswerBank` dependency. A matched hit is served at the lower of its stored tier and the current curated tier.
- Submissions older than `SUBMISSION_RETENTION_DAYS` are deleted by an owner-run query until a scheduled job exists (Phase 2): `DELETE FROM submissions WHERE created_at < datetime('now', '-30 days');` (adjust the interval to the setting; stored times are ISO strings, so compare with an ISO cut-off in practice).
