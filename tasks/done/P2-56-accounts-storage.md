---
id: P2-56
title: Accounts storage: D1 migration 0002 and the typed storage layer for users, identities, server state, leagues and daily results
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-54]
turn_budget: 50
---

From `ops/phase-4-plan.md`, item 3. ADR-013 lists the new tables: `users`, `identities`, `player_state` (server copy of the history), `leagues`, `league_members` and `daily_results` (tiers and points only). This task ships the migration and the typed functions over it, against local D1 only. It is provider-neutral, so it does not wait for P2-55. It builds against the account, sync and league schemas P2-54 freezes in the contracts package; read those rather than redefining shapes. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

A migration `0002` that adds the six tables with the indexes the standings and daily stats queries need, plus storage functions with tests, without touching any existing table, binding or route.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md` (the tables, "Data (later phase)") and `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (no accepted answers, hashed ids, no stored IPs)
- `ops/phase-4-plan.md` (items 3 and 6 to 8: verified versus unverified results, one session links to one account, first link wins)
- `app/api/migrations/0001_init.sql` (the naming and comment style: plain SQL, `CHECK` constraints, ISO text timestamps, composite primary keys)
- `app/api/src/storage/d1.ts` and `app/api/src/storage/sessions.ts` (function style: `db: D1Database` first, `prepare().bind()`, `batch` for multi-statement writes, `ON CONFLICT` for races, row to typed value mapping)
- `app/api/src/storage/d1.test.ts` and `app/api/src/testkit.ts` (how tests build a fresh local D1 and how migrations are loaded)
- `app/api/src/retention.ts` (the retention job; new tables are not added to it here)
- The account, sync, league and stats schemas P2-54 adds to the contracts package under `app/packages/contracts/src/` (the shapes the functions return; `PlayerStateV1` for the stored state, the nickname and invite code rules, the tier ids and the points per tier)

## Allowed files

- `app/api/migrations/0002_accounts.sql` (new)
- `app/api/src/storage/accounts.ts`, `app/api/src/storage/accounts.test.ts` (users, identities, server player state)
- `app/api/src/storage/leagues.ts`, `app/api/src/storage/leagues.test.ts` (leagues, members, standings)
- `app/api/src/storage/results.ts`, `app/api/src/storage/results.test.ts` (daily results)

If the test kit cannot load `0002` without a change to `app/api/src/testkit.ts`, or a new binding in `app/api/wrangler.toml` seems needed, stop and say so in the final message. Neither file is in scope.

## Acceptance criteria

- **The migration** `0002_accounts.sql` creates `users`, `identities`, `player_state`, `leagues`, `league_members` and `daily_results`, and nothing else, in the style of `0001_init.sql`.
  - `users`: opaque id, `created_at`, a nullable `deleted_at` is not used (deletion removes the rows, P2-64). No email column, no display name.
  - `identities`: `provider` (`google`, `github` or `email`, with a `CHECK`), an opaque `subject`, the `user_id`, `created_at`; unique on (`provider`, `subject`). No tokens, no email address, no profile fields.
  - `player_state`: one row per user, the state as JSON text (validated by the contract schema on the way in and out), `updated_at`. Size is bounded in the function, not by the schema of the table.
  - `leagues`: id, name, a unique invite code, `owner_user_id`, `created_at`.
  - `league_members`: (`league_id`, `user_id`) primary key, a league-scoped `nickname` (the only name shown), `role` (`owner` or `member`, with a `CHECK`), `joined_at`. Nickname is unique within a league.
  - `daily_results`: `day_id`, `user_id`, per-prompt tier ids and points as integers or a fixed text of tier ids, total points, a `verified` flag (0 or 1), `created_at`. Primary key (`day_id`, `user_id`). Tiers and points only.
  - A one-session-one-account rule has a home: the function that links records the link so a second account cannot take the same session. If that needs a column or a table beyond the six, stop and ask (the plan names six tables and the answer decides retention).
- **No accepted-answer text in any new table** (ADR-012): no column holds an answer, a normalised answer, a display string or a prompt text. A test reads the schema from `sqlite_master` (or `PRAGMA table_info`) for the six tables and fails if a column name matches `answer`, `norm`, `display` or `text`.
- **Indexes** for the two hot reads: standings (league members joined to `daily_results` by `user_id` for a `day_id` or a range of days) and daily stats (`daily_results` by `day_id`, ordered by points). Name each index in a comment with the query it serves. A test runs `EXPLAIN QUERY PLAN` for both queries and asserts an index is used, not a full scan.
- **Storage functions**, typed, `db` first, no raw SQL outside `app/api/src/storage/`:
  - accounts: create user with identity in one batch, find user by (`provider`, `subject`), add an identity to a user, list a user's methods, get and put server player state with a last-writer rule on `updated_at` (a put with a stale `baseUpdatedAt` returns a conflict value, never a silent overwrite), delete a user and everything tied to them in one batch (the function and its test only; wiring it to a route is P2-64).
  - leagues: create (owner joins as a member in the same batch), join by invite code (unique nickname enforced, already-a-member is a distinct result, not an exception), leave (the owner cannot leave while others remain, a distinct result), list a user's leagues with member counts, daily and weekly standings from verified `daily_results` only, with rows of nickname, points, streak, best tier, played and the caller flag. Rows carry no answer or prompt field.
  - results: record a day's result for a user (idempotent per day: a second write does not change a verified row), list a user's results, count players and read the points distribution for a day (the read P2-61 may reuse).
  - Unverified imported results never appear in standings. A test proves it.
- **Failure paths**, each with a test: a duplicate identity, a duplicate nickname in a league, an unknown invite code, a stale `baseUpdatedAt`, a corrupt stored state JSON (returns null, never throws out), a second link of the same session, deleting an unknown user, and a value that breaks a `CHECK`.
- **Migration applies cleanly** to a fresh local D1 (the existing test kit path) and on top of `0001` with seeded rows in the old tables, which stay untouched. Applying to the production database is an owner step: the task ships and tests the file only. The final message states the command the owner will run and that nothing was applied.
- No existing table, route, binding, var or test changes. No new dependencies. Every existing test passes unchanged.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- Auth endpoints, cookies, tokens and the provider (P2-57), the link, sync and league routes (P2-58 to P2-60), and any UI.
- Applying `0002` to production, or any `wrangler` command against a real database. Adding the new tables to the retention job (P2-64, with the owner's retention windows).
- Choosing retention windows, or whether unverified imported history is kept. Store it with the `verified` flag and ask in the final message if a decision seems needed.
- Changing `app/api/wrangler.toml`, the contracts package, or `app/api/src/testkit.ts`.
