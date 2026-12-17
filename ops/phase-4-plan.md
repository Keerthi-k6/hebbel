# Phase 4 plan: accounts and friends

For the owner. Short, current, and honest about what exists, what is left, and what needs you. Estimates are estimates. Written 2026-12-17.

## The goal (docs/11-build-phases.md, ADR-013)

Optional passwordless sign-in, progress sync across devices, friend leagues with invite links, and a daily community stats panel. Anyone still plays without an account. Leaderboards use only results the server recorded. Answers stay hidden until the day is over.

## What already exists

- The contract door is open: `PlayerStateV1.account` is a reserved optional field (`userId`, `syncedAt`) in `app/packages/contracts/src/player-state.ts`. Nothing reads it yet. ADR-013 reserves additive `/api/v1/auth/*` and `/api/v1/leagues/*` routes.
- The patterns new auth code should copy: signed cookies with a purpose-derived HMAC key and constant-time compare (`app/api/src/gate.ts`), per-day salted session hashes that never store the raw id (`session.ts`), in-memory fixed-window rate limits with no stored IPs (`ratelimit.ts`), and the allowlisted log fields that never carry answers, ids or IPs (`obs.ts`).
- D1 is provisioned in production (binding `DB`, one migration, `0001_init.sql`). The server already records one scored result per prompt per session in `locks`, kept for 30 days by the retention cron. That is the raw material for verified results.
- The privacy bar is written down: `ops/security/go-live-privacy-check.md` and ADR-012. Today the pages truthfully say "no accounts". An email address changes that.

Not there yet: no users, no identities, no auth secrets, no sign-in provider, no account cookie, no privacy policy text that covers personal data.

## Order of work, proposed

Sizes are estimates. The whole phase is an estimate until the provider is chosen, because that choice decides how big P2-57 is and whether a package or a third party enters the picture.

1. **P2-54 contract additions** (small to medium). Additive schemas for the account, sync, link, leagues and stats routes, a separate error set for them, and an `ACCOUNTS_ENABLED` switch that defaults to off. Nothing existing changes shape. No dependencies, no owner gate. Task file: `tasks/todo/P2-54-account-league-contracts.md`.
2. **P2-55 sign-in provider comparison** (small, L0, planner writes, owner decides). A one-page comparison: OAuth (Google, GitHub) plus email links implemented in the Worker, against one or two hosted auth services with a free tier. For each: free-tier limits at launch scale, terms, where user data lives and who processes it, the email-link sender (a Worker cannot send mail on its own; this is a third party either way), secrets needed, packages needed, lock-in and exit cost. Output: a draft ADR-016 with the decision left blank. Free-tier numbers are verified on each provider's own page on the day, not from memory.
3. **P2-56 D1 schema and storage layer** (medium). Migration `0002` with `users`, `identities` (provider plus opaque subject, no tokens stored), `player_state` (server copy), `leagues`, `league_members`, `daily_results` (day id, user id, tiers, points, verified flag, nothing else), plus the storage functions and tests against local D1. Provider-neutral, so it can run in parallel with P2-55. Applying it to the production database is an owner step.
4. **P2-61 community stats endpoint** (medium). `GET /api/v1/stats/:dayId`: players today, score distribution, the caller's percentile, and the most common answers only once the day is closed (ADR-012). Built from `locks` and `answer_counts`, so it needs no account and can ship before sign-in does. Below `RARITY_MIN_SAMPLES` it says "estimated".
5. **P2-57 auth endpoints** (large, high risk, owner merge). Sign-in start and callback for the chosen provider, the account cookie (same shape as the gate cookie, its own purpose string), `me`, sign-out, and rate limits on every auth route. Blocked by P2-55 and by the owner's secrets.
6. **P2-58 link anonymous history on first sign-in** (medium). The client sends its session id once. The server recomputes the per-day hashes for the retained days, copies those locked results into `daily_results` as verified, and imports older device history into `player_state` as unverified (personal only, never in standings). One session links to one account, first link wins.
7. **P2-59 progress sync** (medium). Get and put the server copy of player state, with a last-writer rule keyed on `updatedAt` and a conflict reply instead of a silent overwrite. Needs a route-specific body limit above ADR-012's 2 KB (a full state with the network cache is larger); that deviation needs planner approval in the task.
8. **P2-60 leagues, invite links and standings** (large). Create, join by code, leave, list, and daily and weekly standings (points, streak, best tier) from verified `daily_results` only. Invite codes are random and unguessable, rate-limited on join. Standings carry no answer fields at all; a league-scoped nickname is the only name shown, never an email.
9. **P2-62 the optional sign-in prompt and account menu** (medium). A skippable "Save your network and play with friends. Sign in, optional." after a finished round, never before playing, dismissable for good. Sign in, sign out and sync status in the menu. Stays hidden while `ACCOUNTS_ENABLED` is off.
10. **P2-63 leagues and stats UI** (medium to large). The league screens, the invite share link, standings, and the stats panel on the recap.
11. **P2-64 privacy and consent** (medium, high risk, owner merge). The privacy page rewritten for accounts (the owner writes or approves the text), self-service export (a JSON download of everything tied to the user), self-service account deletion (removes users, identities, player_state, memberships and daily_results; the anonymous counts stay, as today), retention windows for the new tables, and the consent line shown at sign-in. Must land before `ACCOUNTS_ENABLED` is turned on anywhere real.
12. **P2-65 phase 4 security and privacy review** (small to medium, L0). The security reviewer on the auth surface (cookie, callback, open redirects, session fixation, invite-code guessing, account linking abuse) and a rerun of the go-live privacy check against the new pages.

Dependencies in short: P2-54 first. P2-55, P2-56 and P2-61 can run side by side after it. P2-57 waits on P2-55 and the owner. P2-58, P2-59 and P2-60 follow P2-57 and P2-56. UI comes after its endpoints. P2-64 and P2-65 gate the switch.

## What needs the owner

- **The provider choice** (P2-55). The planner writes the comparison; you pick. Nothing past P2-56 is sized properly until then.
- **Secrets.** OAuth client ids and secrets, or a hosted provider's keys, and any email-sending key. Set with `wrangler secret put`, never in a file or an agent's context.
- **Accounts with third parties.** Registering OAuth apps with Google and GitHub, or signing up for a hosted auth service or an email sender. Agents do not register or claim anything.
- **Package installs.** If the chosen option needs an SDK or an OAuth library, adding it is your call. The in-Worker option can likely use Web Crypto and `fetch` alone (an estimate, to confirm in P2-55).
- **Anything billed.** Every option must be free at launch scale (ADR-013). If one only works with a card attached, that is your decision, with a hard cap first.
- **The privacy policy text** and the consent wording (P2-64). Agents draft; you approve the words that carry your name.
- **Retention windows** for the new tables, and whether unverified imported history is kept at all.
- **Production steps:** applying migration `0002` to the production D1, deploys, and turning `ACCOUNTS_ENABLED` on.
- **Merges** of the high-risk tasks (P2-57, P2-64) and any merge to `main`.

## Open questions for the owner

- The name shown in league standings. Proposal: a nickname the player picks when joining a league, at most 20 characters, plain text, sanitised like report notes, never the email or the provider's display name.
- Linked history older than the 30-day lock window can only come from the device. Proposal: import it for personal stats and sync, mark it unverified, and keep it out of standings.
