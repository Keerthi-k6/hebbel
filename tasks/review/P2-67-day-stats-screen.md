---
id: P2-67
title: Day stats screen: players, score distribution, percentile and most common answers, on the recap and on closed archive days
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 50
---

A web-only feature. The server side exists, so this task only fetches and renders.

## Goal

After a run, the recap shows where the player stands today: how many players, the score distribution, the player's percentile, each in the site's own style. A closed day's archive page shows the same block plus the most common answers per prompt. No login. No server change.

## Origin

The owner asked for an end-of-day stats screen like the genre's comparison games. P2-61 built `GET /api/v1/stats/:dayId` (`StatsResponseSchema` in `app/packages/contracts/src/stats.ts`). Nothing renders it yet.

## What the planner found in the code

- The endpoint (`app/api/src/stats/handler.ts`) needs no account and no session header. With a valid `SESSION_HEADER` it computes the percentile from the caller's stored answers, and only when the caller has answered every prompt of the day. So the server already holds the "day finished" context: no marker needs to be sent. The percentile is `null` otherwise (no header, a header for a session with no answers, or an unfinished day).
- The session id sits in the device's player state: `PlayerStateV1.sessionId` (`app/packages/contracts/src/player-state.ts`), read through `readState(browserStorage())` from `app/web/src/play/saved.ts`. The archive page already reads the device this way in `app/web/src/archive/SavedAnswers.tsx`.
- The response is a discriminated union on `dayClosed`. Open days are strict objects with no `mostCommon`. Closed days add `mostCommon`, a record from prompt id to up to 3 `{ display, pct }` entries (the `RarityRevealSchema.shape.top` rules).
- The recap is `RecapScreen` in `app/web/src/play/EndScreens.tsx`, rendered from `PlayView.tsx` for the `epoch_end` phase with `dayId`. The archive day page is `app/web/src/pages/archive/[day].astro`, which already mounts the `SavedAnswers` island with `client:visible`. The recap is for the day just played, which is open or just closed, so it normally gets the open shape. Archive pages exist only for closed days, so they get the closed shape.
- The API client interface (`ApiClient` in `app/web/src/game/api/client.ts`) is implemented or faked in `static-demo.ts`, `harness.ts` and `controller.test.ts`. Adding a method to it would touch all of them, so this task does not extend it (see "Fetch module").

## Decisions (made here, so the builder does not guess)

**(a) Where it shows.** One shared component, `DayStats`, used in two places:

1. The recap (`RecapScreen`), as a section after the score block and before the share section. Open-day shape in practice.
2. The archive day page, after `SavedAnswers` and before the prompts. Closed-day shape, with the most common answers.

The result screen and the title screen do not change. The component is an island on the archive page (`client:visible`, like `SavedAnswers`), so the static HTML carries no stats and the page keeps building without an API.

**(b) What it looks like.**

- **Players.** One line: "{n} players trained today" (open) or "{n} players trained on this day" (closed). One player reads "1 player". When `estimated` is true the line ends with "(estimate)", the same labelling the archive page uses for answer shares. With zero players the whole block reduces to one dry line: "Nobody on the network yet."
- **Distribution.** A row of bars, one per bucket in `distribution`, height proportional to `count` over the largest count. Bars are coloured with the tier colours the site already uses (the `Strip` language in `app/web/src/play/ShareSection.tsx` and `app/web/src/components/tiers.ts`), picking the tier whose points fall inside the bucket and a neutral colour where none does. The builder reads `TIERS` in the contracts to map points to tiers and writes the mapping as a small pure function with a test. Each bar has an `aria-label` ("{min} to {max} points: {count} players"); the row has a text alternative, and the player's own bucket is marked when the percentile and the player's points are both known (the recap knows `share.points`; the archive reads the saved record). The mark is a second signal beyond colour.
- **Percentile.** A plain number and one dry line in sentence case: "You matched or beat 62% of the network today." The server counts players at or below the caller, so "matched or beat" is the honest wording; do not say "beat". On a closed day, "today" becomes "on this day". When `estimated` is true, append "(estimate)". When `percentile` is `null`, show no percentile line at all: never a zero, never "unknown".
- **Most common answers.** Closed days only. For each prompt, the prompt number and up to 3 rows: `display` and `pct` as "about {pct}% of players (estimate)", matching the archive page's existing answer rows. Plain text only, rendered as text, never as HTML. A prompt with no entries shows nothing for that prompt.
- Sentence case everywhere, no spaces around dashes or slashes, short sentences.

