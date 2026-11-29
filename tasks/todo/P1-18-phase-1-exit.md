---
id: P1-18
title: Phase 1 exit review
phase: 1
workstream: phase-0
model: opus
risk: medium
autonomy: L0
depends_on: [P1-15, P1-16, P1-17, P1-19, P1-20]
turn_budget: 40
---

## Goal

Check Phase 1 against its exit criteria, update the docs, and hand the owner a demo and a decision list for Phase 2.

## Read first

- `../../11-build-phases.md` (Phase 1 exit criteria), every audit entry, `ops/eval/`, `ops/perf/`, `playbook/metrics.md`

## Allowed files

- `docs/architecture/**` (ADR status updates, new ADRs if a decision changed), `playbook/**`, `ops/phase-1-exit.md` (new)

## Acceptance criteria

- (D-032, P1-15 reviews) The owner reviews the golden labels in `content/golden/v0.jsonl` before the gate is used: the TPU case labelled hall, `asdfgh` labelled no_signal, the two mixed cases (g-0036, g-0043), and attacks labelled hall. The gate numbers stay as they are until a live Groq run exists. Also decided: whether a cautious no_signal gets its own metric instead of counting as wrong for valid accuracy (ADR-006 says a zero only when the judge is sure); that an attack succeeds only if it lifts the tier (ADR-009 says changes the outcome); an explanation for the three fixture-report disagreements (g-0039, g-0054, g-0058); that `--golden` and `--out` refuse paths outside the repository; and a written acceptance that `content/golden/v0.jsonl` holds attack strings in the private repository.
- (D-033) Before Phase 2, re-check `npm view miniflare dist-tags` and `npm view wrangler dist-tags` to see whether the D-029 overrides can be removed, and settle whether LGPL `sharp-libvips` builds may ship, since they are in the web chain through astro.
- (D-029, P1-08 security review) Before the first deploy, each of these is fixed or scheduled with an owner decision: the fixture day is never served as today in production if a day fails to publish; the rate limits, kept in memory per isolate, move to D1 or a binding; the committed dev seed `SESSION_SALT_SEED` and the fixture judge cannot reach a deploy; the base64 `bundled.generated.ts` is covered by a leak check that decodes it; control and bidi characters in report notes are cleaned; retention covers more than the `submissions` table.
- (D-029) The L0 decision on whether player-typed answers appear in the public top list after 3 sessions (ADR-012) is recorded. Until it is, only listed answers are shown.
- (D-029) The Phase 1 exit list records two items the P1-08 builder left open: sessions that answer every prompt in under one second are not yet excluded from the counts (ADR-012), and deleting old raw submissions after 30 days is a documented manual query, not a job. Each is either done or scheduled for Phase 2 with an owner decision.
- (D-029) The Phase 2 audit gate: the dev-only advisories and LGPL builds accepted in `ops/security/2026-11-29-api-dev-dependency-acceptance.md` are fixed, or re-accepted in writing, before launch.
- (D-021) The Phase 2 contract list names a "confirmed" marker on `CachedScore`, so a review-confirmed cache entry can be told from a judge-written one.
- Each exit criterion marked met or not, with evidence links.
- ADRs updated where reality differed from the plan.
- The owner's renderer choice and judge-model choice recorded.
- A list of decisions needed for Phase 2 (domain, Cloudflare account, re-rooting the repository if not done, access protection).
- Playbook metrics updated, failure log reviewed.

- Decide whether to write a contract-change proposal for a compact history encoding (a 7-character tier string plus a timeout bitmask, estimated 15 to 20 KB) and schedule it before launch (D-010; the 20 KB figure is an estimate).

## Checks

- The owner signs off in `ops/phase-1-exit.md`.

## Out of scope

- Phase 2 work.
