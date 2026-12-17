---
id: P2-58
title: Link the anonymous history on first sign-in: verified days from the server's locks, older device days as unverified, one session to one account
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-54, P2-56, P2-57]
turn_budget: 45
---

From `ops/phase-4-plan.md`, item 6, and ADR-013: "accounts link their past anonymous session results on first sign-in". The client sends its session id once; the server recomputes the per-day session hashes for the retained days, turns complete locked days into verified `daily_results`, and stores older device history as unverified (personal stats and sync only, never standings). The one-session-one-account rule needs a home that P2-56 left open, so this task adds a seventh table, `session_links`, in migration `0003`; P2-58 is its only consumer. Planner decisions recorded here, 2026-12-17: (1) `session_links` holds `link_key` (an HMAC of the raw session id, never the id), `user_id` and `created_at`, and is not added to the retention job: its window is the owner's call. (2) The link route takes a body above ADR-012's 2 KB, because a request may carry up to `HISTORY_DAYS` (365) day records. The planner approves a route-specific limit for `POST /auth/link` only, set from the schema's worst case (below). Every other route keeps 2 KB. (3) The link route is idempotent for the same session and the same user, so the client may call it again after each finished round to record that day as verified; that is how new verified results reach `daily_results` without touching `/answer`. (4) Linking does not write `player_state`; the server copy is P2-59's. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

`POST /api/v1/auth/link` for a signed-in user records the session's complete, server-scored days inside the lock window as verified results, stores the remaining device days as unverified, refuses a session already linked to another account, and answers with `LinkResponseSchema`.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (raw session ids never stored, 2 KB bodies, no answers)
- `docs/architecture/adr/016-sign-in-provider.md` (Decision and Consequences)
- `ops/phase-4-plan.md` (item 6, and the open question on unverified history) and `ops/reviews/contract-change-7.md`
- `app/packages/contracts/src/account.ts` (`LinkRequestSchema`, `LinkResponseSchema`, `AUTH_LINK_PATH`, `DailyResultSchema`), `app/packages/contracts/src/player-state.ts` (`DayRecordSchema`, `HISTORY_DAYS`), `app/packages/contracts/src/content.ts` (`TIERS`)
- `app/api/migrations/0001_init.sql` (`locks`) and `app/api/migrations/0002_accounts.sql` (style, `daily_results`, foreign keys)
- `app/api/src/storage/results.ts` (`recordResult`: verified beats unverified, a verified row never changes), `app/api/src/storage/sessions.ts` (`getLock`), `app/api/src/storage/accounts.ts` (`deleteUser`)
- `app/api/src/session.ts` (`hashSession`), `app/api/src/gate.ts` (purpose-string key derivation, `timingSafeEqual`), `app/api/src/http.ts` (`readJsonBody` and its `max` argument)
- `app/api/src/content/days.ts` (`findDay`, `openDays`, `dayIdAt`: which days exist and which are closed) and `app/api/src/app.ts` (the stored lock result shape: `tier`, `matchedId`, `scoredBy`, `countKey`, `devStub`; `scoredResponse`)
- `app/packages/game-core/src/state/player.ts` (`toRecord`: a timeout is tier `hall`, `timedOut` true, zero points)
- The P2-57 modules `app/api/src/auth/guard.ts` (`accountsEnabled`, `requireAccount`, `accountFail`, the hashed limiter key) and `app/api/src/auth/handler.ts` (mount pattern)
- `app/api/src/storage/accounts.test.ts` (how a test loads a later migration on top of `0001`)

## Allowed files

- `app/api/migrations/0003_session_links.sql` (new: the one table and its index, nothing else)
- `app/api/src/storage/links.ts`, `app/api/src/storage/links.test.ts` (new: claim a session link, read the verified days from `locks`)
- `app/api/src/link/handler.ts`, `app/api/src/link/handler.test.ts` (new: the route)
- `app/api/src/app.ts` (the mount line and the link limiters only), `app/api/src/app.test.ts` (additions only)
- `app/api/src/obs.ts`, `app/api/src/obs.test.ts` (the `link` event and the route pattern)

If the test kit cannot load `0003` without a change to `app/api/src/testkit.ts`, if `deleteUser` needs a change, or if the stored lock result cannot give the tier and points without reading `countKey`, stop and say so.

## Acceptance criteria

