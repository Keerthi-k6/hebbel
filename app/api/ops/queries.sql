-- P2-04: owner queries for judge budget, volumes and cache mix.
-- Read only: every statement is a SELECT. Run against the remote database (owner step):
--   cd app/api
--   npx wrangler d1 execute hebbel --remote --env production --file ops/queries.sql
-- Counts and dates only: no answer text, no report notes, no session values (ADR-012).

-- Judge budget used today (one unit per chain run) and its date. Empty means the judge
-- has not run today.
SELECT budget_day, used
FROM judge_budget
WHERE budget_day = strftime('%Y-%m-%d', 'now');

-- The last seven budget days, for the weekly check.
SELECT budget_day, used
FROM judge_budget
ORDER BY budget_day DESC
LIMIT 7;

-- Scored answers per game day. Prompt ids begin with the day id (YYYY-MM-DD-position).
SELECT substr(prompt_id, 1, 10) AS day_id, COUNT(*) AS scored_locks
FROM locks
WHERE status = 'scored'
GROUP BY day_id
ORDER BY day_id;

-- Share of locks that ended in a timeout, over all time.
SELECT COUNT(*) AS total_locks,
       SUM(status = 'timeout') AS timeout_locks,
       ROUND(100.0 * SUM(status = 'timeout') / COUNT(*), 1) AS timeout_pct
FROM locks;

-- no_signal results recorded in submissions, per day.
SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS no_signal
FROM submissions
WHERE result = 'no_signal'
GROUP BY day
ORDER BY day;

-- Cache mix: who wrote each entry, and with which provider and model.
SELECT written_by, provider, model, COUNT(*) AS entries
FROM score_cache
GROUP BY written_by, provider, model
ORDER BY entries DESC;

-- Bank size: pre-scored answers the bank stage can serve.
SELECT COUNT(*) AS bank_rows
FROM bank;

-- Open reports waiting for the weekly review.
SELECT COUNT(*) AS open_reports
FROM reports;

-- Oldest submission age in days: the retention check against SUBMISSION_RETENTION_DAYS.
SELECT ROUND(julianday('now') - julianday(MIN(created_at)), 1) AS oldest_days
FROM submissions;

-- Total row counts for the two tables that grow with play.
SELECT (SELECT COUNT(*) FROM locks) AS lock_rows,
       (SELECT COUNT(*) FROM reports) AS report_rows;
