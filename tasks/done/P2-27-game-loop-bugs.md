---
id: P2-27
title: Game loop bugs B-01 to B-03: back to menu, view answers, no instant correct answer
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 70
---

From decision D-117 and ops/bugs-2026-12-02.md. The owner played the live private site on a phone (Brave on Android, portrait) and found nine bugs; B-01 to B-03 break the loop of play, finish, go back, and come first.

## Goal

After the last prompt the player can get back to the menu; "View answers" on the finish screen shows the answers; a wrong answer never reveals the correct answer early — and the API provably never sends an accepted answer to the browser before the reveal the design allows.

## Read first

- `ops/bugs-2026-12-02.md` (B-01, B-02, B-03 and the closing rules)
- `ops/decisions.md` (D-117 — the order; D-094 for the back-navigation design if it covered the finish screen)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (the server scores, the client draws; accepted answers never reach the browser early)
- `app/web/src/play/**` (the game island: the finish screen, the recap, the result flow)
- `app/web/src/components/**` (TitleScreen, the result card, the recap components)
- `app/api/src/app.ts` (the /answer response shape — what the client receives)

## Allowed files

- `app/web/src/play/**` and its tests
- `app/web/src/components/**` and its tests (the game island components only — not the landing/FAQ/footer files, which belong to P2-28 and P2-29)
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (only if the B-03 API check finds a leak to fix; if the API is clean, do not touch these)
- `app/web/src/layouts/demo-build.test.ts` (the private-content scan's file parsing only, granted by the queue session under the D-063/D-066 standing permission: the owner's content runs wrote content/bank/*.json as arrays and content/bank/bank.sql as non-JSON, so the scan's day.entries resolution hit Array.prototype.entries and then JSON.parse crashed on the .sql file — both handled; the failure predates this task and blocks green CI on dev)
- `app/api/src/worker.smoke.test.ts` (the two stale content-shape expectations only, granted by the queue session under the D-063/D-066 standing permission: the owner published days 2026-12-02..04, so the bundled content changed — the production-shape test now asserts the D-029 invariant that survives any publish, and the local-play tour accepts any SCORED_BY stage; the failures predate this task and block green CI on dev)

## Acceptance criteria

- B-01: the finish screen offers a way back to the menu (a visible action, not only the browser back button), and the browser back button also works from the finish screen (the history handling the design allows). A test covers the action and the history path.
- B-02: "View answers" on the finish screen shows the run's answers (the design-allowed reveal on the recap). A test covers the reveal showing the answers of a finished run.
- B-03: after a wrong answer the correct answer is not shown at once — the result card shows the tier and the copy the design allows, and the accepted answer appears only where the design allows it (the finish-screen reveal). A test covers a wrong answer not revealing the correct answer on the card. Also check the API: inspect the /answer response (and any other response the client receives before the reveal) and prove with a test that no accepted answer reaches the browser before the design-allowed reveal; if it does, fix the response shape (the client gets what it needs to draw, never the list) and note the change in the final message.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Out of scope

- The layout bugs B-04 to B-09 (P2-28, P2-29), the shareable pixel card (parked in docs/future-scope.md — do not build it), any deploy, the P2-18 id.
