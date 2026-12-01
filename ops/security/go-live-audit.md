# Pre-live security audit: the private go-live stack

Task: P2-11. Date: 2026-12-01. Branch: `task/P2-11` (dev head with the P2 chain: P2-01 to P2-10).
Scope: what the first deploy actually ships — the production Worker config, the live web build pipeline and its leak check, the content publish guard, the smoke script, the dependency acceptances and the deploy hygiene. It replaces the parts of P1-20 and P1-18 that gate a private URL (go-live runbook, appendix A). The full pre-launch audit for going public (ADR-015) is out of scope.

Method and limits: this audit was written by a session with no shell. Every claim below is a static reading of the code on this branch, with file and line. The command runs the task asks for (builds, the dist check, the audit tools, the test suites, the npm dist-tag queries) are listed in "Checks to run before sign-off" with the result each must show; the queue session or the owner records the results here before signing. Nothing was executed and no code was changed.

Verdict in one line: no high finding is open. The config, guard, leak check, retention and smoke script do what the runbook claims; the open items are one medium header gap already in flight (P2-13), one carried owner decision (LGPL builds), and two accepted deferrals that the passphrase gate (P2-19) covers in the private phase.

blocks merge to main: no

## 1. Production config and the guards

Verdict: pass. No dev flag, fixture chain, dev seed or key is present in the config, and the runtime and pre-deploy guards fail closed.

- `workers_dev = false` at the top level: `app/api/wrangler.toml:10`. A plain `wrangler deploy` without `--env production` publishes nothing and keeps the placeholder database id, which fails.
- `preview_urls = false` in production: `app/api/wrangler.toml:50`. No second, ungated hostname next to the passphrase gate.
- Production vars: `ENVIRONMENT = "production"` (`wrangler.toml:59`), `JUDGE_CHAIN = "groq:openai/gpt-oss-20b"` (`wrangler.toml:56`), `CONTENT_SOURCE = "bundled"` (`wrangler.toml:77`). No `JUDGE_MODE` key anywhere in the file; the string `dev-stub` appears only in the local `dev` script (`app/api/package.json:16`), never in `wrangler.toml` or any other script. The dev seed `local-dev-only-seed` appears only in that same `dev` script.
- No secret is a var: `GROQ_API_KEY` and `SESSION_SALT_SEED` appear in no `[vars]` or `[env.production.vars]` section; the file comments say so and the code never reads them from vars.
- The only secrets the code reads are the two: `GROQ_API_KEY` (`app/api/src/judge.ts:72-74`, `app/api/src/devstub.ts:100`, `app/api/src/prodguard.ts:40-43`) and `SESSION_SALT_SEED` (`app/api/src/session.ts:24-31` via `cfg`, `app/api/src/prodguard.ts:30-39`). A search of `app/api/src` for key, secret and token shapes finds no third one. The dev-only flags `JUDGE_MODE` and `ALLOW_FIXTURE_DAY` are read from the raw env (`app/api/src/app.ts:65-74`) but are flags, not secrets, and the production guard rejects both paths.
- Runtime guard: `productionConfigProblems` (`app/api/src/prodguard.ts:18-48`) fails every route closed, health included, while a production rule is broken (`app/api/src/app.ts:169-173`): no `JUDGE_MODE`, no `fixture` in the chain, a seed that is present, at least 32 characters and not the known dev seed, a Groq key, bundled content. Problem texts name fields, never values (asserted by `app/api/src/prodguard.test.ts:106-124`).
- File tests: `app/api/src/config.test.ts:199-205` runs eight checks over the real `wrangler.toml` (dev flags, secret vars, production name, groq chain, assets directory, real D1 id, bundled content, URL comment), and lines 207-303 plant each violation once and watch its check fail. `app/api/scripts/predeploy-check.mjs:75-123` repeats the rules for the deploy path and adds the placeholder-id, stale-bundle and zero-future-days blockers (`predeploy-check.mjs:133-162`).
- Cron only in production (`wrangler.toml:103-104`); no `observability` key anywhere in the file, so Workers Logs stay off (the P2-10 decision, kept).
- Fixture day: the empty-day path no longer depends on the dev flag staying out of a deploy — `isProductionEnv` closes it unconditionally when the raw env says production (`app/api/src/app.ts:73-74,127-129`).

Test runs to quote at sign-off: `npx vitest run src/prodguard.test.ts src/config.test.ts scripts/predeploy-check.test.ts` from `app/api/` (or the full `npm run ci`) — expected: all pass. Result: recorded by the queue session before sign-off.

## 2. Live build, dist check and the audit tools