**(c) The ADR-012 and ADR-013 rules the component enforces.**

- While the day is open, the screen shows players, distribution and percentile only. The component renders `mostCommon` only when `dayClosed` is `true` in the parsed response. It never reads a `mostCommon` key off an open response, and it never asks for one: the fetch module parses with `StatsResponseSchema`, whose open shape is strict, so a stray key fails the parse and the block shows the calm error state, not the data.
- The `estimated` flag is always honoured, as above.
- Nothing from the response is ever written to storage, logged or sent anywhere. The player's session id goes only into the `SESSION_HEADER` of this one request, as the answer calls already do.
- No accepted answers or raw player text reach the browser; the contract already guarantees it and the test feeds a hostile `display` (markup) and proves it renders as text.

**(d) Fetch module.** New `app/web/src/game/api/stats.ts` exports `fetchDayStats(dayId, { sessionId?, fetch?, timeoutMs? })`. It validates `dayId` with `DayIdSchema`, calls `GET ${API_BASE_PATH}/stats/${dayId}` with `SESSION_HEADER` when a session id is given (validated with `SessionIdSchema`; a bad id is dropped, not sent), reuses `ApiError` from `./errors` and the 10-second `REQUEST_TIMEOUT_MS` (an estimate), parses with `StatsResponseSchema`, and returns the parsed value or throws an `ApiError`. One retry on `network` and `internal`, as `read` does in `client.ts`. It is exported from `app/web/src/game/api/index.ts`. `ApiClient` itself is not changed. If the builder finds the error mapping cannot be reused without editing `client.ts`, copy the few lines; do not edit `client.ts`.

**(e) States.** Loading shows nothing at first, then a one-line "Loading the network…" only after 400 ms (an estimate), so a fast response does not flash. An error (network, 404, bad response, rate limit) shows one calm line: "Couldn't load today's stats." (closed: "Couldn't load this day's stats."), no retry loop, and never blocks the rest of the recap or the page. `day_not_open` and 404 are errors in this sense. The block is `aria-live="polite"` only for the state change, not for the data.

**(f) Where the session id comes from.** The recap passes the session id it already has access to through the stored state (`stored?.sessionId`, which `PlayView` already reads for the recap); the archive island reads it with `readState(browserStorage())`. No new storage key. A device with no stored state fetches without a header and simply gets no percentile.

## Read first

