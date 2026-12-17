---
id: P2-57
title: Auth endpoints for option C: Google and GitHub sign-in in the Worker, the account cookie, me and sign-out
phase: 2
workstream: api
model: opus
risk: high
autonomy: L1
depends_on: [P2-54, P2-56, P2-55]
turn_budget: 60
---

From `ops/phase-4-plan.md`, item 5. The owner chose ADR-016 option C on 2026-12-17: social sign-in implemented in the Worker (Google or GitHub OAuth, authorization code flow), the email link later. This task builds that sign-in against the frozen P2-54 contracts and the P2-56 storage. It is high risk: a session never merges it, the owner does, after a reviewer and a security part file (`playbook/review-flow.md`). The planner decided two things here so the builder does not guess: no ID token is read (see "The ID-token decision" below), and the start, callback and sign-out paths live in the API module, with a proposal to add them to the contract written as `ops/reviews/contract-change-8.md` (the contract itself is not edited). The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

## Goal

With `ACCOUNTS_ENABLED` set to `"1"` in tests, a browser can start sign-in with Google or GitHub, come back through the callback with PKCE and a browser-bound `state`, end up with a fresh signed account cookie and a `users`/`identities` row holding only an opaque subject, read `me`, and sign out. With the switch off (the default), every new route is 404. All of it is tested against a fake provider through an injected `fetch`, never a real one.

## Read first

