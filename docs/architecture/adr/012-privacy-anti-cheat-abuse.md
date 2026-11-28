# ADR-012: Privacy, cheating and abuse

Status: accepted on 28 November 2026. Data retention needs the owner's confirmation (Q9).

## Context

The game has no accounts, collects free text, and depends on fair rarity. Bots could inflate counts, spam the judge, or fish for rare answers. The creator's name is on it.

## Decision

Privacy:

- Collect only what the game needs: an anonymous random session id (created in the browser), the normalised answer, the result and a time.
- Store a hash of the session id salted with a secret that rotates daily, never the raw id. IP addresses are used only in memory for rate limiting and are not stored.
- Raw submissions are deleted after 30 days (proposed). Counts and the score cache stay.
- No analytics, cookies or third-party scripts in Phase 1. A privacy page is required before public launch.

Fairness and cheating:

- The client never receives accepted answers, the bank or tiers before an answer is scored. The reveal (top answers) is only returned with a scored result or a timeout for that prompt.
- One scored attempt per prompt per session (`locks` table). Repeat calls return the stored result.
- Up to 3 `no_signal` retries per prompt (working value), inside the timer.
- Counts use distinct sessions only. Sessions that answer every prompt in under one second, or exceed the rate limit, are excluded from counts.
- Short timers stay, because answers can be looked up.

Abuse and cost:

- Rate limits per session and per IP (working values: 20 answer calls a minute per session, 60 per IP).
- Maximum answer length 60 characters, control characters stripped.
- The daily judge budget (ADR-006) turns overload into `no_signal`, never into a bill.
- Request bodies over 2 KB are rejected.

## Alternatives considered

- Accounts for anti-cheat: heavier than version one needs.
- Storing IPs: more data than the game needs.

## Consequences

- A determined cheater can clear localStorage to play again. Counts from obvious repeats are filtered, but the game does not try to be cheat-proof.

## Verify

- That Cloudflare provides a request rate-limiting option on the free plan, or implement counters in D1 (task P1-08).
