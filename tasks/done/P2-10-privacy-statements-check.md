---
id: P2-10
title: Privacy statements checked against what the code stores
phase: 2
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P2-04, P2-08]
turn_budget: 40
---

## Goal

Before a live URL exists, write down exactly what the live system stores, sends and logs, and compare each public privacy statement with it. This is a check, not a verdict: the output is a table and a fix list for the owner. Builder: the planner or the security reviewer (Opus), propose only.

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 6, 10, 11 and Appendix A)
- `app/web/src/pages/privacy.astro`, `about.astro`, `how-to-play.astro`, `app/web/src/pages/_pages.ts`
- `app/api/src/app.ts` (what is written, and the `shown` flag on judged unlisted answers), `app/api/src/storage/sessions.ts`, `app/api/src/session.ts` (hashing and the salt), `app/api/migrations/0001_init.sql`, `app/api/src/obs.ts`, `app/api/src/retention.ts`, `app/api/wrangler.toml`
- `app/web/src/game/session/index.ts`, `app/web/src/game/api/session-id.ts` and the player-state storage code (what stays on the device)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`, `docs/architecture/adr/008-player-state.md`, `docs/architecture/04-threat-model.md` (T10)

## Allowed files

- `ops/security/go-live-privacy-check.md` (new)
- new task files in `tasks/todo/` for fixes

## Acceptance criteria

1. A table of every statement on the privacy, about and how-to-play pages, each with: the code that makes it true or false (file and line), and a status (true, false, unclear).
2. Specific checks, each answered with evidence: the privacy page says typed text reaches public pages only after a human review, while `/answer` sets `shown` for a judged, unlisted, non-hall answer: is that answer shown publicly before review, and where; the player's typed answer is sent to Groq (a third party), which the page's "no third-party scripts" line does not mention; what Cloudflare itself keeps (request metadata and IP addresses in platform logs, Access email records), what Workers Logs would record if enabled, and what `wrangler tail` shows; what stays in browser storage; the retention of each D1 table after P2-08; the reports free-text note; the daily salt versus the single seed (ADR-012 says the salt rotates daily, check what the code does).
3. A fix list, each item either a copy change, a code change (as a follow-up task file) or an owner decision, with the effect on the private phase versus going public marked.
4. Observability: a recommendation on whether Workers Logs (`observability` in `wrangler.toml`) may be enabled, with the reason.
5. The owner signs the file at the end (a line `owner sign-off: <name> <date>` left empty by the planner).

## Checks

- `cd app && npm run ci`

(Amendment note by the queue session: the original check line carried trailing prose, which the finish script's parser rejects; the check itself is unchanged — no code changed, only markdown.)
- Manual step for the owner: read the file and fill in the sign-off.

## Out of scope

- Writing the final privacy policy text (a later task once the owner decides the questions).
- Legal review. Claude is not a source of legal advice; the owner takes the findings to their own advisers if they want them.

- `playbook/go-live.md` (the four parked-task id lines only, granted by the queue session under the D-063/D-066 standing permission: the check's fix tasks take the ids P2-12 and P2-13, which go-live.md used for the parked cross-origin option and in-Worker gate; the parked tasks are renumbered P2-15/P2-16 with a note)
