---
id: P2-11
title: Pre-live security audit of the full stack
phase: 2
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P2-02, P2-03, P2-06, P2-07, P2-08, P2-09, P2-10]
turn_budget: 60
---

## Goal

A short audit of what will actually be deployed: the production Worker config, the live web build and the content bundle. It replaces the parts of P1-20 and P1-18 that gate a private URL (P1-20 itself waits on tasks that do not matter for go-live) and records a fix-or-accept decision for each finding. No high finding stays open. Builder: the security reviewer (Opus), propose only.

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (all, especially Appendix A)
- `docs/architecture/adr/015-isolation-and-security-audit.md`, `docs/architecture/04-threat-model.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md`
- `tasks/todo/P1-18-phase-1-exit.md` (D-029, D-033, D-048, D-071 bullets), `tasks/todo/P1-20-prototype-security-audit.md`
- `ops/security/2026-11-29-api-dev-dependency-acceptance.md`, `ops/security/go-live-privacy-check.md` (from P2-10)
- `app/api/wrangler.toml`, `app/api/src/prodguard.ts`, `app/web/src/build/check-live-dist.ts`, `app/web/src/build/headers.ts`, `app/tools/ops/src/smoke.ts`

## Allowed files

- `ops/security/go-live-audit.md` (new)
- new task files in `tasks/todo/` for fixes

## Acceptance criteria

1. Config: for the production environment show, with the file and line, that no dev flag, fixture chain, dev seed or key is present, that `preview_urls` is off, that the only secrets the code reads are `GROQ_API_KEY` and `SESSION_SALT_SEED`, and that `workers_dev` is off at the top level. Run the P2-01 file tests and the production guard tests and quote their result.
2. Build: run `npm run build:live -w @hebbel/web`, then the dist check, then `npm run audit:static`, `npm run audit:licences` and `npm run audit:headers` against the built output served locally. Report each result. If ZAP (`audit:dast`) cannot run against a Worker with assets locally, say so and list what was checked by hand instead.
3. Content leak: show that the dist check decodes `bundled.generated.ts` and finds nothing of it in the dist, with a planted canary case.
4. Judge: run the golden attack cases against the live Groq chain only if the owner supplies the key in their own shell, and record the injection result (the owner runs the command; the auditor reads the report). If no live report exists, mark injection resistance as untested in the live chain and say the private phase proceeds on the fixture-eval result only.
5. Dependencies: re-check `npm view miniflare dist-tags` and `npm view wrangler dist-tags` and whether the D-029 overrides can go (D-033); settle the LGPL `sharp-libvips` question for the web build; re-accept or fix each item in `ops/security/2026-11-29-api-dev-dependency-acceptance.md`, in writing.
6. Smoke script: review `smoke.ts` for secret handling (the cookie value never printed or stored).
7. Access and deploy hygiene as a checklist the owner confirms: login done with the personal account; wrangler config lives in the home folder and not in the repository (`find app -name "*.toml" -path "*xdg*"` and a look at `app/api/.cache/` for any token file, names only, never contents); preview URLs off; Access policy lists only the owner's email.
8. Every finding has a severity and either a fix task or an owner-approved acceptance. The file ends with `owner sign-off:` left empty.

## Checks

- `cd app && npm run ci`

(Amendment note by the queue session: the original line carried trailing prose, which the finish script's parser rejects; the check itself is unchanged — no code changed, only markdown.)
- Manual step for the owner: read the file and sign it off before the first deploy.

## Out of scope

- The full pre-launch audit for going public (ADR-015, later).
- Any cloud call, login or deploy.
