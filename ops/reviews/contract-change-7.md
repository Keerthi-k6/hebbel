# Contract change 7: the phase 4 surface — account, sync, link, leagues and stats routes

- proposed by: planner, from ADR-013 (accepted 2026-11-28) and ops/phase-4-plan.md
- contracts touched: `api` and `player-state` (`docs/architecture/contracts/` concept docs, `app/packages/contracts/src/api.ts` stays as-is) plus new files `account.ts`, `leagues.ts`, `stats.ts`
- decision: **approved** by the planner on 2026-12-17, on the basis of ADR-013's direction ("contracts reserve an optional `account` field in player state and additive `/api/v1/auth/*` and `/api/v1/leagues/*` endpoints") and the phase 4 plan (ops/phase-4-plan.md, task P2-54)

## The gap

ADR-013 reserves the phase 4 surface but nothing defined the request and response shapes, so the storage, endpoint and UI tasks (P2-56 to P2-63) had nothing to build against. Sign-in itself stays unbuildable until the provider decision (P2-55, ADR-016); the shapes that do not depend on the provider had to land first.

## The change (all additive)

- New contract files in `app/packages/contracts/src/`: `account.ts` (me, link, sync get/put, export, delete request and response, DailyResult), `leagues.ts` (list, create, join, leave, standings, invite code), `stats.ts` (day stats response). Route paths: `/auth/me`, `/auth/link` (POST), `/auth/sync` (GET and PUT), `/auth/export`, `/auth/delete` (POST), `/leagues` (GET, POST), `/leagues/join`, `/leagues/:leagueId/leave`, `/leagues/:leagueId/standings`, and `/api/v1/stats/:dayId`. Sign-in start and callback routes are deliberately absent; they depend on the provider choice (P2-55).
- `player-state.ts`: the reserved optional `account` field is pulled out into a named schema with the same shape (a test proves it); no existing field changes.
- `config.ts`: a new `ACCOUNTS_ENABLED` config name, default off. Nothing turns it on but the owner.
- `types.ts`/`fixtures.ts`/`index.ts`: additive exports and fixtures.
- `api.ts` is unchanged: the new routes get a separate `AccountErrorCodeSchema` built from the existing error code options, so `ErrorCodeSchema` is not widened.

## Builder-settled details (recorded for the later tasks; P2-57 to P2-63 build against these)

- Invite codes: 10 characters of Crockford base32; `I`, `L`, `O` and `U` rejected; only ASCII lowercase folds up.
- Nicknames and league names: 20 and 40 code points; control, format, line and paragraph separator characters rejected. No NFC normalisation (reviewer finding, open for P2-60's UI task to revisit).
- `LeagueId`: `/^[A-Za-z0-9_-]{1,64}$/`.
- Standings `period: "week"`: `dayId` anchors the week; where a week starts is P2-60's to decide.
- The stats response's open-day arm cannot carry `mostCommon` (contract-enforced).

## Known non-blocking findings carried to later tasks (from the P2-54 review)

- The hidden-character check misses U+3164 and U+2800; nicknames are not NFC-normalised (P2-63, the UI task, should revisit).
- The stats distribution and `mostCommon` record have no size cap (P2-61 should cap or justify).
- P2-58's sync endpoint must overwrite the client-sent `userId`.

## Migration

Additive only; nothing existing changes shape. `ACCOUNTS_ENABLED` defaults to off, so no runtime behaviour changes until the owner flips it.
