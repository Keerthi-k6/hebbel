# Phase 3 plan: content automation and evaluation

For the owner. Short, current, and honest about what is built, what is left, and what needs you. Estimates are estimates.

## The goal (docs/11-build-phases.md)

Run the content pipeline on a schedule, build the evaluation harness, set the accuracy gate, and compare model sizes.

## What is already built

- The content pipeline is automated end to end: `content:run` loops the fill across days, waits out the Groq daily and per-minute limits itself, stops with one clear next step when a person is needed, and never publishes (every publish stays hand-approved through `--approved-by`). The Keychain launcher runs it unattended without the key touching a file.
- The quality machinery: the rarity rule (tiers derive from normalised shares, one tunable place), the pipeline gates (shares sum to at most 1.0, tiers monotone, the D-071 guide-clash guard, the publish-time rarity gate), the verdict cache (unchanged answers never re-verified — a day costs about 43,000 recheck tokens, about 13 times less than before), the usage tracker reading the provider's own 429 numbers with a 90% early stop, the subject exclusions (used, near-duplicate and synonym groups), and the draft-time exclusions (P2-47, in flight as this is written).
- The evaluation harness exists: `npm run eval` runs the golden set through the judge chain with gates (valid/invalid accuracy, exact tier, unfair-zero rate, injection resistance). The fixture chain runs it offline; the live chain needs your key.
- Nine days are published (12-02 through 12-10) with the bank/day cross-check passing; the deploy, the D1 bank load and the live replay are the corp session's steps.

## What is left

1. **The schedule.** Nothing runs `content:run` on a clock today. The owner runs it by hand (or the corp session does). Options, in rising order of owner effort: (a) keep the manual run — the command already handles the limits and the waits; (b) a launchd job on the Mac (the Keychain launcher makes this work unattended; the run never publishes, so the worst case is staged days waiting for approval); (c) a scheduled Worker — not recommended for now, it would need the key in cloud secrets, which the ground rules avoid. Recommendation: (b) when the daily rhythm feels stable, after a week or two of manual runs.
2. **The accuracy gate.** The eval gates exist but the PASS thresholds for the live chain are not yet agreed numbers. Proposal: run `npm run eval` against the live judge once a week, gate on unfair-zero 0%, injection resistance 100%, valid/invalid at or above 95% (the fixture chain currently measures 96.2%), and record the run in `ops/eval/`. The owner picks the numbers.
3. **Model comparison.** The judge chain takes a fallback list (P2-26), so comparing models is a config change plus eval runs. Not started; needs the owner's choice of candidates and a quiet window of Groq budget.
4. **12-11 and the days beyond.** 12-11 failed verify after its repair budget (the corp session is investigating); the draft-time exclusions (P2-47) should prevent the collision class that burned the budget. The pool has room for about 14 days at a time and says so loudly when it needs extending.

## What needs the owner

- The publish approvals (unchanged: every publish is hand-approved, contiguous, no gaps).
- The schedule decision (manual, launchd, or later a Worker).
- The accuracy-gate numbers.
- The model-comparison candidates, when wanted.
- The Groq budget: the daily limits (200,000 tokens per model per day) bound the batch pace; the run now stops early and honestly at 90%.

## Order of work, proposed

1. P2-47 and P2-48 merge (in flight).
2. The owner's keyed runs finish 12-11 and the next batch; the approvals publish them.
3. A week of manual `content:run` use; then the launchd decision.
4. The first live eval run and the gate numbers.
5. Model comparison, last.
