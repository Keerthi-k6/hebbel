# ADR-016: Sign-in provider

Status: accepted on 17 December 2026. Draft written by task P2-55, reviewed and merged by the owner; the Decision section records option C. The provider numbers are not yet verified: the verify-by date below stands.

How to read this draft: it is written from the repository alone. No provider page was opened. Every statement about a provider's limits, prices, terms or behaviour is marked "verify on the provider's page" and carries a verify-by date. Every number that does not come from a repo doc is an estimate. The default verify-by date is 15 January 2027 (an estimate: a few weeks before P2-57 would start; the owner can move it).

## Context

ADR-013 (accepted 28 November 2026) says sign-in is passwordless only (Google, GitHub or an email link), the provider is chosen in its own phase by cost (free at launch scale) and privacy, and the options to compare are OAuth implemented in the Worker, or a hosted auth service with a free tier. Its Verify line asks for the free-tier limits and terms of the chosen option before the phase starts. This ADR lays the options side by side so the owner can choose and check the numbers.

What the repo already fixes, and any option must respect:

- The sign-in methods are `google`, `github` and `email` (`app/packages/contracts/src/account.ts`, `SignInMethodSchema`).
- The account surface carries no email address, provider display name or token. The browser learns only the opaque user id, the linked methods and the creation time (`MeResponseSchema`).
- `identities` holds a provider name plus an opaque subject, and no tokens (`ops/phase-4-plan.md`, item 3). Standings show a league nickname only.
- The service stores a hashed session id, never IP addresses, and rejects bodies over 2 KB (ADR-012). The privacy pages say "no accounts" today, and an email address changes that (`ops/security/go-live-privacy-check.md`, S1).
- The API is a Cloudflare Worker on a private `workers.dev` origin, with a passphrase gate in front of every request, static assets and `/api/v1` alike (`app/api/wrangler.toml`, `app/api/src/gate.ts`). The production Worker name is `play`.
- The gate cookie is an expiry plus an HMAC-SHA256 signature, keyed through a purpose string derived from `SESSION_SALT_SEED`, compared in constant time (`gate.ts`). The account cookie is planned to copy that shape with its own purpose string.
- The Workers free plan has request and CPU limits (ADR-004, Verify line). They bear on how much work a sign-in callback may do. Verify on the provider's page, by 2027-01-15.

## Options

### A. In the Worker

The Worker talks to the identity providers itself, using `fetch` and Web Crypto.

- **A1. Social sign-in.** OAuth (authorization code flow) with Google, GitHub or both. The Worker builds the sign-in redirect, keeps a short-lived signed `state` value, handles the callback, exchanges the code for the provider's user id, writes an `identities` row and sets the account cookie. Ask for the smallest scope that returns a stable user id, so the Worker never stores an email address — GitHub's user endpoint can return one in the response (verify on the provider's page which scope that is for each provider, by 2027-01-15; never persist what arrives).
- **A2. Email link, added to A1.** The Worker creates a single-use, short-lived token, stores only its hash in D1, and sends the link through a third-party email sender. A Worker cannot send email on its own. Variants for the sender, named by category:
  - a transactional email service with a free tier, called over HTTPS with an API key kept as a secret;
  - the hosting platform's own email-sending feature, if it can send to arbitrary addresses (verify on the provider's page whether it can, and on what plan, by 2027-01-15).
- The smallest version of A is A1 alone, described as C below.

### B. A hosted auth service with a free tier

A third-party service runs sign-in. The Worker redirects to it (or embeds its flow), receives a signed result, checks it and sets the account cookie.

- **B1. A hosted auth product that comes with a backend platform.** Category only.
- **B2. A dedicated auth-as-a-service vendor with a free tier.** Category only.

