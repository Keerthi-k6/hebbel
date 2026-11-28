# ADR-013: Optional accounts, friends and the community layer

Status: accepted on 28 November 2026 (direction set by the owner). Built after the prototype; the prototype only keeps the door open.

## Context

Anyone must be able to play without logging in. The owner also wants players to compete with friends and to save progress if they choose. Games in this genre usually work like this: everyone plays the same daily round without an account, results are shared as spoiler-free text, and an optional account adds saved stats across devices and leaderboards with friends.

## Decision

Without an account (always available):

- Full game, progress on the device (ADR-008).
- Share text and challenge links that compare two players' tiers for the same day (Phase 1).

With an optional account:

- Save progress: the player's history and network sync to the server, so they survive a cleared browser or a new device.
- Friend leagues: create a league, share an invite link or code, and see daily and weekly standings (points, streak, best tier). Answers stay hidden until the day is over.
- Leaderboards use only results the server recorded, never scores claimed by the client, which also makes cheating harder.

When to ask:

- A gentle, skippable prompt after a finished round ("Save your network and play with friends. Sign in, optional."). Never before playing.

Sign-in:

- Passwordless only: sign in with Google or GitHub, or an email link. No passwords to store.
- The provider is chosen in its own phase by cost (must be free at launch scale) and privacy. Options to compare then: OAuth implemented in the Worker, or a hosted auth service with a free tier.

Community layer (the "collective model" question):

- Each player's network stays personal. That is the genre norm and keeps the mascot theirs.
- The community is felt through shared data, as other rare-answer games do: rarity comes from everyone's answers, and after each round a stats panel shows how many played today, the score distribution, the player's percentile and the most common answers.
- A shared "community network of the day" visual is a later idea, not a commitment.

## Data (later phase)

New tables: `users`, `identities`, `player_state` (server copy of the history), `leagues`, `league_members`, `daily_results` (tiers and points only). Accounts link their past anonymous session results on first sign-in.

## Consequences

- Accounts mean personal data (an email address): a privacy policy, data export and deletion, and a consent check before launch.
- Contracts reserve an optional `account` field in player state and additive `/api/v1/auth/*` and `/api/v1/leagues/*` endpoints. Nothing in Phase 1 depends on them.
- New proposed phase order in `../../11-build-phases.md`: accounts and friends come after content automation and before hardening.

## Verify

- Free-tier limits and terms of the chosen sign-in option before that phase starts.
