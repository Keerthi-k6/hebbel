---
id: P2-59
title: Progress sync: get and put the server copy of player state, last writer on updatedAt, a conflict reply instead of a silent overwrite
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-54, P2-56, P2-57]
turn_budget: 45
---

From `ops/phase-4-plan.md`, item 7. A signed-in player's state is copied to the server so it follows them across devices. The storage and its last-writer rule exist (`putPlayerState`, `getPlayerState`, `MAX_STATE_BYTES` = 262144 in P2-56); this task puts the route in front of them. A full state with the network cache is larger than ADR-012's 2 KB request limit, so the route needs an exception. **Planner approval, recorded here on 2026-12-17 by the planner's instruction for this task: `PUT /api/v1/auth/sync` may accept a body up to `SYNC_MAX_BODY_BYTES`, a per-route limit derived from `MAX_STATE_BYTES`, with an obs event; every other route keeps the 2 KB limit.** Three more planner decisions: the server overwrites the client-sent `account.userId` with the cookie's user id (the `contract-change-7.md` finding, which names "P2-58's sync endpoint" but means this one); the server never stores the raw anonymous `sessionId` that `PlayerStateV1` carries (ADR-012), so the handler swaps it for a fresh random UUID before saving; and the conflict reply is the contract's `conflict` arm (the server's `updatedAt`) with status 409, after which the client reads the copy with GET, because the frozen `SyncPutResponseSchema` has no room for the state itself. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

`GET` and `PUT /api/v1/auth/sync` let a signed-in player read and save the server copy of their state, with a stale save answered by 409 and the server's `updatedAt`, never a silent overwrite, and with nothing in the saved copy ever trusted for scores or standings.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md` (leaderboards use only server-recorded results), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (raw session ids never stored, 2 KB bodies)
- `ops/phase-4-plan.md` (item 7) and `ops/reviews/contract-change-7.md` (the `userId` finding)
- `app/packages/contracts/src/account.ts` (`AUTH_SYNC_PATH`, `SyncStateResponseSchema`, `SyncPutRequestSchema`, `SyncPutResponseSchema`), `app/packages/contracts/src/player-state.ts` (`PlayerStateV1Schema`, `PlayerAccountSchema`, `sessionId`, `today`)
- `app/api/src/storage/accounts.ts` (`getPlayerState`, `putPlayerState`, `MAX_STATE_BYTES`: `today` is dropped on save, a corrupt row reads as null, an equal timestamp is a conflict) and `app/api/src/storage/results.ts` (what sync must never write)
- `app/api/src/http.ts` (`readJsonBody(req, max)`, `MAX_BODY_BYTES`), `app/api/src/ratelimit.ts`, `app/api/src/obs.ts`
- The P2-57 modules `app/api/src/auth/guard.ts` (`accountsEnabled`, `requireAccount`, `accountFail`, the hashed limiter key) and `app/api/src/auth/handler.ts` (mount pattern), and `app/api/src/app.ts`

## Allowed files

- `app/api/src/sync/handler.ts`, `app/api/src/sync/handler.test.ts` (new: the two routes)
- `app/api/src/app.ts` (the mount line and the sync limiters only), `app/api/src/app.test.ts` (additions only)
- `app/api/src/obs.ts`, `app/api/src/obs.test.ts` (the `sync` event, the `bytes` field, the route pattern)

If `putPlayerState` or `MAX_STATE_BYTES` needs to change, or the contract cannot carry what the route must return, stop and say so. Do not edit `app/api/src/storage/accounts.ts`, `app/api/src/http.ts` or the contracts package.

## Acceptance criteria

- **GET** returns `SyncStateResponseSchema`: the stored state and its `updatedAt`, or `{ "state": null, "updatedAt": null }` when there is none or the stored row is corrupt. Parsed through the schema before sending.
- **PUT** reads the body with `readJsonBody(req, SYNC_MAX_BODY_BYTES)`, parses `SyncPutRequestSchema`, then before saving: sets `state.account` to `{ userId: <cookie user id>, syncedAt: <the save time> }` whatever the client sent (a test sends another user's id and a missing account and proves both are overwritten), and replaces `state.sessionId` with `crypto.randomUUID()` (a test proves the raw session id sent is nowhere in `player_state`). Then `putPlayerState` with `baseUpdatedAt` and the server's clock.
  - `saved` is 200 with the contract's `saved` arm.
  - `conflict` is 409 with the contract's `conflict` arm (the server's `updatedAt`); nothing is written. A test runs two devices: both read, one saves, the other's save is 409 and the first save survives.
  - `too_large` is 413 `payload_too_large`; `invalid` is 400 `bad_request`.
- **The body limit, planner-approved.** `SYNC_MAX_BODY_BYTES` is a named constant in `handler.ts`: `MAX_STATE_BYTES` plus a fixed allowance for the `{ "state": ..., "baseUpdatedAt": ... }` wrapper (1 KB, an estimate), with a comment citing this task as the approval. Only `PUT` sync uses it. Tests: a realistic large state (365 history days and both network caches) is saved; a body one byte over the limit is 413 and nothing is read past the limit; `/api/v1/answer` still rejects a body over 2 KB.
- **Never trust client scores.** Sync writes `player_state` only. A test PUTs a state whose history claims high points and a long streak, then proves `daily_results`, `dailyStandings` and `weeklyStandings` are unchanged. `verified` comes only from server scoring (P2-58's link reads locks); nothing in this route sets it.
- **Switch and auth.** 404 `not_found` while `ACCOUNTS_ENABLED` is not `"1"`; 401 `unauthorized` without a valid account cookie. The user id comes only from the cookie.
- **Rate limits** in memory, keyed through P2-57's hashed key helper: GET 30 a minute and PUT 10 a minute per user, plus 60 a minute per hashed IP across both, all estimates. 429 `rate_limited` with `Retry-After`.
- **Observability.** A closed `sync` event with `route`, `status`, `ms`, a closed `reason` (`read`, `saved`, `conflict`, `too_large`, `invalid`, `rate_limited`) and `bytes` (the body size read, a number only, so the larger limit is visible in the log). `bytes` is added to the field allowlist and its test. No state content, user id, session id or IP in any line.
- **Failure paths**, each with a test: no cookie, switch off, malformed JSON, a state failing the schema, a stale `baseUpdatedAt`, `baseUpdatedAt: null` when a copy exists (conflict), an oversized body, a corrupt stored row on GET (null, never a 500), and a rate-limited call.
- No existing route, test or the 2 KB limit elsewhere changes. No new dependency.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- The client side of sync and the merge UI (P2-62): it must keep its own local `sessionId` and never adopt the server copy's. Note it in the final message for P2-62.
- Returning the server's state inside the 409 reply: needs a contract change. If the builder thinks it is needed, write it as a question in the final message; do not edit the contract.
- The gate change for the callback, sign-in (P2-57), linking (P2-58), leagues (P2-60), and P2-64 and P2-65's privacy work (export, deletion, retention of `player_state`).
- Deploys, the production migration, turning `ACCOUNTS_ENABLED` on, the email link (deferred by option C), any package install, and secrets.