For either, "a free tier up to N monthly active users" is an estimate: N could be in the low thousands to tens of thousands (an estimate, not a fact; verify on the provider's pricing page by 2027-01-15). Email links and social sign-in are normally both included, but the email sender may still be the vendor's shared one with its own limits (verify on the provider's page).

### C. Smallest first: social sign-in only at launch, email link later

A1 alone at launch. The email link follows only if players ask for it, and only once a sender exists. This keeps the first accounts phase free of a second third party and of any stored or hashed email address. It is a sequencing choice that sits inside A. With B it means switching the email method off at the provider.

## Comparison

Same questions for each option. "Verify" means: verify on the provider's page, by 2027-01-15.

| Question | A. In the Worker (A1, A2; C is A1 alone) | B. Hosted auth service |
|---|---|---|
| Free-tier limits and terms | A1: no auth fee. Google and GitHub OAuth sign-in is free to use for an app of this kind (verify). Runs inside the Workers free plan, so request and CPU limits apply (ADR-004). A2: the email sender's free tier is the limit, a daily or monthly send cap (an estimate; verify). | A monthly-active-user cap on the free tier, plus caps on email sends, and terms on what happens past the cap (blocked, throttled or billed). All verify. Ask whether a card is needed to sign up. |
| Where user data lives, who processes it | Our D1 database only: `users`, `identities` (provider plus opaque subject). Google or GitHub process the sign-in itself, as they do for any app. A2: the email sender sees every address we mail, and so does its log. | The vendor's database holds its own user records, probably including the email address (verify), plus ours in D1. Two stores to keep in step, and the vendor is a processor the privacy page must name. Region of storage: verify. |
| Email-link sending | A2 needs a third-party sender: a domain we control, sender verification (SPF and DKIM records, verify what the sender requires), and an API key as a Worker secret. A Worker has no outbound mail of its own. A free `workers.dev` host has no mail domain, so a domain is likely needed (an estimate; verify). | Usually included, sent by the vendor's shared sender on the free tier, often with a limit and a branded look (verify). A custom sender domain may need a paid plan (verify). So the third party exists either way; here it is bundled. |
| Secrets required (names only) | A1: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ACCOUNT_COOKIE_KEY` or a purpose string derived from `SESSION_SALT_SEED` (no new secret). A2 adds `EMAIL_SENDER_API_KEY` and the email-subject HMAC key `EMAIL_SUBJECT_KEY` (from the security review; a keyed hash is still pseudonymous data, see "Other points"). Proposed names; the owner sets each with `wrangler secret put`, never in a file. | A server-side key or client secret for the vendor (for example `AUTH_PROVIDER_SECRET`), plus any webhook signing secret (`AUTH_WEBHOOK_SECRET`), plus the social providers' client ids and secrets if the vendor asks for our own OAuth apps. Proposed names. |
| Packages needed | None, as an estimate: `fetch` and Web Crypto cover the code exchange, state signing and cookie signing. An ID token, wherever it is checked, must have `iss`, `aud`, `exp` and the `nonce` verified, not the signature alone (from the security review; verify each provider's exact rule on its page before P2-57). An OAuth library is optional and the owner approves any install. | Possibly the vendor's SDK, or only HTTPS calls and a signature check (verify). Any SDK is a new dependency with exact versions and an audit (CLAUDE.md), the owner approves the install. |
| Exit cost and lock-in | Low. Identities are Google or GitHub's own ids, held by us, so nothing moves. Changing to B later means mapping `identities` rows into the vendor. The opaque `identities.subject` is the provider's stable user id, so it is portable only as long as the same provider app (client id) is used (verify how Google scopes ids per app, by 2027-01-15). For `email`, the subject is ours to define (see the question below). | Medium to high. Users and sessions sit in the vendor's database. Leaving means an export from the vendor (verify one exists, in what format, and whether password hashes matter, which they do not here) and re-linking each user. Our `identities.subject` would hold the vendor's user id, which ties `identities` to that vendor until we migrate it. |
| Fit with the signed-cookie pattern | Direct. The account cookie copies `gate.ts`: expiry plus HMAC, a purpose string such as `account-cookie:v1`, constant-time compare, `HttpOnly; Secure`. We also need a short-lived signed `state` cookie for the OAuth round trip. All in our code. | Workable. After the vendor's callback the Worker verifies its signed result, then sets the same account cookie, so our cookie stays the only session. Using the vendor's own session cookie instead would split the pattern and put a second cookie on the site (the privacy page says no cookies, check it). |
| Fit with the passphrase gate | The callback `GET /api/v1/auth/callback` must pass the gate. See "The gate and the callback" below. A gate exemption is a gate change and needs its own task. | Same for the callback. A vendor webhook (for example "user deleted") also has to reach the Worker past the gate, so it needs an exemption too, and a webhook is a second public entry point to sign-check. |
| Deleting a user on request | Delete our rows in one transaction. The Google or GitHub account is not ours: the player can revoke the app in their own account settings. A2: the sender's log may keep the address for a while (verify its retention). | The vendor must support deleting a user (verify an API call exists). Delete at the vendor first, then in D1, and handle a half-done failure. The vendor's backups and logs may keep data for a while (verify). |
| Export | Our own rows, as the contract's `ExportResponse` already defines. | Same, plus whatever the vendor holds, which the owner must be able to describe on the privacy page. |

### The gate and the callback

Both options share a problem that sits in the repo today. The gate cookie is set with `SameSite=Strict` (`app/api/src/gate.ts`, `redirectResponse`). A browser does not send a Strict cookie when the request is a top-level navigation that started on another site. The OAuth callback is exactly that, because Google, GitHub or the hosted vendor redirects the browser back to us. The same holds for an email link opened from a mail app. In a browser, the gate cookie would likely not arrive with the callback, and the gate would answer 403 with the passphrase page. This is an expected behaviour to confirm in a browser test, not a fact checked here (verify, owner or P2-57 tester).

Ways to handle it, each a gate change and so its own task (not part of P2-57):

1. Exempt the callback path from the gate, and make the callback harmless on its own: it only works with a valid signed `state` cookie and a code the provider issued. While the site is private, the callback then exposes one public route (rate-limited, no data returned).
2. Make the callback a two-step: the provider redirects to a tiny gate-exempt page that immediately navigates to the real handler, so the second request is same-site and carries the Strict cookie. More moving parts.
3. Wait: sign-in is only needed in the public phase, when `GATE_ENABLED` is `"0"`. Then no gate change is needed, but sign-in cannot be tested end to end on the private origin.

The `state` cookie and the account cookie have the same problem in the other direction: set the account cookie as `SameSite=Lax` if it must survive a cross-site return, and keep `Strict` for anything that does not. The `state` cookie itself must be `Lax`, since it is read on the cross-site callback (from the security review). That choice is for the security review (P2-65).

### Other points the owner may care about

- **Redirect addresses.** OAuth apps register exact redirect URIs. The private origin is `https://play.hebbel.workers.dev` (comment in `app/api/wrangler.toml`). Moving to a custom domain later means registering new URIs (A) or updating the vendor (B). Whether Google or GitHub accept a `workers.dev` redirect, and whether Google's consent screen can be published without a verified domain, are open (verify on the provider's page, by 2027-01-15). A "testing" mode limited to named test users may be enough for the private phase (an estimate; verify).
- **Local development.** A real round trip needs a registered app with a localhost redirect (A) or a vendor project (B). Agents test with a fake provider only. The dev container firewall allows npm, GitHub, Groq, Cloudflare and docs sites (`CLAUDE.md`), so a GitHub round trip from a session is possible in principle; Google and any other provider's pages would be refused.
- **The email subject.** For `google` and `github`, the subject is the provider's id and no address is stored. For `email` there is no provider id. Proposed: store a keyed hash of the normalised address (HMAC with a secret, so the table does not hold the address), and keep the address only in memory long enough to send the link. Then a player must type the address on each sign-in, which is fine for a link flow. A plain address in D1 would make the export and the privacy page heavier. Under B the vendor holds the address regardless. From the security review: the keyed hash is still pseudonymous personal data. A leaked HMAC key lets anyone test addresses against it offline, rotating the key remaps every email identity (breaking the `UNIQUE(provider, subject)` link to past rows), and the key is itself a Worker secret (`EMAIL_SUBJECT_KEY`, name proposed) that the owner sets. If that is too much for launch, option C (social only) avoids the hash entirely. This is an owner question.
- **Linking methods.** `methods` can list several. One person using Google today and GitHub tomorrow becomes two accounts unless linking is built. Proposed: no automatic merge on a matching email, since that is how account takeover happens. Linking is an explicit action while signed in (P2-57 or later).
- **Abuse.** Every auth route needs the in-memory rate limits (`ratelimit.ts` pattern). The email link needs a per-address and a per-IP limit, or it becomes a free spam tool. A hosted vendor rate-limits on its side, and we still limit our callback. Two limits from the security review: the in-memory limiter is per isolate, so an email route needs a durable limit (a D1 counter or KV, its own task inside P2-57); and limiter keys must be hashed, never the raw address or IP.
- **The security review's flow checklist for P2-57 and P2-65.** PKCE on the code exchange; `state` bound to the browser that started the flow; a fixed post-login path (never a client-supplied redirect); a fresh account cookie issued at sign-in (never reuse the anonymous session cookie value); and email-link tokens confirmed by a POST, not by a GET that leaks the token in referrer and logs.

## Check against ADR-013

"Verify" means the claim rests on a provider page.

| ADR-013 requirement | A1 social in Worker | A2 plus email link | B hosted |
|---|---|---|---|
| Free at launch scale | Yes in design (verify OAuth terms and Workers plan limits) | Only if a free email sender tier covers launch volume (an estimate, verify) | Only if the free-tier user cap exceeds launch volume (an estimate, verify) and no card is needed |
| Passwordless | Yes | Yes | Yes, if password sign-in is switched off at the vendor (verify the setting exists) |
| No email in standings | Yes, standings show a league nickname only | Yes, same | Yes, same. The vendor's display name is never read |
| Export and deletion possible | Yes, our rows only | Yes, plus the sender's log retention to describe (verify) | Needs a vendor delete-user call and export (verify both) |
| Nothing stored beyond opaque subject ids and the methods list | Yes, with a minimal scope (verify) | Yes if the email subject is a keyed hash. No if the plain address is stored | No: the vendor stores its own user record, probably with the address (verify). Our side can still hold only the subject |

Reading across: A1 passes every line and adds no third party. A2 adds the sender as a processor. B passes the cost line only if the numbers hold, and cannot meet the last line, since the vendor's own store is outside our control, so the privacy page must name it.

## Decision

Chosen option: C (social sign-in in the Worker at launch: Google or GitHub OAuth, authorization code flow; the email link is a later follow-up only if players ask for it, and only once a sender and its safeguards exist). Chosen by the owner on 2026-12-17 on the assistant's recommendation: free at launch scale (in design; verify the Workers plan limits and the providers' OAuth terms on their pages before P2-57 starts), no third party beyond Google or GitHub's own sign-in processing, no email address stored or hashed anywhere, and it passes every ADR-013 line.

Decision: ADR-013's passwordless social sign-in is implemented in the Worker (option A1, sequenced as C). The email method stays in the contract and stays off until A2 is chosen deliberately.

Decided on: 2026-12-17

Numbers verified by: owner, on: pending. The verify-by date of 2027-01-15 stands: before P2-57 starts, the owner verifies the numbers on the provider's own pages and fills the verify column dates. This decision records the direction, not the verified numbers.

## Consequences

What each choice changes for P2-57 and later. Sizes are estimates.

- **If A1 (social only in the Worker, or C).** P2-57 is large but self-contained: start and callback routes, `state` handling, the code exchange, the account cookie, `me`, sign-out, rate limits. No new package (an estimate). Secrets: the client id and secret per provider. Needs a gate change task before an end-to-end test on the private origin, unless option 3 above is taken. P2-64 describes Google or GitHub as sign-in providers, and says the app stores an opaque id only. The email method stays in the contract and stays off.
- **If A1 plus A2.** As A1, plus a token table or table column for hashed single-use link tokens (a P2-56 follow-up migration, since `0002` is provider-neutral and has no such table), a send route with its own limits, the sender integration and its secret, a domain and sender verification. P2-64 adds the sender as a processor, plus the email subject rule. Roughly 30 to 50 percent more work than A1 alone (an estimate).
- **If B.** P2-57 shrinks to a redirect, a signed-result check and the cookie, but gains a webhook route, a delete-user call inside P2-64's deletion flow, and a mapping between vendor user ids and `users`. P2-58 and P2-60 do not change, because they work from our `users` ids. P2-64 must name the vendor, its region and its retention. The ADR-012 line that the service stores only what the game needs is bent, since a second store exists. Exit later is a migration task.
- **For any option.** P2-56 stays provider-neutral. The `identities` table needs `UNIQUE(provider, subject)`, as the phase 4 plan requires (`ops/phase-4-plan.md`, task P2-56, in flight when this was written). `ACCOUNTS_ENABLED` stays off until P2-64 and P2-65 land. The privacy page and the consent line are written by the owner, not by this ADR.

## Verify

Questions that need the provider's own page, to answer by 15 January 2027 (an estimate for the date) and before P2-57 starts. Answers go in the table above, in the owner's hand.

1. Google and GitHub OAuth: the smallest scope that returns a stable user id with no email address; which field is the stable id; whether ids are the same across apps; terms for a small unpaid app.
2. Whether `workers.dev` redirect URIs are accepted, and what Google requires to take the consent screen out of testing mode (verified domain, privacy page link, review).
3. The ID-token rule for a token received straight from the token endpoint: is signature verification required in that case, and what exactly `iss`, `aud`, `exp` and `nonce` checks the provider requires.
4. The Workers free-plan request and CPU limits, and whether a callback with one outbound `fetch` and two D1 writes fits (ADR-004 already asks for the limits).
5. For each shortlisted email sender: the free-tier send cap, whether a card is needed, which domain and DNS records it requires, how long it keeps message logs, and whether it can be deleted from on request.
6. Whether the platform's own email feature can send to arbitrary addresses, and on which plan.
7. For each shortlisted hosted vendor: the monthly-active-user cap on the free tier, what happens past the cap (blocked, throttled, billed), whether a card is needed, where data is stored, whether a delete-user API and a bulk export exist, whether password sign-in can be turned off, and the email limits on the free tier.
8. Whether anything on the free tier changes terms for commercial use, and the date the page was read.

Record the date each page was read next to each answer. Numbers without a date are not verified.

## Owner-only steps

Agents do not do these. Each needs the owner.

1. Choose the option and fill in the Decision section.
2. Register OAuth apps with Google and/or GitHub (production redirect URI, plus a localhost one for development), or sign up for a hosted auth service, and read the terms on the day.
3. Create any email-sender account, and any domain and DNS records it needs.
4. Set each named secret with `wrangler secret put`, never in a file or in an agent's context: the client ids and secrets, the sender key, the vendor key and webhook secret, whichever the chosen option needs.
5. Approve any package install (exact version, audit result).
6. Approve anything billed, with a hard cap set first. If an option only works with a card attached, that is the owner's call, not an agent's.
7. Approve the gate change for the callback (and any webhook), written as its own task.
8. Confirm retention for the new tables and for the sender's logs, and write or approve the final text of the privacy page and the consent line (P2-64).
9. Apply the migration to the production database, deploy, and turn `ACCOUNTS_ENABLED` on.