- **Migration `0003_session_links.sql`** creates `session_links` only, in the style of `0002`: `link_key TEXT PRIMARY KEY` (the HMAC of the raw session id through the purpose string `session-link:v1` from `SESSION_SALT_SEED`, hex), `user_id TEXT NOT NULL REFERENCES users (user_id) ON DELETE CASCADE`, `created_at TEXT NOT NULL`, plus an index on `user_id` named for the query it serves. A comment says retention is the owner's call and the raw id is never stored. It applies cleanly on top of `0001` and `0002` with seeded rows, which stay untouched. Applying it to production is an owner step; the final message gives the command and says nothing was applied.
- **Cascade on delete.** A test applies `0001` to `0003`, links a session, calls the unchanged `deleteUser`, and proves the `session_links` row is gone. If local D1 does not cascade, stop and say so (P2-64 would then delete the rows explicitly).
- **One session, one account, first link wins.** `claimSessionLink(db, { linkKey, userId, at })` returns `linked` (new row), `already_yours` (same user) or `taken` (another user), written with `INSERT ... ON CONFLICT DO NOTHING` and a read-back, so two racing accounts cannot both win. A test races two claims.
- **Refuse, never merge.** A link request for a session already linked to another account answers 409 `conflict` with the message "This device's history is already linked to another account." and writes nothing: no `daily_results` row for the caller, no change to the first account's rows. A test proves it.
- **Verified days** come only from the server's locks. For each published day that is today or earlier and inside `SUBMISSION_RETENTION_DAYS`, the server computes `hashSession(seed, dayId, sessionId)` and reads the seven prompts' locks. A day is verified only when all seven are closed (`scored` or `timeout`) and none carries `devStub`. Tiers come from the stored `tier` (a timeout is `hall`), points are the sum the scored reply uses (read `scoredResponse`; a timeout scores zero), written with `recordResult(..., verified: true)`. The stored `countKey` and `matchedId` are never read into the result: they can hold answer text. A partial day is skipped and can be linked by a later call.
- **Unverified days** come from the request's `history`: any day not verified above, that is a published day, not after today, with integer points, is written with `verified: false` (`recordResult` keeps an existing verified row). Device days inside the lock window with no complete locks are unverified too. A test proves an unverified day never appears in `dailyStandings` or `weeklyStandings`, and that a device record claiming more points than the locks never overrides a verified day.
- **The reply** parses through `LinkResponseSchema` before sending: `verifiedDays` and `importedDays` count rows this call wrote (`recorded`), and `alreadyLinked` is true when the claim was `already_yours`. A repeat call by the same user for the same session is idempotent and records any newly completed day.
- **Never store or log the raw session id.** Only `link_key` and the existing per-day hashes. The account's user id comes from the account cookie through `requireAccount`, never from the body; the request schema has no user id and the route never reads one.
- **Body limit, planner-approved.** `LINK_MAX_BODY_BYTES` is a named constant in `handler.ts`, used only for this route through `readJsonBody(req, max)`. Its value covers the largest valid `LinkRequest` (365 records of the longest tier ids, the longest day ids and large points) with a margin; 96 KB is the planner's estimate. A test builds that largest request and asserts it fits, and asserts one byte over the limit is 413. A test proves `/api/v1/answer` still rejects a body over 2 KB. A comment cites this task as the approval.
- **Switch and auth.** 404 `not_found` while `ACCOUNTS_ENABLED` is not `"1"`; 401 `unauthorized` without a valid account cookie. A bad body is 400 `bad_request` through the contract schema.
- **Rate limits** follow `ratelimit.ts`, in memory: per user (5 a minute) and per hashed IP (20 a minute), both estimates, keyed through P2-57's hashed key helper. 429 `rate_limited` with `Retry-After`.
- **Observability.** A closed `link` event with `route`, `status`, `ms` and a closed `reason` (`linked`, `relinked`, `taken`, `invalid`, `rate_limited`). No session id, link key, user id, hash or IP in any line.
- **Failure paths**, each with a test: no account cookie, switch off, a malformed session id, more than `HISTORY_DAYS` records, a body over the limit, a session linked to another user, a corrupt `locks` row (skipped, never a 500), a day with a dev-stub lock (not verified), a future day in `history` (skipped), and a rate-limited call.
- No existing table, route or test changes behaviour. No new dependency.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- The gate change for the callback, sign-in itself (P2-57), sync and the server copy of player state (P2-59), leagues (P2-60), and any UI that calls this route (P2-62).
- Adding `session_links` or unverified rows to the retention job, and deciding whether unverified history is kept at all: owner decisions (`ops/phase-4-plan.md`, "What needs the owner"). Store `created_at`; delete nothing.
- P2-64 and P2-65's privacy work: the privacy page, export (which will need to include nothing from `session_links` beyond what the owner decides) and the review.
- Deploys, applying `0003` to production, turning `ACCOUNTS_ENABLED` on, the email link (deferred by option C), any package install, and secrets.