Verdict: pass by construction; the runs are pending (no shell in this session).

The chain is `deploy` and `deploy:dry` in `app/api/package.json:14-15`: both run `build:live -w @hebbel/web`, which builds the site and then runs the leak check and the header writer on the fresh dist, so an old demo build in `app/web/dist` is never uploaded and the checks cannot be skipped. `deploy` runs `predeploy:check` first.

What each step must show when the queue session or owner runs it:

- `npm run build:live -w @hebbel/web` then the dist check: `check-live-dist: ok (../web/dist)`.
- `npm run audit:static` (semgrep): no open high or critical finding; a new file under `ops/security/` with `blocks merge to main: no`.
- `npm run audit:licences`: the known LGPL `sharp-libvips` entries only (see finding F-B); nothing new off the allowlist.
- `npm run audit:headers -- <local url>` against the built output served locally: expect exactly one medium finding, the missing Strict-Transport-Security, until P2-13 lands; everything else clean (the set in `app/web/src/build/headers.ts:113-126` otherwise matches the checker in `app/tools/security/src/headers.ts`).
- ZAP (`audit:dast`): a Worker served through `wrangler dev` with static assets is not a stable ZAP target (the assets binding and the guard's 500 responses change the crawl surface), and the private URL is Access-gated, which blocks an unauthenticated scan by design. Say so and accept the hand-check list instead: the header set and CSP are generated and unit-tested (`app/web/src/build/headers.test.ts`), the leak check covers the bundle contents, the smoke script checks the gate, robots, headers and the stub-off markers against the live site (go-live step 8), and the semgrep run covers the source. A full ZAP baseline against the deployed site belongs to the pre-launch audit (ADR-015), after the public switch decision.

Result of the runs: recorded by the queue session before sign-off.

## 3. Content leak check with a planted canary

Verdict: pass by construction; the run is pending.

- The check decodes the real generated Worker content: `loadBundledNeedles` reads `app/api/src/content/bundled.generated.ts`, base64-decodes every day and fixture blob, and collects prompt ids, explanations, source URLs and every listed answer or alias of 12 or more characters (`app/web/src/build/check-live-dist.ts:30-39,131-189`). Each needle is searched plain, JSON-escaped and base64-encoded (`check-live-dist.ts:161-184`), so a leak in any of the three forms fails.
- Planted canary cases exist as tests (`app/web/src/build/check-live-dist.test.ts`): a synthetic day bundled in the generated-file shape fails in plain, JSON-escaped and base64-only form (lines 204-235); the real bundled content is decoded and a planted source URL fails (lines 255-262); the allowlisted guide-panel copy passes while a near miss fails (lines 237-253); dev strings, key shapes and demo markers each fail with the file named and the matched text never printed (lines 121-158).
- The check runs outside the workspace build on node builtins only, so it cannot be defeated by a build-plugin change, and it throws when dist is missing (lines 264-266).

Result of the build and check run: recorded by the queue session before sign-off.

## 4. Judge injection resistance in the live chain

Verdict: untested in the live chain; accepted for the private phase on the fixture-eval result.

- The golden set carries injection and attack cases (`content/golden/v0.jsonl`), and the eval gate covers injection resistance (P1-15, ADR-006).
- The live run needs the owner's key in their own shell (go-live runbook step 2, item 8): `npm run eval -- --chain groq:openai/gpt-oss-20b`. The owner runs the command; the auditor reads the report. No live report exists yet, so injection resistance in the live Groq chain is untested.
- The private phase proceeds on the fixture-eval result only. The exposure is bounded: the audience is the owner alone behind Access, the answer is passed as a JSON data field with a 60-character limit and control-character hygiene, the judge has no tools and a strict output schema, and overload becomes `no signal. try again`. The live eval gate must pass before the public switch.

## 5. Dependencies: re-acceptance in writing

Verdict: re-accepted for the private phase, with one carried owner decision (F-B) and one check to run (F-C).

Re-check of `ops/security/2026-11-29-api-dev-dependency-acceptance.md`:

- The D-029 overrides stand in `app/package.json:49-54` (`sharp` pinned to 0.35.5, `undici` 7.30.2 under miniflare). They are dev-only: `npm audit --omit=dev`, which `npm run ci` runs, is clean, so none of it reaches the web bundle or the deployed Worker. The packages run on the owner's machine and in the container, behind its firewall.
- Dist-tag re-check (D-033): `npm view miniflare dist-tags` and `npm view wrangler dist-tags` need registry access; this session has no shell. The command is in "Checks to run before sign-off". If a stable release carries the fixes, removing the overrides is a small follow-up task (the next free id is P2-20; ask the planner); if not, the re-acceptance below stands.
- Re-acceptance: the two high advisories (sharp, undici under miniflare) and the dev-only tooling exposure are re-accepted for the private phase under D-029 and T9, on the same grounds as the 2026-11-29 acceptance (dev-only, clean production audit, container firewall). The acceptance ends at the pre-launch audit or when the overrides can go, whichever comes first.
- LGPL `sharp-libvips` (F-B): still an open owner decision, carried from the 2026-11-28 dependency acceptance. The builds sit in the web dependency chain through astro's optional `sharp`, so the question is not dev-only. It must be settled before the first deploy per the 2026-11-29 note ("before Phase 2"). The owner records the decision in the sign-off below: accept the LGPL builds for the private phase, or task a removal.

## 6. Smoke script: secret handling

Verdict: pass.

- The gate cookie enters only through the environment variable `HEBBEL_SMOKE_COOKIE` (`app/tools/ops/src/smoke.ts:75-76`); it is never an argument, so it never lands in shell history or a process list. P2-19 renamed the cookie from Cloudflare Access's `CF_Authorization` to the Worker's own `hebbel_gate` cookie; the handling rules are unchanged.
- It is never printed: output lines are fixed strings, response bodies are never quoted, and every line passes a redaction that replaces the cookie value with `[redacted]` (`smoke.ts:479-484`); the redaction only arms for realistic cookie lengths so a short test value cannot mangle words.
- Unexpected errors become "the check threw an error (details suppressed)" (`smoke.ts:224-233`), because error text can carry a body or a cookie. A failing check names the check, never the cookie or a response body.
- The cookie is sent only in private mode and only from the environment (`smoke.ts:509-512`); the gated mode deliberately sends nothing. The session id used by `--play` is a throwaway UUID created in the script (`smoke.ts:417`).
- Residual, accepted: `--play` writes one answer row and one timeout row with the nonsense answer `zzqx smoke` (`smoke.ts:175`); the runbook says to use it once, and the 30-day retention clears the rows.

## 7. Access and deploy hygiene: checklist for the owner

The owner confirms each line at sign-off. None of these can be checked from inside the repository.

- [ ] Login done with the personal account only; `npx wrangler whoami` shows the personal email and the expected account; logged out after the session (`npx wrangler logout`).
- [ ] The wrangler login token lives in the home folder, not the repository: the XDG redirects exist only on the local `dev` and `db:migrate` scripts (`app/api/package.json:12,16`); `deploy`, `deploy:dry` and every `npx wrangler` cloud step run without them, so the token goes to wrangler's default folder in the home directory. Confirm with `find app -name "*.toml" -path "*xdg*"` (expect: nothing) and a names-only look at `app/api/.cache/` (expect: state, logs and tmp folders, no token file). This session found no `.cache` folder in the task worktree; the check belongs in the owner's checkout.
- [ ] Preview URLs off: the passphrase gate covers the one workers.dev hostname and the settings page lists no preview URL (`preview_urls = false`, `wrangler.toml:50`).
- [ ] The passphrase gate is on and whole-origin: with no cookies (a private browser tab) every path — `/`, the assets and `/api/v1/health` — answers with the gate page (403), never the game or an API body (`GATE_ENABLED = "1"`, `wrangler.toml`).
- [ ] Exactly three secrets exist: `npx wrangler secret list --env production` shows only `GROQ_API_KEY`, `SESSION_SALT_SEED` and `ACCESS_PASSPHRASE`.
- [ ] `npm run predeploy:check` passes on the deploy commit (real database id, fresh bundle, future days, no dev flag, the gate switch present).

## 8. Findings

| # | Severity | Finding | Location | Fix | Status |
|---|---|---|---|---|---|
| F-A | medium | The live header set has no Strict-Transport-Security, which `audit:headers` flags on every https check | `app/web/src/build/headers.ts:113-126` | Task P2-13 (in flight): add `Strict-Transport-Security: max-age=31536000`, no `includeSubDomains`, no `preload` | fix in flight (P2-12 and P2-13 land before the first deploy) |
| F-B | medium | LGPL-3.0-or-later `sharp-libvips` builds in the web dependency chain through astro's optional `sharp`; shipping them is an unsettled owner decision | `app/package.json` (astro chain) | Owner decision at sign-off: accept for the private phase, or task a removal | accepted for the private phase by the owner (2026-12-01, D-108); must be revisited at the pre-launch audit before the public switch |
| F-C | low | The D-029 overrides may be removable if a stable miniflare or wrangler now carries the fixes | `app/package.json:49-54` | Run the two `npm view dist-tags` checks; if a stable release has the fixes, ask the planner for a small follow-up task (next free id P2-20) | re-accepted for the private phase, check pending |
| F-D | info | Injection resistance untested in the live Groq chain | judge chain, `app/packages/scoring/src/providers/groq.ts` | Owner runs the live eval (go-live step 2, item 8); gate before the public switch | accepted for the private phase (fixture-eval result only) |
| F-E | info | Rate limiters are per-isolate in-memory, so limits are per-instance, not global | `app/api/src/app.ts:130-139` | Known D-029 deferral (go-live appendix A): move out of memory before the public phase; the passphrase gate (P2-19) bounds abuse in the private phase | accepted |
| F-F | info | ZAP baseline not run against the local Worker-with-assets or the gated private URL | audit tooling | Hand-check list in section 2; full ZAP belongs to the pre-launch audit (ADR-015) | accepted for the private phase |

No high or critical finding is open. No new fix task file was needed: F-A is P2-13, the copy findings from P2-10 are P2-12, and the rest are owner decisions or accepted deferrals already recorded in the go-live runbook (appendix A). Id allocation checked against `tasks/todo/` and `tasks/done/`: the highest used id anywhere is P2-17, P2-18 and P2-19 are the parked tasks, and P2-12 and P2-13 are in flight, so P2-20 is the next free id if F-C needs a task.

## Checks to run before sign-off

From `app/`, in the dev container or the owner's terminal:

1. `npm run ci` — expected: passes (no code changed on this branch).
2. `npx vitest run src/prodguard.test.ts src/config.test.ts scripts/predeploy-check.test.ts` from `app/api/` — expected: all pass; quote the counts in section 1.
3. `npm run build:live -w @hebbel/web` — expected: the build, the leak check and the header writer pass; quote the `check-live-dist: ok` line in section 3.
4. `npm run audit:static`, `npm run audit:licences`, and `npm run audit:headers -- <local url>` against the built output served locally — expected: as described in section 2; write the result files under `ops/security/`.
5. `npm view miniflare dist-tags && npm view wrangler dist-tags` — expected: record whether a stable release carries the sharp and undici fixes (section 5, F-C).
6. Owner: the live eval with the key in their own shell (section 4), and the hygiene checklist in section 7.

Manual step for the owner: read this file, settle F-B, and sign off below before the first deploy.

## Pre-sign-off run results (recorded by the queue session, 2026-12-01)

1. `npm run ci` — pass, recorded for the dev head b7a2f75 (and again at the head after the P2-12 merge, f777f82); the D-105 batch review also ran it green on the reviewed head (2379 tests).
2. `npx vitest run api/src/prodguard.test.ts api/src/config.test.ts api/scripts/predeploy-check.test.ts` from `app/` — pass, 47 tests (2026-12-01).
3. `npm run build:live -w @hebbel/web` — pass: 6 pages built, `check-live-dist: ok (dist)`, `headers: wrote dist/_headers with 3 inline script hash(es) (noindex)` (2026-12-01). The planted-leak canary failure paths are covered by `check-live-dist.test.ts` in the suite (15 tests, green in CI).
4. `npm run audit:licences` — 2 findings, 0 open high or critical (the LGPL-3.0 pair, F-B); written to `ops/security/2026-12-01-licences.md`. `npm run audit:headers -- http://127.0.0.1:4399` — 0 findings, 0 open high or critical; written to `ops/security/2026-12-01-headers.md`. Served via `npx wrangler dev --env production --port 4399` from `app/api/` so the Workers `_headers` file applies (an `astro preview` first attempt showed 5 findings that were artifacts: astro preview does not read `_headers`; the Worker serves the full set — CSP with the 3 inline-script hashes, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy). HSTS itself is not checked over http, per the tool's note; the header line was verified present in the served response. `npm run audit:static` — not run: it requires semgrep, which is not installed on the Mac and installing tools there is out of scope; run it in the dev container or the owner's terminal. `npm run audit:dast` (ZAP) — not run: ZAP is not installed and the live URL sits behind the Access gate; deferred to the pre-launch audit per ADR-015, with the hand-check list in section 2.
5. Dist-tag re-check (D-033) — done by the owner (2026-12-01): miniflare latest 4.20260730.0 is in use, so the override question stands for wrangler only (latest 4.169.1 vs 4.169.0 here); recorded as F-C, low.
6. `npm audit --omit=dev` — found 0 vulnerabilities (2026-12-01; one transient registry error on the first attempt, clean on retry).

## Owner sign-off

owner sign-off:
