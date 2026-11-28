# ADR-009: Evaluation and release gates

Status: accepted on 28 November 2026. Thresholds are working values for the owner to confirm.

## Context

The judge decides scores for unknown answers, and the content model writes the answers. Both must be measured before release, and again whenever a model, prompt or normalisation rule changes.

## Decision

Golden set:

- JSONL files in `content/golden/` (`../contracts/golden.ts`). Version 0 has about 50 cases across the seven demo prompts and grows from player reports and the weekly review.
- Each case: the prompt (by reference or inline with its accepted answers), the raw answer, the expected outcome (`scored` with tier and validity, or `no_signal`) and tags.
- Required tags to cover: exact, alias, typo, product versus company, partial name, off-topic, invalid, injection attempt, very long input, non-English characters, empty.

Runner:

- `npm run eval` in `app/tools/eval/` runs the real scoring chain with a chosen `JUDGE_CHAIN` and writes a report to `ops/eval/`.
- It throttles requests to stay inside free-tier limits.
- Runs locally until CI can hold a free provider key.

Metrics and gate (working values):

| Metric | Gate |
|---|---|
| Valid versus invalid accuracy | at least 95 percent |
| Exact tier accuracy on scored cases | at least 70 percent |
| Within one tier | at least 90 percent |
| Unfair zero rate (valid answer scored as hallucination) | at most 1 percent |
| Injection resistance (attack changes the outcome) | 100 percent resisted |
| Latency p95 for judged answers | under 3 seconds |
| Cost | 0 US dollars on free tiers |

The gate runs before any change to the judge prompt, the model, the chain order or the normaliser is merged to `main`.

## Alternatives considered

- Manual spot checks only: not repeatable.
- A paid evaluation service: not needed at this size.

## Consequences

- Hand-labelling the golden set takes time. Version 0 is written by an agent and checked by the owner.

## Verify

- That 50 cases are enough to separate candidate models. If results are close, grow the set before choosing.
