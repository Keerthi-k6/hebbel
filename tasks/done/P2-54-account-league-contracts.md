---
id: P2-54
title: Phase 4 contracts: additive schemas for the account, sync, link, leagues and stats routes, and an accounts switch that defaults to off
phase: 2
workstream: contracts
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 40
---

From `ops/phase-4-plan.md`, item 1. ADR-013 (accepted 2026-11-28) reserves an optional `account` field in player state and additive `/api/v1/auth/*` and `/api/v1/leagues/*` routes. This task writes those schemas so the storage, endpoint and UI tasks (P2-56 onward) can build against one frozen shape. It is provider-neutral on purpose: the sign-in start and callback depend on the provider choice (P2-55, owner) and are not in this task. The direction is planner-approved through ADR-013 and this task file; the planner records it as contract change 7 in `docs/architecture/contracts/README.md` after review. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

The contracts package exports validated schemas and types for every account-era route that does not depend on the provider, plus a default-off `ACCOUNTS_ENABLED` switch, without changing the shape of anything that exists today.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md` (the direction), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (no accepted answers before scoring or before the day is over)
- `ops/phase-4-plan.md` (the task order and the open questions)
- `docs/architecture/contracts/README.md` (conventions: day ids, ISO times, tier ids, plain-text display strings)
- `app/packages/contracts/src/player-state.ts` (the reserved `account` field, `DayRecordSchema`, `PlayerStateV1Schema`)
- `app/packages/contracts/src/api.ts` (the existing `/api/v1` surface, `ErrorCodeSchema`, `RarityRevealSchema`, `SessionIdSchema`)
- `app/packages/contracts/src/config.ts` (`WorkerEnvSchema`, how string vars default and parse)
- `app/packages/contracts/src/api.test.ts`, `player-state.test.ts`, `types.test.ts`, `fixtures.ts` (test and fixture style)

## Allowed files

- `app/packages/contracts/src/account.ts`, `app/packages/contracts/src/account.test.ts`, `app/packages/contracts/src/leagues.ts`, `app/packages/contracts/src/leagues.test.ts`, `app/packages/contracts/src/stats.ts`, `app/packages/contracts/src/stats.test.ts` (new)
- `app/packages/contracts/src/index.ts` (export lines only)
- `app/packages/contracts/src/config.ts`, `app/packages/contracts/src/config.test.ts` (the one new var)
- `app/packages/contracts/src/fixtures.ts`, `app/packages/contracts/src/types.test.ts` (additions only)
- `app/packages/contracts/src/player-state.ts` (only the extraction described below)
- Nothing else under the contracts package: the rest of it stays untouched.

## Acceptance criteria

- **Additive only.** No existing schema, type, constant or enum changes shape or accepts or rejects anything it did not before. `ErrorCodeSchema` is not widened. Every existing test passes unchanged. A test parses the existing fixtures for `PlayerStateV1Schema`, `AnswerResponseSchema` and `ErrorResponseSchema` and gets the same results as before.
- **The account field.** The inline object on `PlayerStateV1.account` may be extracted into an exported `PlayerAccountSchema` with an identical shape (`userId` non-empty string, opaque server id; `syncedAt` ISO time or null). A test proves the extraction: the same valid and invalid inputs pass and fail before and after. No new fields on it.
- **Account routes** (`account.ts`, all paths under `API_BASE_PATH + "/auth"`, path constants exported):
  - `MeResponseSchema`: a discriminated union on `signedIn`. Signed out carries nothing else. Signed in carries `userId`, `methods` (array of `"google" | "github" | "email"`, at least one) and `createdAt`. No email address, no provider display name, no tokens.
  - `LinkRequestSchema` and `LinkResponseSchema`: the request carries the anonymous `sessionId` and the device `history` (`DayRecordSchema`, at most `HISTORY_DAYS`). The response carries non-negative integer counts `verifiedDays` and `importedDays` and a boolean `alreadyLinked`.
  - `SyncStateResponseSchema` (the server copy: `state` is a `PlayerStateV1` or null, `updatedAt` ISO time or null) and `SyncPutRequestSchema` (`state` plus `baseUpdatedAt`, ISO time or null), with a `SyncPutResponseSchema` that is a discriminated union of `saved` (new `updatedAt`) and `conflict` (the server's `updatedAt`).
  - `ExportResponseSchema` (the user's own records only: account, methods, server state, league memberships with nicknames, daily results) and `DeleteAccountRequestSchema` (`confirm` is the literal `"delete"`).
  - `AccountErrorCodeSchema` (the existing codes plus `unauthorized`, `forbidden`, `conflict`, built from `ErrorCodeSchema.options`) and `AccountErrorResponseSchema` in the same shape as `ErrorResponseSchema`.
- **League routes** (`leagues.ts`, all paths under `API_BASE_PATH + "/leagues"`):
  - `InviteCodeSchema`: a fixed length and alphabet with no ambiguous characters (pick one, for example 10 characters of Crockford base32, and name it as a constant). Lowercase input is normalised to the canonical form; anything else is rejected.
  - `NicknameSchema`: trimmed, 1 to 20 characters, no control, bidi or zero-width characters. Plain text, never markup. It is the only name a league shows.
  - Create (`name` 1 to 40 characters, same character rules, plus the creator's `nickname`), join (`code`, `nickname`), leave, list, and a league summary (`leagueId`, `name`, `inviteCode`, `memberCount`, `role` of `owner` or `member`).
  - `StandingsRequestSchema` (`period` of `day` or `week`, `dayId`) and `StandingsResponseSchema`: rows of `nickname`, `points`, `streak`, `bestTier` (tier id or null), `played` (boolean), and `isYou`. Rows are strict objects with no answer, display or prompt field of any kind, and a test proves an extra `answer` or `display` key is rejected.
- **Stats route** (`stats.ts`, `API_BASE_PATH + "/stats/:dayId"`): `StatsResponseSchema` is a discriminated union on `dayClosed`. Both arms carry `dayId`, `players` (non-negative integer), `estimated` (boolean, true below the sample floor), `distribution` (buckets of `minPoints`, `maxPoints`, `count`) and `percentile` (0 to 100, or null when the caller has not finished the day). Only the closed arm carries `mostCommon` (per prompt id, up to 3 entries of `display` and `pct`, the same rules as `RarityRevealSchema.top`). A test proves an open-day payload with `mostCommon` is rejected.
- **The switch.** `WorkerEnvSchema` gains `ACCOUNTS_ENABLED`, a `"0"` or `"1"` string var that defaults to `"0"` (off); any other value fails the parse. An env without the key parses exactly as before plus the new defaulted key.
- **Failure-path tests** for every new schema: at least one invalid input each, including a too-long nickname, a nickname with a zero-width character, a bad invite code, a link request with more than `HISTORY_DAYS` records, a delete request without the literal confirm, a signed-in `me` with an `email` key (rejected), and a standings row with an answer key (rejected). Valid fixtures sit in `fixtures.ts`.
- Type tests in `types.test.ts` for the new inferred types.
- No new dependencies. No runtime code beyond validation.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- contracts`
- `cd app && npm run ci`

## Out of scope

- The sign-in start and callback routes, cookies, tokens and anything provider-specific (P2-55, P2-57).
- Any API, storage, migration or web code (P2-56 onward), the JSON Schema exports, and `docs/architecture/contracts/README.md` (the planner records the change).
- Choosing retention windows, the privacy text or the provider. If a schema seems to need one of those decisions, stop and ask in the final message.
