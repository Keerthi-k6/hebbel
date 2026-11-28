# LLM lifecycle plan

The project is a vehicle for learning the full lifecycle. Each stage has a deliverable, a thing to learn and a possible write-up.

| Stage | Deliverable | What you learn |
|---|---|---|
| Design | Rubric, tiers, architecture diagram, seed prompts | Turning a fuzzy judgment into a spec |
| Build | Game, API, scorer, content pipeline | Structured outputs, caching, cost-aware design |
| Evaluate | Golden test set and eval harness | Measuring quality before shipping |
| Deploy | Live site with secrets, caps and CI | Safe release and spend control |
| Operate | Dashboards, alerts, incident notes | Monitoring cost, drift and failures |
| Iterate | Retuned tiers and prompts from real data | Closing the loop with player data |

## Evaluation design

Golden set:

- Hand-label a few hundred answers across prompts with the expected tier and valid flag.
- Include tricky cases: typos, aliases, product versus company names, partial names, near-misses, and off-topic answers.
- Include adversarial cases: prompt injection attempts, instructions hidden in answers, very long inputs.

Metrics:

- Exact tier accuracy
- Within-one-tier accuracy
- Valid and invalid classification accuracy
- Injection resistance (percentage of attacks that fail to change the result)
- Cost per 1,000 scored answers
- Latency (p50 and p95)

Process:

- Run the eval on every change to the rubric prompt, model or normalization rules.
- Block a release if accuracy drops below the agreed threshold or cost rises past the cap.
- Compare at least two model sizes and pick the cheapest that passes.

## Prompt and model versioning

- Keep rubric prompts in the repo, versioned.
- Record prompt version and model name with each cached score.
- When the rubric changes, decide per change whether to re-score the cache.

## Monitoring in production

- Cost per day and per 1,000 players
- Cache hit rate (a falling rate is an early cost warning)
- Share of answers scored by list, cache and LLM
- Disagreement between the LLM judge and curated list entries
- Error rate and latency
- Abuse signals: repeated identical inputs, very long inputs, rate-limit hits

## Feedback loop

- Player answer counts feed rarity in phase 2.
- A weekly review looks at the most common unmatched answers, adds aliases or accepted answers, and corrects tiers.
- A dispute channel (even just a form) feeds new test cases into the golden set.

## Write-up ideas (one per stage)

1. Why I'm building a rare-answer game for AI news (design)
2. Scoring free text with an LLM without trusting it (build)
3. How I measured my scorer before launch (evaluate)
4. Keeping an LLM app's bill near zero (deploy)
5. What the first month of data taught me (operate and iterate)
