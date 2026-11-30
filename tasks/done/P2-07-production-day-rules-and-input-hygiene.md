---
id: P2-07
title: Production day rules and report note hygiene
phase: 2
workstream: api
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-04]
turn_budget: 40
---

## Goal

Two live-readiness items from the Phase 1 exit list (D-029): in production the fixture day is never served as today, and report notes lose control and bidirectional characters before they are stored. Builder: the api builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 2 and 12)
- `app/api/src/content/days.ts` and `days.test.ts` (`openDays` falls back to the fixture), `app/api/src/app.ts` (`/day/today`, `/day/:dayId`, `/report`, `/health`), `app/api/src/prodguard.ts` (from P2-01), `app/api/src/obs.ts` (from P2-04)
- `app/api/src/storage/sessions.ts` (`insertReport`), `app/packages/contracts/src/api.ts` (`ReportRequestSchema`, `MAX_REPORT_NOTE_LENGTH`)
- `tasks/todo/P1-18-phase-1-exit.md` (D-029 bullets), `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`

## Allowed files

- `app/api/src/content/days.ts`, `app/api/src/content/days.test.ts`
- `app/api/src/sanitise.ts` (new), `app/api/src/sanitise.test.ts` (new)
- `app/api/src/app.ts`, `app/api/src/app.test.ts`

Do not change the frozen contracts. If another file is needed, stop and say so.

## Acceptance criteria

1. `openDays` and `findDay` take an option `allowFixture` (default true, so local behaviour and existing tests are unchanged). `app.ts` passes `allowFixture: false` when the raw env has `ENVIRONMENT === "production"`.
2. With `allowFixture: false` and no published day for today's UTC date: `GET /api/v1/day/today` returns 404 `not_found` "No day is open."; `GET /api/v1/day/<fixture day id>` returns 404 `not_found`; `POST /answer` and `/timeout` for a fixture prompt return 404; `GET /api/v1/health` returns `ok: false`. One `no_day_open` event is logged per isolate start and per request to `/day/today` (no more than that).
3. A test shows that, in production, a fixture day that the bundle contains is never returned from any route, and that a published day for today is returned normally. A test shows the grace window still opens yesterday's published day just after 00:00 UTC.
4. `sanitise.ts` exports `cleanNote(note: string): string | null` that: removes C0 and C1 control characters, U+2028 and U+2029, the bidi marks and overrides (U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), zero-width characters (U+200B to U+200D, U+FEFF); collapses runs of whitespace; trims; returns `null` for an empty result. Tests include a note made only of hostile characters (null), a right-to-left override inside a sentence, a note that grows or shrinks across the limit, and an ordinary note that passes unchanged. The limit `MAX_REPORT_NOTE_LENGTH` is still enforced by the schema before cleaning.
5. `/report` stores `cleanNote(note)` instead of the raw note. Existing report tests stay green and one new test asserts the stored value for a hostile note.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- api` (amended by the queue session: the original line `npm run test -- app/api` matches no test files because vitest filters are root-relative from app/; the builder ran the equivalent green and full CI green)

## Out of scope

- Replaying the previous published day when no day is open (product decision, see the questions in `playbook/go-live.md`).
- Moving rate limits out of memory, excluding fast sessions from counts (before public).
- Retention (P2-08).
