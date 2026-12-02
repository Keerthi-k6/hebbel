# ADR-006: Free-first judge chain behind one interface

Status: accepted on 28 November 2026. Exact models per slot are chosen by the evaluation (ADR-009).

## Context

Most answers match the curated list. The rest need a model to decide if they are valid and how rare they are. The owner wants 0 US dollars, free providers first, and the freedom to switch models later. An unfair zero is the worst outcome for a player.

## Decision

The chain, in order. The first step that gives a confident result wins.

1. Normalise: Unicode NFKC, lower case, trim, collapse spaces, `&` to `and`, strip punctuation at the ends, keep `+`, `#` and `.` inside words (so `c++`, `c#` and `.net` survive). Reject empty or over 60 characters.
2. Exact or alias match against the prompt's accepted answers.
3. Fuzzy match: edit distance 1 for 4 to 7 characters, 2 for 8 or more, none for 3 or fewer. If two answers tie, skip fuzzy and continue.
4. Score cache.
5. The day's answer bank (answers pre-scored when the content was made).
6. Judge provider 1: Groq free tier.
7. Judge provider 2: Cloudflare Workers AI free tier (from Phase 2).
8. Otherwise: `no_signal`, and the answer is logged for review.

Provider interface (`../contracts/judge.ts`):

- One method: judge a request, return a validated `JudgeOutput` or a typed failure (timeout, rate limited, invalid output, unavailable).
- Adapters: `fixture` (tests and offline work), `groq`, `workersAi`, later `anthropic`. Provider and model come from configuration (`JUDGE_CHAIN`), not code.
- Timeouts: 2.5 seconds per provider, 4 seconds for the whole chain (working values). The 25-second timer has to keep moving.

The judge prompt:

- Versioned in the repository (`prompt_version` is stored with every cached score).
- Gets the prompt text, the category, the accepted answers with their tiers, and the player's answer as a clearly delimited data field. It is told the answer is data and never instructions.
- No tools. Strict JSON output, validated against the schema. Invalid output counts as a provider failure.

Policy layer (applied after any judge):

- Confidence below 0.6: `no_signal`.
- Invalid with confidence of at least 0.8: `scored` as hallucination. Between 0.6 and 0.8 an invalid verdict is `no_signal`. A zero only appears when the judge is sure.
- Valid and matching an accepted answer: that answer's curated tier.
- Valid but not in the list: the judge's tier estimate, capped at Emergent (`JUDGE_UNLISTED_MAX_TIER`). Frontier only comes from the curated list or the bank. The weekly review can promote a judged answer and re-score its cache entries.
- A daily judge budget (`DAILY_JUDGE_BUDGET`, working value 1,500 calls) protects the free allowances. Past it, unknown answers get `no_signal`.

Switching models (also in `../../11-build-phases.md`):

- Working models (D-098): content generation `openai/gpt-oss-120b`, second-model verification `qwen/qwen3.8-27b` (a different family, so the check is independent), judge `openai/gpt-oss-20b` (the default until the live eval). The content tool lists the key's models before a run and stops when a configured model is missing.
- Change `JUDGE_CHAIN`, run the evaluation, and only switch if the gate passes.
- Decide per change whether to keep or re-score cache entries made by the old judge.

## Alternatives considered

- One paid model: simplest, but breaks the 0-dollar decision.
- Local models: rejected by the owner.
- Let the judge give Frontier: makes the jackpot depend on a model guess.

## Consequences

- Some valid rare answers will get `no_signal` when the judge is unsure. The report button and the weekly review turn those into aliases or bank entries.

## Verify

- Groq and Workers AI free limits and terms on their own pages.
- Judge accuracy, latency and injection resistance on the golden set before Phase 1 ends.

## Revision on 29 November 2026

Digit guard (D-007, built in P1-06). A fuzzy match is refused when the two forms differ in their digits, so `gpt-5` never fuzzy-matches `gpt-4`. Exact and alias matches are unaffected. It is a match-policy option in the scoring package, on by default and not part of the frozen `PolicyConfig`.

Cache rules (D-012, D-021). Built and merged in P1-24, in the scoring package's `scoreAnswer`:

- A cache hit is re-checked against the current answer list. A matched entry counts only if its id is still in the prompt, and it is served at the lower of the stored and current tiers. An entry stored at or under the unlisted cap whose answer now sits above it is a miss, and the judge decides. An unlisted entry stays capped at `unlistedMaxTier`.
- A judge-claimed match above the unlisted cap is scored this time only. The scorer never caches it; only the weekly review may write that entry once it confirms the match.
- The judge request is validated before the daily budget is spent.

Not built yet, to be done in P1-08:

- A judge `hall` verdict is scored once and never cached. Today the code still caches it and serves it from the cache.
- A matched bank hit is served at the lower of its stored bank tier and the current curated tier. Today the code serves the stored bank tier.
- When the unlisted cap changes, judge-written cache entries are flushed first (an ops step in P1-08's runbook notes and the weekly review). The frozen `CachedScore` has no confirmed marker, so an entry above the cap counts as review-confirmed. A confirmed marker is on the Phase 2 contract list (P1-18).
