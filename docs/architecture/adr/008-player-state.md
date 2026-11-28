# ADR-008: Player state on the device

Status: accepted on 28 November 2026.

## Context

There are no accounts in version one, but the network, the mascot, the loss, the epoch count and the streak must persist between days. The server must never need the weights, and challenge links must carry tiers only.

## Decision

1. The source of truth is the tier history: for each played day, the day id and the seven tiers. Everything visual (weights, neuron levels, dead neurons for today, loss, stage) is derived by replaying the training rules in game core. The rules are deterministic and seeded by day id and prompt position.
2. A cached copy of the derived network (weights quantised to one byte each, base64) is stored next to the history so start-up is instant. If the cache is missing or the rules version changed, game core rebuilds it from history.
3. History older than 365 days is folded into a frozen base snapshot so the stored data stays small.
4. One localStorage key, `hebbel.state`, holding versioned JSON (`../contracts/player-state.ts`). A `migrate(from, to)` function upgrades old versions. Corrupt data is backed up under `hebbel.state.corrupt` and the player starts fresh with a notice.
5. Today's round in progress is saved after every answer, so a reload resumes at the same prompt with the same timer state rules (the timer restarts from 25 seconds for an unanswered prompt; already-scored prompts stay scored because the server holds the lock).
6. Streak counts consecutive UTC days with a finished round.
7. Challenge link: `#c=` followed by base64url JSON `{d: dayId, t: [tier indexes], s: totalB}`. It never contains answers.
8. Export and import of the state as a text code (for moving devices) is a later feature, not Phase 1.

## Alternatives considered

- Store weights only: cannot be rebuilt when rules change.
- Accounts: out of scope for version one.

## Consequences

- Clearing browser data resets the network. The about page should say so.
- Changing training rules changes everyone's picture on next load. That is acceptable and should be noted in release notes.

## Verify

- Stored size after 365 days stays under 20 KB (estimate), measured in task P1-03.
