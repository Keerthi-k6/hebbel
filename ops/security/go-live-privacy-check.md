# Go-live privacy check: what the system stores versus what the pages say

Task: P2-10. Date: 2026-12-01. Branch: `task/P2-10` (dev head with the P2 chain: P2-01, P2-02, P2-03, P2-04, P2-07, P2-08).
Scope: every statement on the privacy, about and how-to-play pages, checked against the code on this branch. This is a check, not a verdict: the output is the table below, the specific answers, and a fix list for the owner. No code was changed.

Verdict in one line: the mechanics statements are true; three statements are false or incomplete (the human-review line, the no-login line during the Access phase, the Training Party line), and one true line is incomplete as a privacy disclosure (the third-party judge). Details and fix tasks below.

## 1. Statement table

Statuses: true, false, unclear. "Private phase" means the Access-gated workers.dev URL; "public" means after the section 14 switch.

| # | Page | Statement | Code that makes it true or false | Status |
|---|---|---|---|---|
| S1 | privacy | "There are no accounts and no login." | The app has no accounts (`app/packages/contracts/src/player-state.ts:55-90`, no user records server-side). But the private phase puts Cloudflare Access with a one-time PIN in front of every URL (playbook/go-live.md section 6), which is a login by email. True once Access is removed for the public phase. | false (private phase), true (public) |
| S2 | privacy | "Your network, loss and progress are saved on your device." | Player state is one localStorage key `hebbel.state` (`app/packages/contracts/src/player-state.ts:4`, `app/web/src/play/saved.ts:47-56,72-80`, ADR-008). The server stores only the hashed session id, the normalised answer, the result and a time (`app/api/src/storage/sessions.ts:86-111`). | true |
| S3 | privacy | "This site loads no third-party scripts, fonts or analytics." | No external origin appears in any page or bundle source; the CSP allows only `'self'` plus hashes for inline scripts (`app/web/src/build/headers.ts:89-106`). True for the browser. Incomplete as a privacy statement: the server sends the typed answer to Groq (check 2b). | true as written, incomplete |
| S4 | privacy | "Text that players type appears on public pages only after a human review approves it." | `/answer` stores `shown = 1` for a judged, unlisted, non-hall answer (`app/api/src/app.ts:517-518`). The reveal top list includes shown unlisted keys once 3 distinct sessions share the normalised answer (`app/api/src/rarity.ts:5`, `app/api/src/storage/sessions.ts:154-157`) and returns the typed text, truncated to 60 characters, to every player who finishes that prompt (`app/api/src/rarity.ts:43-54`). No human-review path exists anywhere in the code. See check 2a. | false |
| S5 | about | "It is a personal project. It has no accounts, no ads and no tracking scripts." | No ads and no tracking scripts: true (same evidence as S3). No accounts: same Access caveat as S1. | false in part (private phase) |
| S6 | how-to-play | Steps and rarity tiers (Slop 5, Baseline 20, Fine-tuned 45, Emergent 70, Frontier 100; 25 seconds). | Tier points match `app/packages/contracts/src/content.ts:45-89`; the timer is `TIMER_SECONDS = 25` (`app/api/src/app.ts:57`). | true |
| S7 | how-to-play | Guide example panel (Pinecone, Qdrant rows). | Permanent site copy, allowlisted in the leak check (D-071, `app/web/src/build/check-live-dist.ts:85-87`); public example copy only, never day content. | true |
| S8 | how-to-play | "Copy result ... Your typed answers stay out of it." | The share text and the challenge link carry tiers and totals only; the challenge payload schema has no answer field (`app/packages/contracts/src/player-state.ts:93-108`); the share card says so on the page (`app/web/src/components/ShareCard.tsx:92`). | true |
| S9 | how-to-play | "Your private recap also shows your answers and the network you built." | The recap shows the matched listed answer's display text; an unlisted answer shows its tier and points only, never the typed text (`app/web/src/play/ShareSection.tsx:90-114,278-288`). Slightly stronger than what the code does. | unclear (overstates) |
| S10 | how-to-play | "Open Training Party to play live." | Training Party is an unavailable menu entry only (D-065 item 6, deferred; `app/web/src/components/TitleScreen.tsx:22`). The sentence presents it as available. | false |
| S11 | how-to-play | Hall of Fame: "When public rankings are available, choose Post score..." | Conditional wording; no public rankings exist in the code. Honest as written. | true (conditional) |