- `docs/architecture/adr/016-sign-in-provider.md` (the whole ADR, and closely: Decision, "The gate and the callback", "Other points", the flow checklist, Consequences, Verify). The email-link token rules in the checklist do not apply: option C defers the email link.
- `docs/architecture/adr/013-accounts-friends-community.md`, `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (no stored IPs, hashed ids, 2 KB bodies)
- `ops/phase-4-plan.md` (item 5) and `ops/reviews/contract-change-7.md` (routes and builder-settled details)
- `app/packages/contracts/src/account.ts` (`MeResponseSchema`, `SignInMethodSchema`, `AccountErrorCodeSchema`, `AccountErrorResponseSchema`, `AUTH_ME_PATH`), `app/packages/contracts/src/config.ts` (`ACCOUNTS_ENABLED`)
- `app/api/src/storage/accounts.ts` (`createUserWithIdentity`, `findUserByIdentity`, `getUser`, `listMethods`)
- `app/api/src/gate.ts` (the cookie shape to copy: expiry plus HMAC-SHA256, a key derived from `SESSION_SALT_SEED` through a purpose string, `timingSafeEqual`, secrets read from the raw env), `app/api/src/session.ts`, `app/api/src/ratelimit.ts`, `app/api/src/obs.ts`, `app/api/src/http.ts`
- `app/api/src/app.ts` (`createApp`, `AppOptions`, `runtimeFor`, the gate middleware order, the request log, the ASSETS pass-through for `/api/v1` paths) and `app/api/src/og/handler.ts` (a route module mounted by `createApp`)
- `app/api/src/testkit.ts` and `app/api/src/storage/accounts.test.ts` (how tests open D1 and load `0002`)

## The ID-token decision

The callback exchanges the code at the provider's token endpoint (a back-channel call authenticated with the client secret and the PKCE verifier), then reads the user id from the provider's user endpoint with the access token: Google's OpenID userinfo `sub`, GitHub's `GET /user` `id`. No ID token is parsed, trusted or stored, even when Google's token response carries one. So the ADR rule "verify `iss`, `aud`, `exp` and `nonce`, not the signature alone" has nothing to apply to, and no nonce is sent. A code comment says this and cites ADR-016. If the builder finds the minimal scope cannot return a stable id from the user endpoint, or that a provider requires the ID token, stop and say so: that reopens the decision, it is not the builder's to make.

## Allowed files

- `app/api/src/auth/cookie.ts`, `app/api/src/auth/cookie.test.ts` (new: the account cookie)
- `app/api/src/auth/state.ts`, `app/api/src/auth/state.test.ts` (new: the signed `state` cookie and PKCE)
- `app/api/src/auth/providers.ts`, `app/api/src/auth/providers.test.ts` (new: Google and GitHub endpoints, the code exchange, the user id fetch)
- `app/api/src/auth/guard.ts`, `app/api/src/auth/guard.test.ts` (new: `accountsEnabled`, `requireAccount`, `accountFail`, the hashed limiter key; P2-58 to P2-60 import these)
- `app/api/src/auth/handler.ts`, `app/api/src/auth/handler.test.ts` (new: start, callback, me, sign-out routes)
- `app/api/src/app.ts` (the mount line, the auth limiters and an injectable `fetch` in `AppOptions` only), `app/api/src/app.test.ts` (additions only)
- `app/api/src/obs.ts`, `app/api/src/obs.test.ts` (the `auth` event, its closed reasons, the route patterns)
- `ops/reviews/contract-change-8.md` (new: the proposal to add the start, callback and sign-out path constants to `account.ts`; do not edit the contract)

If the work needs `app/api/src/gate.ts`, `app/api/src/http.ts`, `app/api/src/env.ts`, `app/api/src/testkit.ts`, `app/api/wrangler.toml`, the contracts package or a migration, stop and say so.

## Acceptance criteria

- **The switch.** Every route this task adds answers 404 `not_found` unless the parsed config has `ACCOUNTS_ENABLED === "1"`. A test proves it for each route with the default env.
- **Routes**, under `API_BASE_PATH + "/auth"`, path constants exported from `handler.ts`:
  - `GET .../signin/:provider` (`google` or `github`; anything else 404) starts the flow: a random `state` (at least 128 bits), a PKCE `code_verifier` (43 to 128 characters) and its S256 `code_challenge`, the provider's authorize URL with the minimal scope (Google `openid`, GitHub no scope; both marked "verify on the provider's page" in a comment), `redirect_uri` built from the request origin plus the fixed callback path, and a 303 to it with the `state` cookie set.
  - `GET .../callback/:provider` finishes it (below).
  - `GET AUTH_ME_PATH` returns `MeResponseSchema`: signed out is `{ "signedIn": false }`; signed in carries `userId`, `methods` (from `listMethods`) and `createdAt`. A valid cookie for a user that no longer exists answers signed out and clears the cookie.
  - `POST .../signout` clears the account cookie (`Max-Age=0`) and answers 200 with no body fields beyond `{ "signedOut": true }`. A GET is 404.
- **The `state` cookie** (`hebbel_oauth`): provider, `state`, `code_verifier` and an expiry, signed with HMAC-SHA256 through the purpose string `oauth-state:v1` from `SESSION_SALT_SEED` (the `gate.ts` derivation, a different purpose). `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth/callback`, lifetime 10 minutes (an estimate). Lax, not Strict, because the callback is a cross-site navigation (ADR-016). It is cleared on every callback response, success or failure.
- **The callback, in order.** Rate limit; known provider; `state` cookie present, signature valid (constant-time compare), not expired, provider matches the path; the `state` query value equals the cookie's `state` (constant-time compare), which binds the flow to the browser that started it; a provider `error` parameter (the player said no) is a calm failure, not a 500. Then the code exchange (client id, client secret, code, `redirect_uri`, `code_verifier`; GitHub with `Accept: application/json`), then the user id fetch (GitHub with a `User-Agent`), each with a timeout (5 seconds, an estimate) and each response validated with a local zod schema that keeps only the id. Then `findUserByIdentity`, else `createUserWithIdentity`; a `duplicate_identity` race reads the winner and signs into it.
- **A fixed post-login path.** Success is a 303 to `/`. Every failure is a 303 to `/?signin=failed`. No request parameter, header or cookie chooses the destination, and a test sends a `redirect`, `next` and `returnTo` parameter and proves they are ignored.
- **Never store an email address.** Only the subject (`sub`, or GitHub's numeric `id` as a string) is written. GitHub's `/user` can return `email`, `name` and `login`, and Google may add fields: a test feeds a fake response full of them and proves no table row, cookie, response body or log line contains any of those values. Access tokens and any `id_token` are dropped after use: never logged, stored or put in a cookie.
- **The account cookie** (`hebbel_account`): `<userId>.<expiry ms>.<hmac>` with the HMAC over `<userId>.<expiry>`, keyed through the purpose string `account-cookie:v1` from `SESSION_SALT_SEED`, verified with `timingSafeEqual`, format-checked before any crypto. `HttpOnly; Secure; SameSite=Lax; Path=/`, lifetime 30 days (an estimate). It is freshly issued at every sign-in and never derived from, or equal to, the anonymous session id or any cookie the request carried (a test proves an incoming account cookie for user A is replaced, not reused, when the callback signs in user B). Tampered, expired, malformed and wrong-purpose values (a gate cookie value, a state cookie value) all read as signed out.
- **Fail closed on missing secrets.** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are read from the raw env (the config schema strips unknown keys, as `gate.ts` reads `ACCESS_PASSPHRASE`). With accounts on and a provider's pair missing or empty, start and callback for that provider answer 500 `internal` with "Sign-in is not configured.", log one `auth` event with reason `not_configured` and the provider, and make no outbound call. The other provider keeps working. No secret value ever reaches a log, a response or a test snapshot. Tests use obvious fake values set in the test env.
- **Rate limits** follow `ratelimit.ts`: one `FixedWindowLimiter` per route (start, callback, me, sign-out), keyed by an HMAC of the client IP through the purpose string `auth-limit:v1`, so the in-memory map never holds a raw IP. Working values, all estimates: start and callback 10 a minute, me 60 a minute, sign-out 10 a minute. Over the limit is 429 `rate_limited` with `Retry-After`. These limiters are separate from the answer limiters.
- **Errors** on JSON routes use `AccountErrorResponseSchema` through `accountFail` in `guard.ts` (401 `unauthorized`, 403 `forbidden`, 409 `conflict` plus the existing statuses), with `cache-control: no-store`. `requireAccount` returns the verified user id or a 401, for P2-58 to P2-60.
- **Observability.** A closed `auth` event with `route`, `status`, `ms`, `provider` and a `reason` from a closed set (for example `signed_in`, `signed_out`, `denied`, `state_invalid`, `exchange_failed`, `userinfo_failed`, `not_configured`, `rate_limited`). `routePattern` maps every new path to its pattern (`:provider` included), never the raw URL. No user id, subject, code, token, state or IP in any line; the obs tests prove an extra field is dropped.
- **The gate.** This task does not change the gate. Tests run with the gate inactive (the default outside production). One test documents today's behaviour: with the gate active and no gate cookie, the callback answers the gate's 403 page. Making the callback pass the gate is a separate task (ADR-016, owner step 7).
- **Failure paths**, each with a test: unknown provider, missing `state` cookie, tampered `state` cookie, expired `state` cookie, `state` mismatch, provider mismatch, provider `error` parameter, token endpoint 4xx, token endpoint timeout, user endpoint 5xx, a user response without an id, a missing secret pair, a rate-limited call, a tampered account cookie on `me`, a deleted user on `me`, and a GET to sign-out.
- **The fake provider.** All provider calls go through a `fetch` passed in via `AppOptions` (default the global `fetch`). Tests assert the exact token request: the verifier is sent, the secret is sent only to the token endpoint, and the `redirect_uri` matches the one used at start.
- **Contract change 8.** `ops/reviews/contract-change-8.md` proposes adding the three path constants and a `SignOutResponseSchema` (`{ signedOut: true }`, strict) to `account.ts`, in the format of `contract-change-7.md`, for the planner to approve. Until then the UI imports nothing from this module.
- No new dependency (ADR-016 estimates none). If the builder finds one is truly needed, stop and say so: installs are the owner's call. No existing route, test or the request log changes behaviour.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- api`
- `cd app && npm run ci`

## Out of scope

- The gate change for the callback (a callback exemption or the two-step page): its own task, owner-approved. Stop if this task cannot be tested without it.
- Linking anonymous history (P2-58), sync (P2-59), leagues (P2-60), export and deletion routes and the privacy and consent work (P2-64), the security review (P2-65), and any UI (P2-62).
- Linking a second method to an existing account (ADR-016 "Linking methods"): a sign-in simply resolves to whichever account owns that identity.
- The email link and anything about email senders: deferred by option C.
- Registering OAuth apps, setting `GOOGLE_*`/`GITHUB_*` secrets, `.dev.vars`, deploys, the production migration, turning `ACCOUNTS_ENABLED` on, and any package install. All owner steps.
- Verifying provider numbers and scopes on their pages (ADR-016 Verify, by 2027-01-15): the owner's. The code marks each provider URL and scope "verify on the provider's page".
