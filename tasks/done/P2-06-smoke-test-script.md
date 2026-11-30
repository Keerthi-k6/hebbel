---
id: P2-06
title: Smoke test script for the deployed URL
phase: 2
workstream: phase-0
model: sonnet
risk: low
autonomy: L2
depends_on: [P2-03, P2-05]
turn_budget: 40
---

## Goal

A script the owner runs from their terminal against the deployed private URL. It checks the gate, the stub-off conditions, the day, the headers and, only on request, one real answer. It uses only Node's built-in `fetch`, prints pass or fail per check, and never prints a cookie, a session id or a response body. Builder: the ops builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 6, 8, 9 and 13)
- `app/tools/ops/src/cli.ts`, `app/tools/ops/src/lib.ts`, `app/tools/ops/src/ops.test.ts` (how commands and tests are laid out), `app/package.json` (the `task:start` script shape)
- `app/packages/contracts/src/api.ts` (`GetDayResponseSchema`, `HealthResponseSchema`, `AnswerResponseSchema`, `TimeoutResponseSchema`, `SESSION_HEADER`)
- `app/api/src/devstub.ts` (`DEV_STUB_NOTE`), `app/web/src/pages/robots.txt.ts`

## Allowed files

- `app/tools/ops/src/smoke.ts` (new), `app/tools/ops/src/smoke.test.ts` (new)
- `app/tools/ops/src/cli.ts`
- `app/package.json` (one script line)

If another file is needed, stop and say so. No new packages.

## Acceptance criteria

1. `npm run smoke -- --url <https-origin> [--expect-private | --expect-public | --expect-gated] [--play]` from `app/`. The root script is `node --no-warnings --experimental-strip-types tools/ops/src/cli.ts smoke`. The URL must be `https://`; `http://localhost` and `127.0.0.1` are accepted only with `--allow-local`. Exit code 0 only if every check passes.
2. The Access cookie comes only from the environment variable `HEBBEL_SMOKE_COOKIE` (the value of the `CF_Authorization` cookie), sent as a `Cookie` header. It is never accepted as an argument, never printed, never included in an error message, and the tests assert that a canary cookie value does not appear in any captured output, including failure output.
3. `--expect-gated` (no cookie sent): `GET /`, `GET /api/v1/health` and `GET /api/v1/day/today`, each with `redirect: "manual"`, must be a redirect to a host ending `cloudflareaccess.com`, or 401 or 403, and none may return a JSON game body.
4. `--expect-private` (the default, cookie required, the run fails with a clear message if it is unset): all of these must hold.
   - `GET /api/v1/health` returns 200, validates with `HealthResponseSchema`, `ok` is true, `contentVersion` is not `none`, the judge list includes `groq` and does not include `fixture`.
   - `GET /api/v1/day/today` validates with `GetDayResponseSchema`, `dayId` equals today's UTC date, has seven prompts, and no key anywhere in the body named `answers`, `accepted`, `aliases`, `tier` or `sources`.
   - `GET /` returns 200 HTML with a `content-security-policy` header whose `connect-src` is `'self'`, an `x-robots-tag` header containing `noindex`, and an `x-content-type-options: nosniff` header.
   - `GET /robots.txt` contains `Disallow: /`.
   - `GET /api/v1/day/today` has no `access-control-allow-origin` header.
   - The raw bodies of the home page and of `/api/v1/health` do not contain `Dev stub`, `Fixture explanation` or `dev-stub`.
5. `--expect-public` flips only the robots checks: `x-robots-tag` must not contain `noindex`, and `robots.txt` must contain `Allow: /`. It needs no cookie and sends none.
6. `--play`: with a fresh random session id (UUID), `POST /api/v1/answer` for prompt 1 with the answer `zzqx smoke` and `POST /api/v1/timeout` for prompt 2, both validated with the contract response schemas; the answer must not return a `scored` result at tier `frontier`, `fine`, `emergent`, `baseline` or `slop` (a nonsense string is `no_signal` or `hall`), and the response must not contain the dev stub note. The script warns before it sends that this spends one judge call and writes test rows.
7. The output is one line per check: `pass <name>` or `FAIL <name>: <reason>`, with reasons that never quote a response body or a header value other than the host of a redirect. A summary line gives the count.
8. Tests use an injected `fetch` (no network): a good private run passes; each check has a failing case (fixture judge listed, a day with an `answers` key, a wrong day date, missing CSP, missing noindex, a 200 where gated was expected, a missing cookie variable); the canary cookie never appears in output.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- tools/ops`

(Amendment note by the queue session: the original line `npm run test -- app/tools/ops` matches no test files because vitest filters are root-relative from app/; the builder ran the working equivalent green and full CI green.)
- `cd app && npm run smoke -- --url http://localhost:1 --allow-local` fails with a clear connection message and exit code 1 (no stack trace).

## Out of scope

- Running it against any real URL (owner step).
- Checking preview URLs (a manual dashboard check in the runbook).
- Load testing.
