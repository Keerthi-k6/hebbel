# Architecture baseline

This is a baseline for discussion. The deep technical plan will refine or replace parts of it. Technology names are options, not decisions.

## Components

```mermaid
flowchart LR
  Player[Player browser] --> FE[Static frontend]
  FE --> API[Serverless API]
  API --> Cache[(Score cache)]
  API --> DB[(Database)]
  API --> Judge[LLM judge via API]
  Content[Offline content pipeline] --> DB
  Admin[Review tool] --> DB
  API --> Obs[Logs and metrics]
```

| Component | Responsibility | Options |
|---|---|---|
| Frontend | Round UI, timer, results, share card | Plain HTML/JS or a small React app |
| API | Start round, submit answer, return score, daily reset | Serverless functions (Vercel, Cloudflare Workers, Netlify) |
| Database | Prompts, accepted answers, submissions, counts | Postgres (Supabase), Firestore, or Cloudflare D1/KV |
| Score cache | Map normalized answer to tier per prompt | Same database or a key-value store |
| LLM judge | Score unknown answers against the rubric | Claude via API, smallest model that passes the eval |
| Content pipeline | Draft prompts and answer lists, attach sources | Offline scripts plus human review |
| Review tool | Approve prompts, answers and tiers before publish | Simple admin page or markdown/JSON review in the repo |
| Observability | Logs, cost, latency, cache hit rate, errors | Platform logs plus a small dashboard |

## Data model (sketch)

- `dives`: id, date, status, prompt ids
- `prompts`: id, text, category, source notes, created by
- `accepted_answers`: id, prompt id, canonical name, aliases, tier, source url, review status
- `submissions`: id, dive id, prompt id, normalized answer, tier, scored by (list, cache, llm), timestamp, anonymous session id
- `answer_counts`: prompt id, normalized answer, count (feeds phase 2 rarity)
- `score_cache`: prompt id, normalized answer, tier, model and prompt version

## API surface (sketch)

- `GET /dive/today`: today's prompts and timer config
- `POST /dive/answer`: prompt id and answer, returns tier, points, explanation
- `GET /dive/results`: totals and breakdown for the session
- Internal: publish a dive, review queue, cost report

## Scoring pipeline

1. Normalize input.
2. Look up in accepted answers and aliases.
3. Fuzzy match.
4. Check score cache.
5. Call LLM judge with a strict rubric and structured JSON output.
6. Validate the output. Reject anything outside the schema.
7. Store in cache, then update counts.

LLM judge requirements:

- The player's answer is passed as data, clearly delimited, never as instructions.
- Output is a fixed schema (tier, valid flag, short reason).
- Prompt and model versions are recorded with every cached score.

## Rarity signals (options to evaluate)

Other games in this genre use a few approaches that the deep plan should compare:

- **Curated answer bank first, LLM for unknowns.** Check a prepared list, and for answers not on it, ask a model whether it fits the prompt and how rare it is, then save the result so everyone who gives the same answer gets the same score. This matches the pipeline above.
- **Public-data signals.** One developer publicly describes scoring rarity with a softmax over Wikipedia and Wikidata signals such as page views, number of language editions and clickstream. This could work well for software and AI entities that have Wikipedia pages, and it is cheap and explainable. Newer AI products may lack pages, so it needs a fallback.
- **Hybrid.** Use public-data signals as a feature, curated tiers as the override, and the LLM only for gaps.
- **Player counts.** Real answer frequencies, blended in once there is enough traffic.

Evaluate each against the golden set (see `04-llm-lifecycle-plan.md`) on accuracy, cost and explainability.

## Content pipeline

1. Draft prompts and candidate answers with an LLM.
2. Attach a source url to every accepted answer.
3. Assign draft tiers.
4. Human review and approval.
5. Publish a batch of days at once (for example a week).

## Environments and config

- Local, preview and production.
- Secrets in the platform's secret store. The model API key lives only on the server.
- Daily reset time zone to be decided (see open questions).

## Cost and abuse controls

- Hard monthly spend cap on the model API.
- Per-IP and per-session rate limits.
- Cache first, model last.
- Alerts on cost spikes and error rates.

## Observability

Track at minimum: requests, latency, cache hit rate, LLM call count and cost, scorer disagreement with list answers, errors.