## 2. Specific checks

### 2a. The `shown` flag versus the human-review line

`/answer` sets `shown = !isDevStub && (matched !== null || tier !== "hall")` (`app/api/src/app.ts:517-518`): a judged, unlisted, non-hall answer is marked shown. Where that answer appears:

- In-game, in the rarity reveal of `/answer` and `/timeout` responses: the top list includes unlisted keys with `shown = 1` once `UNLISTED_TOP_MIN_SESSIONS = 3` distinct sessions share the normalised answer (`app/api/src/rarity.ts:5`, `app/api/src/storage/sessions.ts:154-157`), and the player's typed text (normalised, up to 60 characters) is the display string (`app/api/src/rarity.ts:47-50`). Every player who finishes that prompt sees it. No human review happens anywhere in the code.
- On static public pages: never. The archive shows only curated content answers and estimated shares, and no closed-day source is wired (`app/web/src/pages/_archive.ts:6-13,57-59`).

Answer: yes, a typed unlisted answer is shown to other players before any review, in the in-game top list, after 3 sessions. The privacy line is false as written. The owner decides (fix F1): accept the in-game sharing and reword the line, or change the code (raise the threshold, or gate unlisted entries on review). The private phase makes the audience the owner only, so the exposure is limited until the site goes public; the line must be true before the public switch.

### 2b. The typed answer reaches Groq

The judge chain sends the prompt and the player's raw answer to `https://api.groq.com/openai/v1/chat/completions` (`app/packages/scoring/src/providers/groq.ts:9,43-58`), called server-side by the Worker. The browser never talks to Groq (CSP `connect-src 'self'`), so S3 is true as written, but a privacy page that lists third parties should name this one: the typed answer goes to Groq (a third-party AI service) for judging, with a 60-character limit (`MAX_ANSWER_LENGTH`, `app/api/wrangler.toml:30,67`). Groq's own retention of API inputs is the provider's policy; verify on the provider's page before the public phase. Fix F2 covers the wording.

### 2c. What Cloudflare keeps, Workers Logs, `wrangler tail`

- The app itself: the client IP is read for rate limiting and held in memory only (`app/api/src/app.ts:108-109,263-271`); it is never written to D1 or to a log field (the log allowlist has no IP field, `app/api/src/obs.ts:34-46`). This matches ADR-012 and T10.
- Cloudflare's platform, outside the app's control: request metadata and IP addresses in Cloudflare's own request logs, and the email address used for the Access one-time PIN (Access keeps sign-in records). Both exist in the private phase only; the email record disappears with the Access application. Disclose on the eventual policy page (fix F2).
- Workers Logs: see section 4. Recommendation: keep off.
- `wrangler tail --env production`: shows the structured events live, nothing retained. The lines carry only the allowlisted fields (event, route pattern, status, ms, day id, prompt id, stage, provider, model, judge ms, public reason) (`app/api/src/obs.ts:34-46,85-93`); raw paths are never echoed (`obs.ts:97-119`), and error lines carry the error class name only (`app/api/src/app.ts:618-630`). No answers, session ids, IPs or notes.

### 2d. What stays in browser storage

Three localStorage keys, no cookies set by the app:

- `hebbel.state`: the session id (a random UUID, `app/packages/contracts/src/player-state.ts:57`), tier history, cached network, totals, streak, today's round (tier, display, points per slot), settings (`player-state.ts:55-90`). The raw typed answer is not stored on the device; the recap's display strings come from the server's response.
- `hebbel.camera` (`app/web/src/play/camera-setting.ts:18`) and `hebbel.sound.style` (`app/web/src/audio/controller.ts:14`): display preferences.
- The session id is sent per request in the session header (`app/web/src/game/api/client.ts:104`); the server stores only its per-day HMAC hash (`app/api/src/session.ts:24-31`).
- In the private phase, Cloudflare Access sets its `CF_Authorization` cookie on the URL's host. That is platform, not app, and disappears with Access.

### 2e. Retention per D1 table after P2-08

The cron deletes rows older than `SUBMISSION_RETENTION_DAYS = 30` from `submissions`, `locks` and `reports` (`app/api/src/retention.ts:29-39`; `app/api/wrangler.toml:74,100-104`), logging counts only. Everything else is kept:

| Table | Contents | Retention |
|---|---|---|
| submissions | normalised answer, result, session hash, time | 30 days |
| locks | prompt/session hash, status, no-signal count, stored result | 30 days |
| reports | normalised answer, free-text note, session hash, time | 30 days |
| answer_counts | per-answer distinct-session counts, shown flag | kept indefinitely |
| score_cache | judge verdicts per normalised answer | kept indefinitely |
| bank | pre-scored listed answers | kept indefinitely (rebuilt by the bank run) |
| judge_budget | daily judge call count | kept indefinitely (one row per day) |
| days, prompts, answers | empty in v1 (content is bundled, `CONTENT_SOURCE = "bundled"`) | n/a |

Owner decision still open (carried from P2-08, go-live question 6): one 30-day window serves all three tables. Two effects to weigh: a lock deleted after 30 days lets the same session replay an old prompt; and 30 days bounds how long a report note stays readable for the weekly review. Confirm 30 days for all three, or name other windows.

### 2f. The reports free-text note

The note is length-limited by the request schema, then cleaned of control, bidi and zero-width characters before storage; a note made only of hostile characters stores null (`app/api/src/sanitise.ts:37-40`, `app/api/src/app.ts:576-588`). No route ever reads `reports` back (the only readers are tests), so it exists for the owner's manual review via D1 queries, and it is deleted after 30 days. The privacy page does not mention that a report can carry a free-text note; the eventual policy should (fix F2).

### 2g. The daily salt versus the single seed

ADR-012 says the session-hash salt "rotates daily". The code derives a per-day salt from one permanent seed: `salt = HMAC(SESSION_SALT_SEED, "salt:<dayId>")`, then `hash = HMAC(salt, sessionId)` (`app/api/src/session.ts:24-31`). The privacy effect ADR-012 wants holds: without the seed, hashes from different days cannot be correlated, and the raw id is never stored. But the seed itself never rotates (go-live section 7: treat it as permanent, because changing it makes old locks unreachable). So: the salt is derived daily from a fixed seed, not a secret that is replaced daily. The wording in ADR-012 should be corrected (fix F5, planner action).

## 3. Fix list