- `app/packages/contracts/src/stats.ts` and `app/packages/contracts/src/player-state.ts` (`sessionId`, `history`)
- `app/api/src/stats/handler.ts` (what the server does with the header; read only)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` and `docs/architecture/adr/013-accounts-friends-community.md` (the community layer: percentile, distribution, most common, answers hidden while a day is open)
- `app/web/src/play/EndScreens.tsx` (`RecapScreen`, `ScoreBlock`) and `app/web/src/play/ShareSection.tsx` (`Strip`, the tier tile language)
- `app/web/src/play/PlayView.tsx` (the `epoch_end` render near line 993, `stored`)
- `app/web/src/pages/archive/[day].astro`, `app/web/src/pages/_archive.ts` and `app/web/src/archive/SavedAnswers.tsx` (the island pattern to copy)
- `app/web/src/game/api/client.ts`, `errors.ts`, `index.ts` (the error shape and the read pattern)
- `app/web/src/play/end.css` (the end-screen styles)
- `ops/phase-3-plan.md` and `docs/10-locked-theme.md` (copy style, the "estimate" labelling)

## Allowed files

- `app/web/src/game/api/stats.ts` (new: the fetch module)
- `app/web/src/game/api/stats.test.ts` (new)
- `app/web/src/game/api/index.ts` (one export line)
- `app/web/src/stats/DayStats.tsx` (new: the shared component and its pure helpers)
- `app/web/src/stats/DayStats.test.tsx` (new)
- `app/web/src/play/EndScreens.tsx`
- `app/web/src/play/EndScreens.test.tsx`
- `app/web/src/play/PlayView.tsx` (only to pass the session id or a stats loader to the recap, if `RecapScreen` cannot get it otherwise)
- `app/web/src/play/PlayView.test.tsx` (only with the line above)
- `app/web/src/pages/archive/[day].astro` (mount the island)
- `app/web/src/play/end.css`
- `app/web/src/styles/game.css` (only if a shared token rule is truly needed; prefer `end.css`)

If the work needs `client.ts`, `static-demo.ts`, `harness.ts`, a contract, anything under `app/api/`, or any other file, stop and say so.

## Acceptance criteria

- **Fetch module.** Tests with an injected `fetch`: a 200 open response parses; a 200 closed response parses with `mostCommon`; an open response carrying a `mostCommon` key fails the parse (bad response); the session header is sent only when a valid id is given; an invalid day id never reaches the network; 404 `day_not_open`, 429 and a network failure map to the right `ApiError` kinds; one retry on network and 5xx, none on 4xx.
- **Component, open day.** Shows players, the distribution and the percentile, never a most-common section, even when the test passes extra props. Estimate labelling appears exactly when `estimated` is true. Zero players shows only "Nobody on the network yet." A `null` percentile shows no percentile line.
- **Component, closed day.** Adds the most common answers per prompt, plain text, at most 3 rows each, with "(estimate)" on the share text. A hostile `display` such as `<img src=x onerror=alert(1)>` appears as text in the test.
- **Distribution.** The tier-colour mapping is a tested pure function. Bars scale to the largest count, an all-zero distribution renders no bars, and each bar has an accessible label. Nothing relies on colour alone.
- **States.** Loading (after the delay), error and success are each tested. An error never throws into the recap or the archive page, and never hides the rest of them.
- **Recap.** `RecapScreen` renders the block (with a stub loader in tests) without changing its existing tests' expectations. Home, Hall of Fame, Copy result and the share section behave as before.
- **Archive.** The day page mounts the island with `client:visible`; the static HTML for a day contains no stats text (a build or render test, in the pattern `SavedAnswers.test.tsx` uses). Only closed days have pages, as `getStaticPaths` already ensures.
- **No server work, no contract change, no new dependency, no new storage key.**
- Copy is in house style: sentence case, no spaces around dashes or slashes, estimates labelled. No emoji.
- `npm run ci` passes.
- The block respects `prefers-reduced-motion` (no bar-grow animation when it is set, and none under the reduce-effects switch).

## Checks

- `cd app && npm run test -- web`
- `cd app && npm run ci`

## Stop condition

If the stats endpoint needs a "day finished" marker, a header or a field that the server does not already send, stop and say so. Do not invent one, and do not work around it on the client. (The planner read the handler and found none is needed: the percentile is `null` unless the session has answered every prompt.) The same applies if the session id stored on the device turns out not to be the id the answers were sent under (the percentile is then always `null`): stop and report, since the fix would be a server or storage change.

## Out of scope

- Leaderboards, friends, leagues and accounts (P2-58 and later), and any sign-in work.
- The 30-day aggregation question: an owner decision recorded in P2-61's log.
- Any server, contract, migration or Worker change, including caching the endpoint (it is `no-store` on purpose).
- The result screen, the title screen and the Hall of Fame page.
- Sharing the stats as a picture or text.
- Showing the player's own answers (they are never stored as text).
