---
id: P2-35
title: Gibberish hits the no-signal retry, not an instant hallucination (B-24)
phase: 2
workstream: scoring
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-34]
turn_budget: 50
---

From the corp session's live play (ops/bugs-2026-12-02.md, B-24, medium). Gibberish ("asdfgh") scores Hallucination at once with a made-up explanation. The design says "no signal. try again" when unsure (NO_SIGNAL_ATTEMPTS = 3) and the golden set labels `asdfgh` no_signal. Check whether the retry path is wired on the live site.

## Goal

Gibberish gets the no-signal retry path: the judge is asked again (up to the attempt budget), and only a confident positive-evidence hallucination (the judge-v2 rule from P2-34) scores Hallucination.

## Read first

- `ops/bugs-2026-12-02.md` (B-24) and `ops/handoff-2026-12-03.md`
- `app/packages/scoring/src/policy/**` (the no_signal policy, NO_SIGNAL_ATTEMPTS, the confidence thresholds)
- `app/packages/scoring/src/judge/prompt.ts` (the judge-v2 rule: positive evidence required for a confident hallucination)
- `app/api/src/judge.ts` (the live wiring: how verdicts and confidences flow, where a retry can be issued)
- `app/packages/scoring/src/**` tests and the golden set (asdfgh is labelled no_signal)
- `docs/architecture/adr/006-judge-chain.md` (the chain design)

## Allowed files

- `app/packages/scoring/src/**` and its tests
- `app/api/src/judge.ts`, `app/api/src/judge.test.ts`
- `app/api/src/app.ts`, `app/api/src/app.test.ts` (only if the retry needs route-level wiring)

## Acceptance criteria

- The retry path is verified wired end to end: an unsure verdict (valid=false under the no-signal confidence threshold, or any verdict the policy maps to no_signal) triggers the retry up to NO_SIGNAL_ATTEMPTS before the no_signal result reaches the player. A test covers the full chain: gibberish in, retries observed, no_signal out.
- "asdfgh" specifically: the golden set's label (no_signal) is served — either through the retries or through the judge-v2 rule classifying it as gibberish with positive evidence only if the judge is actually confident; the made-up explanation never reaches the player on a no_signal path.
- A confident positive-evidence hallucination still scores Hallucination first try (the P2-34 rule is not weakened).
- `npm run ci` passes, including the golden-set evaluation if it is part of ci.

## Checks

- `cd app && npm run test -- packages/scoring api`
- `cd app && npm run ci`

## Out of scope

- B-23's rarity rule (an owner decision), app/web (the corp session's UI lane), the P2-18 id, publishing or deploying anything.