| # | Item | Type | Private phase | Going public |
|---|---|---|---|---|
| F1 | Typed unlisted answers appear in the in-game top list after 3 sessions, against the human-review line. Decide: accept and reword, or change the code (threshold, or review gate). | owner decision | Low impact: the audience is the owner only. | Must be settled before the switch; the privacy line must be true. |
| F2 | Copy fixes: privacy page (no-login caveat during Access, name Groq as the judge processor, mention report notes and Cloudflare's platform records, reword the typed-text line per F1), about page (same no-accounts caveat), how-to-play (Training Party is unavailable; recap wording S9). | copy change, task P2-12 | Optional but recommended before the first live URL. | Required before the switch. |
| F3 | Add `Strict-Transport-Security: max-age=31536000` to the `_headers` set (section 5). | code change, task P2-13 | Optional (Access already forces https through the platform). | Recommended before the switch; `audit:headers` flags its absence on https. |
| F4 | Retention windows: confirm 30 days for submissions, locks and reports, or name other windows (check 2e). | owner decision (carried from P2-08) | Confirm before the first deploy; the cron runs from day one. | Same decision carries over. |
| F5 | ADR-012 wording: "a secret that rotates daily" should read "a per-day salt derived from a fixed secret seed" (check 2g). | doc change, planner action | Any time. | Any time. |

Note on task ids: P2-12 and P2-13 were parked names in playbook/go-live.md (the cross-origin option and the in-Worker gate). The fix tasks take those ids because they continue from the highest id in `tasks/todo/`; the parked tasks need renumbering (P2-18 and P2-19 per D-106; P2-15, P2-16 and P2-17 already exist as merged tasks)

## 4. Workers Logs recommendation

Recommendation: do not enable Workers Logs (`observability` in `wrangler.toml`) for the private phase.

Reason: Workers Logs retains invocation records on Cloudflare's side, and such records can carry request metadata, including IP addresses, outside the app's control. ADR-012 and T10 say IP addresses are not stored; enabling retention of platform metadata would contradict the statement the privacy page is being fixed to make. The observability need is already met without it: the structured events cover requests, answers, the empty-day path and errors with an allowlisted field set (`app/api/src/obs.ts`), the metrics dashboards show volume and errors, `wrangler tail` shows the same lines live, and the D1 queries cover the judge budget. Revisit only if a production problem needs retained logs, and then only with the owner's sign-off and after verifying on Cloudflare's docs exactly what a retained record holds (verify on the provider's page).

## 5. Header set decision: HSTS

Decision: yes, Strict-Transport-Security belongs in the go-live header set.

- The site is https-only: workers.dev serves https, and the public switch refuses an http or localhost site URL (`app/web/src/build/headers.ts:71-79`).
- The security tooling expects it: `audit:headers` reports a missing Strict-Transport-Security on https as a medium finding (`app/tools/security/src/headers.ts:133-141`), so every future header audit of the live site would flag the set P2-03 ships.
- The cost is nil and the risk is low. Recommended value for v1: `Strict-Transport-Security: max-age=31536000`, without `includeSubDomains` and without `preload`: the workers.dev host has no subdomains to protect, and a custom domain later may want to host other subdomains.

Task P2-13 adds the line to `buildHeadersFile` and its test. The header is a transport-security measure, not a privacy one, but it belongs in the same file and the same review.

## Checks

- `cd app && npm run ci`: not run by this task (the planner session has no shell; no code changed, only this file and two task files under `tasks/todo/`). Run it before review.
- Owner: read this file and fill in the sign-off line below.

## Pre-sign-off run results (recorded by the queue session, 2026-12-01)

- `cd app && npm run ci` — pass, recorded for the dev head b7a2f75 and again at f777f82 after the P2-12 merge; the D-105 batch review ran it green on the reviewed head (2379 tests).
- `npm run build:live -w @hebbel/web` — pass: `check-live-dist: ok (dist)`, `headers: wrote dist/_headers with 3 inline script hash(es) (noindex)` (2026-12-01). The leak check's canary failure paths are covered by `check-live-dist.test.ts` in the suite.
- `npm run audit:headers -- http://127.0.0.1:4399` — 0 findings, 0 open high or critical (2026-12-01; `ops/security/2026-12-01-headers.md`), served via `npx wrangler dev --env production` so the Workers `_headers` file applies — an `astro preview` attempt first showed 5 findings that were artifacts of astro preview not reading `_headers`. HSTS is present in the served response (`Strict-Transport-Security: max-age=31536000`, per the D-106 decision in section 5); the audit tool does not check HSTS over http, per its note.
- `npm audit --omit=dev` — found 0 vulnerabilities (2026-12-01; one transient registry error on the first attempt, clean on retry).
- Not run here: `npm run audit:static` (needs semgrep, not installed on the Mac; run it in the dev container or the owner's terminal) and `npm run audit:dast` (ZAP not installed; the live URL sits behind the Access gate; deferred to the pre-launch audit per ADR-015).

## Owner sign-off

owner sign-off:
