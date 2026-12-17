---
id: P2-60
title: Leagues, invite codes and standings: list, create, join by code, leave, and daily and weekly standings from verified results only
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-54, P2-56, P2-57]
turn_budget: 60
---

From `ops/phase-4-plan.md`, item 8, and ADR-013: friend leagues with an invite code, and daily and weekly standings (points, streak, best tier). The storage exists in P2-56 (`createLeague`, `joinLeague`, `leaveLeague`, `listLeagues`, `dailyStandings`, `weeklyStandings`, `weekOf`, and the ownership handover inside `deleteUser`); this task puts the routes in front of it. Planner decisions recorded here on 2026-12-17: the week runs Monday to Sunday UTC around the anchor `dayId`, confirming P2-56's `weekOf` (the contract left the week start to this task); a non-member asking for standings gets 404, so a league's existence is not revealed; the working caps on leagues per user and members per league below are estimates the owner can move. Standings show data once P2-58 records verified results; the tests here seed `daily_results` directly. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

Signed-in players can list their leagues, create one, join one by a 10-character Crockford base32 invite code, leave one, and read daily and weekly standings built from verified server results only, with no answer field anywhere and a join route that cannot be used as a code oracle.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md` (leagues, standings, answers hidden until the day is over), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (no answers in any reply, no stored IPs)
- `ops/phase-4-plan.md` (item 8, the nickname proposal) and `ops/reviews/contract-change-7.md` (invite code, nickname and league name rules, `LeagueId`, the week question, the open nickname findings)
- `app/packages/contracts/src/leagues.ts` (every schema and path constant, `InviteCodeSchema` normalisation, `NicknameSchema`, `LeagueNameSchema`, `StandingsRequestSchema`, `StandingsResponseSchema`)
- `app/api/src/storage/leagues.ts` (all functions and their result values) and `app/api/src/storage/accounts.ts` (`deleteUser`: the handover rule to reuse, not rebuild)
- `app/api/src/content/days.ts` (`findDay`, `openDays`: which day ids exist and which are open), `app/api/src/gate.ts` (`timingSafeEqual`), `app/api/src/ratelimit.ts`, `app/api/src/obs.ts`, `app/api/src/http.ts`
- The P2-57 modules `app/api/src/auth/guard.ts` (`accountsEnabled`, `requireAccount`, `accountFail`, the hashed limiter key) and `app/api/src/auth/handler.ts` (mount pattern), and `app/api/src/app.ts`

## Allowed files

- `app/api/src/leagues/handler.ts`, `app/api/src/leagues/handler.test.ts` (new: the five routes)
- `app/api/src/app.ts` (the mount line and the league limiters only), `app/api/src/app.test.ts` (additions only)
- `app/api/src/obs.ts`, `app/api/src/obs.test.ts` (the `league` event and the route patterns)

If a storage function needs to change, or the contract cannot express a reply, stop and say so. Do not edit `app/api/src/storage/leagues.ts`, `app/api/src/storage/accounts.ts` or the contracts package.

## Acceptance criteria

- **Routes**, using the contract's path constants, every reply parsed through its schema before sending:
  - `GET LEAGUES_PATH`: `ListLeaguesResponseSchema` from `listLeagues`.
  - `POST LEAGUES_PATH`: `CreateLeagueRequestSchema` (league name and nickname rules applied by the schema at the edge), then `createLeague`. `code_collision` after its retries is 500 `internal` "Try again in a moment." Creating past `MAX_LEAGUES_PER_USER` (20, an estimate) is 409 `conflict`.
  - `POST LEAGUES_JOIN_PATH`: `JoinLeagueRequestSchema` (the code normalised to canonical upper case by the schema), then `joinLeague`. `joined` is 200 with the summary; `unknown_code` is 404 `not_found` "That invite code did not match a league."; `already_member` is 409 `conflict`; `nickname_taken` is 409 `conflict` "That nickname is taken in this league."; joining a league at `MAX_MEMBERS_PER_LEAGUE` (50, an estimate) is 409 `conflict`. The member-cap check may race by one; a comment says so.
  - `POST LEAGUES_LEAVE_PATH`: `LeagueIdSchema` on the path, `LeaveLeagueRequestSchema` on the body, then `leaveLeague`. `left` is 200; `not_member` is 404; `owner_must_stay` is 409 `conflict` "The owner can leave once everyone else has." No new handover on leave: ownership only moves through `deleteUser` (wired to a route by P2-64). A test deletes an owner with `deleteUser` and proves the next member then lists the league as `owner` and can read standings, so the existing rule is the one used.
  - `GET LEAGUES_STANDINGS_PATH?period=&dayId=`: `LeagueIdSchema` on the path, `StandingsRequestSchema` on the query, then `dailyStandings` or `weeklyStandings`. A non-member or unknown league is 404 `not_found` (the same reply for both). A malformed day id is 400; a day that is not yet open is 404 `day_not_open` (the same clock as `/answer`).
- **The week.** `period: "week"` uses `weekOf`: Monday to Sunday UTC around `dayId`, in game day ids. A test pins a Sunday and a Monday anchor.
- **Verified only, no answers.** Standings come from verified `daily_results` only; a test seeds an unverified row with high points and proves it changes nothing. Rows carry exactly the contract fields. A test seeds answer strings in `answers`, `answer_counts` and `locks`, reads daily and weekly standings for an open and a closed day, and proves none of those strings appear in the serialised reply. No route here reads `locks`, `answers` or `answer_counts`.
- **Invite codes as a secret.** Codes are minted by `createLeague` (10 characters of Crockford base32 from `crypto.getRandomValues`, about 50 bits). Any comparison of codes in Worker code uses `timingSafeEqual` after the schema's normalisation; the D1 lookup is an indexed equality, and a comment says that is accepted because guessing is bounded by the code space and the limits below, not by timing. A code never appears in a log line, an error message or the `league` event.
- **Join is not a code oracle.** In memory, keyed through P2-57's hashed key helper: all join attempts 10 a minute per user and 30 a minute per hashed IP, and failed attempts (`unknown_code`) 5 per 10 minutes per user, all estimates. After the failed-attempt limit, even a correct code is 429 until the window ends, so a run of guesses cannot be confirmed by a later success. 429 `rate_limited` with `Retry-After`. A test runs a guessing loop and proves it stops at the limit.
- **Other limits**, estimates, per user: list and standings 60 a minute, create 5 a minute, leave 10 a minute.
- **Switch and auth.** Every route is 404 `not_found` while `ACCOUNTS_ENABLED` is not `"1"` and 401 `unauthorized` without a valid account cookie. The user id comes only from the cookie. Bodies keep the 2 KB limit.
- **Observability.** A closed `league` event with `route`, `status`, `ms` and a closed `reason` (`listed`, `created`, `joined`, `unknown_code`, `already_member`, `nickname_taken`, `full`, `left`, `owner_must_stay`, `standings`, `rate_limited`). `routePattern` maps `:leagueId` paths to their patterns. No code, nickname, league name, league id, user id or IP in any line.
- **Failure paths**, each with a test: switch off, no cookie, an invite code with `I`, `L`, `O` or `U`, a nine-character code, a lowercase code (accepted, normalised), a nickname over 20 characters, a nickname with a zero-width character, a league name over 40 characters, an extra key in a body, a bad league id, a duplicate nickname, the owner leaving with members left, standings for a league the caller is not in, a future day, and a rate-limited join.
- No existing route, test or the request log changes behaviour. No new dependency.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- The open nickname findings from `contract-change-7.md` (U+3164, U+2800, NFC normalisation): P2-63 revisits them in the contract; this task does not add its own rules.
- Recording verified results (P2-58), sync (P2-59), sign-in (P2-57), account deletion wiring and export (P2-64), the security review of invite-code guessing (P2-65), and the league UI and share link (P2-63).
- The gate change for the callback, deploys, the production migration, turning `ACCOUNTS_ENABLED` on, the email link (deferred by option C), any package install, and secrets.
