---
id: P2-03
title: Response headers, content security policy and the one switch to public
phase: 2
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-02]
turn_budget: 45
---

## Goal

The built site ships a `_headers` file generated at build time: a content security policy for one origin, standard hardening headers, and `X-Robots-Tag: noindex` while the site is private. One environment variable, `PUBLIC_SITE_INDEXABLE=true`, flips the meta robots tag, `robots.txt`, the sitemap behaviour and the header together, and refuses to flip with a placeholder site URL. Builder: the ui builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 5, 6 and 14)
- `app/web/src/layouts/site.ts` and `site.test.ts` (`isIndexable`, `siteUrl`, placeholder handling), `app/web/src/pages/robots.txt.ts`, `app/web/src/pages/sitemap.xml.ts`, `app/web/src/layouts/demo.ts` (`assertDemoGuard`)
- `app/web/package.json` (`build:live` from P2-02), `app/web/astro.config.mjs`
- `app/tools/security/src/headers.ts` (what the existing headers audit expects)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (no third-party scripts), `docs/architecture/adr/014-seo.md`

## Allowed files

- `app/web/src/build/headers.ts` (new), `app/web/src/build/headers.test.ts` (new)
- `app/web/src/layouts/site.ts`, `app/web/src/layouts/site.test.ts`
- `app/web/package.json`
- `app/web/src/build/check-live-dist.ts` and `app/web/src/build/check-live-dist.test.ts` (allowlist entries only, granted by the queue session under the D-063/D-066 standing permission: P1-86's sample run ships the brief's seven public example prompts in the normal client bundle, and the P2-02 leak check lists one of them ("Name a programming language.") as a fixture-day demo marker, so build:live fails on the merged dev head — strip the D-067 sample-run prompts from the .js bundle scan exactly as seo-build.test.ts already does, with the D-067 reason and a failure-path test; the HTML scan keeps the full guard)

If another file is needed, stop and say so.

## Acceptance criteria

1. `headers.ts` exports a pure `buildHeadersFile({ indexable, inlineScriptHashes })` and a runner (under `node --no-warnings --experimental-strip-types`, no new packages) that scans `dist/**/*.html`, computes the SHA-256 of every inline `<script>` body with `node:crypto`, and writes `dist/_headers`. `build:live` runs it after the build and after the leak check.
2. For all paths the file sets: `Content-Security-Policy` with `default-src 'self'`, `script-src 'self'` plus one `'sha256-...'` per inline script found, `style-src 'self' 'unsafe-inline'` (with a code comment naming the reason, for example React inline styles), `img-src 'self' data: blob:`, `connect-src 'self'`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'`, `object-src 'none'`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; `X-Frame-Options: DENY`; `Permissions-Policy` denying camera, microphone, geolocation and payment. No third-party origin appears anywhere.
3. Whether Cloudflare static assets honour `_headers` is to be verified on the provider's page and in `npx wrangler --help` or the docs; state the finding in the pull request. If it does not, stop and report before inventing another way.
4. While not indexable, the file also sets `X-Robots-Tag: noindex, nofollow, noarchive`. When indexable, it does not.
5. The switch: `PUBLIC_SITE_INDEXABLE=true` is the only input. A test shows it changes all four things together: the meta robots tag (existing behaviour), `robots.txt` (`Allow: /` versus `Disallow: /`), the `_headers` robots header, and the sitemap output. The default build (variable unset) stays private.
6. `build:live` fails with a clear message (no stack trace) when `PUBLIC_SITE_INDEXABLE=true` and `PUBLIC_SITE_URL` is missing, the placeholder, `http://` or a localhost address.
7. A test builds the headers file from a fixture dist containing one inline script and one without, and checks that the CSP lists exactly one hash, that every inline script hash appears in the CSP, and that a script added after hashing is not allowed by the CSP (the test recomputes hashes from the fixture and compares).
8. If the existing headers audit (`npm run audit:headers`) conflicts with the new CSP, report the conflict instead of editing the audit tool.

## Checks

- `cd app && npm run ci`
- `cd app && npm run build:live -w @hebbel/web && test -f web/dist/_headers`
- `cd app && PUBLIC_SITE_INDEXABLE=true npm run build:live -w @hebbel/web` exits non-zero (placeholder site URL).
- Manual step for the owner (not an agent): load the live build in a phone-sized browser with the console open and confirm there are no CSP violations. This is item 2 of the phone check in the runbook.

## Out of scope

- CORS and cross-origin CSP (parked P2-12).
- Cloudflare Access.
- The privacy page text, the share-image route and Lighthouse (before public).
