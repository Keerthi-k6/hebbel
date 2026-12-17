---
id: P2-55
title: Sign-in provider comparison: a draft ADR-016 with the decision left blank for the owner
phase: 2
workstream: phase-0
model: sonnet
risk: low
autonomy: L0
depends_on: [P2-54]
turn_budget: 30
---

From `ops/phase-4-plan.md`, item 2. ADR-013 (accepted 2026-11-28) says passwordless sign-in only, the provider is chosen in its own phase by cost (free at launch scale) and privacy, and the options to compare are OAuth implemented in the Worker or a hosted auth service with a free tier. Its Verify line asks for the free-tier limits and terms of the chosen option before the phase starts. This task writes the comparison. The owner decides and verifies the numbers. The `phase` field follows the id prefix, as every P2 task has, though the work is Phase 4.

On the dependency: the comparison is close to independent of the schemas. It leans on P2-54 only for the sign-in methods the contract names (`google`, `github`, `email`) and for the rule that the account surface carries no email address, provider name or token. If the queue wants it to run earlier, `depends_on: []` would be safe, since the body can be read from ADR-013 and the plan alone.

## Goal

A draft `docs/architecture/adr/016-sign-in-provider.md` that lays the options side by side on the same questions, lists what only the owner can do, and leaves the decision line blank.

## Read first

- `docs/architecture/adr/013-accounts-friends-community.md` (the direction and its Verify line)
- `docs/architecture/adr/012-privacy-anti-cheat-abuse.md` (what the service may store, no stored IPs, 2 KB bodies)
- `docs/architecture/adr/004-api-and-hosting.md` (the Worker, the free tier and the hosting constraints)
- `ops/phase-4-plan.md` (item 2, "What needs the owner")
- `app/api/src/gate.ts` (the signed-cookie pattern the account cookie would copy) and `app/api/wrangler.toml` (production is a private workers.dev origin behind the passphrase gate)
- `ops/security/go-live-privacy-check.md` (the privacy bar for personal data)
- `docs/architecture/adr/` (an existing ADR for the heading and status style)

## Allowed files

- `docs/architecture/adr/016-sign-in-provider.md` (new)

## Acceptance criteria

- The ADR has the house shape: status line (proposed, decision pending), Context, Options, Comparison, Decision (blank, for the owner), Consequences (what each choice changes for P2-57 and later), Verify, Owner-only steps.
- Two option groups, each with its realistic variants named generically where 2026 specifics are uncertain:
  - **A. In the Worker:** OAuth with Google and/or GitHub using `fetch` and Web Crypto, plus an email link only if a third-party email sender is added.
  - **B. A hosted auth service with a free tier:** for example "a hosted provider with a free tier up to N monthly users (an estimate; verify on the provider's pricing page)". Name at most two candidates, and only by category if unsure.
  - Also note the smallest option: social sign-in only at launch, email link later.
- Every option is covered on the same points: free-tier limits and terms; where user data lives and who processes it; the email-link sending problem (a Worker cannot send email on its own, so every email option needs a third-party sender or the platform's own email feature, and what that needs: domain, sender verification, an API key as a secret); secrets required (named, never valued); packages needed (none, or which); exit cost and lock-in (can users move, are identities portable, what an opaque `identities.subject` ties us to); fit with the existing signed-cookie pattern; and fit with the passphrase gate (the OAuth callback and any provider webhook must pass the gate or be exempted, which is a gate change and needs its own task).
- A check of each option against ADR-013: free at launch scale, passwordless, no email in standings, export and deletion possible (the provider must support deleting a user on request), and nothing stored beyond opaque subject ids and the methods list.
- Every claim about limits, prices, terms or provider behaviour is either labelled "verify on the provider's page" with the date to verify, or cites a repo doc by path. Numbers that are not from a repo doc are labelled as estimates. No external fetch is needed or allowed to write it: it is a structure the owner fills and checks.
- The Decision line and the chosen-option line are blank, marked "owner".
- An owner-only list: choosing the option, registering OAuth apps or a hosted account, creating any email-sender account, `wrangler secret put` for each named secret, approving any package install, anything billed (with a hard cap first), and the final text of the privacy page.
- Copy follows house style: sentence case, no spaces around dashes or slashes, dry and friendly, estimates labelled.
- `npm run ci` passes.

## Checks

- `cd app && npm run ci`

## Out of scope

- Choosing a provider, registering or signing up for anything, secrets, package installs, and any auth code.
- Editing ADR-013, `ops/decisions.md`, the contracts, the privacy page or the gate. The decision lands in this ADR, written by the owner.
- Fetching provider pages. If a fact cannot be written from the repo, it goes in Verify as a question.
