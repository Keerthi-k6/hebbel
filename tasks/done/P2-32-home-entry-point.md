---
id: P2-32
title: Home is always the entry point: Back to title reaches home, and a reopen never lands on the recap (B-10, B-11)
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 60
---

From decision D-118 and ops/bugs-2026-12-02.md. The owner retested the live site after the B-01..B-09 deploy and found two high bugs: B-10 — "Back to title" on the finish screen does not go to the home page; B-11 — opening the site link again in the same browser lands on the previous finished game (the recap) instead of the home page.

## Goal

The home page is always the entry point and the target of Back to title — including after a reload and from the browser back button. A finished day may show a "come back tomorrow" or view-recap option on the home page, but never traps the player on the recap.

## Read first

- `ops/bugs-2026-12-02.md` (B-10, B-11)
- `ops/decisions.md` (D-118 — the ruling; D-094 for the back-navigation design; D-117 for the B-01 fix this builds on)
- `app/web/src/play/PlayView.tsx` (the P2-27 changes: popstateAction, runPopAction, the recap dismissal, the Back to title action)
- `app/web/src/play/ShareSection.tsx` (the exits row)
- `app/web/src/game/session/controller.ts` and `app/packages/game-core/src/state/player.ts` (resolveActiveDay — the restore path that reopens a finished day)
- `app/web/src/components/TitleScreen.tsx` (the home/title screen and its actions)
- the tests for all of the above

## Allowed files

- `app/web/src/play/**` and its tests
- `app/web/src/game/**` and its tests (the restore/route logic)
- `app/packages/game-core/src/state/**` and its tests (only if resolveActiveDay's shape must change; no contract change — the player-state contract is frozen)
- `app/web/src/components/TitleScreen.tsx`, `TitleScreen.test.tsx` (the home screen's finished-day state: come back tomorrow / view recap)

## Acceptance criteria

(Spec expanded by the queue session per the owner's B-12 entry in ops/bugs-2026-12-02.md, the named root cause of B-10 and B-11: the result and recap screens are a dead end. B-12 folds into this task as the required flow.)

- The required flow, as the spec: home is the only entry and every reload lands there; the result screen has View recap and Home; the recap has a back arrow to result and a Home button; the header logo links home on every screen; the browser back button steps recap to result to home; home after a finished day shows today's score, View result and Come back tomorrow (never forcing a replay); a run in progress shows Resume.
- B-10: "Back to title" (now Home) on the finish screen reaches the home page, not a stale recap or a re-entered finished day. The browser back button from the finish screen also reaches home. A component test covers both paths.
- B-11: opening the site in a browser with a finished day in storage lands on the home page, never the recap. The restore logic (resolveActiveDay or its caller) is fixed so a finished day resolves to home with its "come back tomorrow" / view-recap options offered there. A unit test of the restore logic covers the finished-day case (Playwright may be unavailable — a unit test is acceptable per D-118).
- B-13 (folded in by the queue session per the corp session's report — the same recap and restore code): "View answers" on the recap shows no answer text from round 3 on; in the saved state today.results.N.display is null for rounds 3 to 7, so the earlier B-02 fix only scrolled an empty list into view. Fix: fall back to the text the player typed when the judge returns no display (seen on the fixture judge; check the live judge path too). A unit test covers the null-display fallback.
- The recap stays reachable by choice: from home, a view-recap option can open the finished day's recap, and leaving it returns to home. The player is never trapped: every path out of the recap reaches home.
- No contract change: the player-state schema is untouched; if the restore shape must change, it changes in the caller, not the frozen contract.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- P2-31's files (the playwright config and tools guard — another task owns them), the shareable pixel card (parked), the P2-18 id, any deploy.
