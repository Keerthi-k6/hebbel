# ADR-005: Data and cache

Status: accepted on 28 November 2026.

## Context

The server needs the day's content (with answers, kept secret), answer counts for rarity, a score cache so each unique answer is judged once, raw submissions for review, and player reports.

## Decision

Content:

- Phase 1: day files live in `content/days/YYYY-MM-DD.json`, are validated against the content schema at build time and bundled into the Worker. They are never bundled into the web app.
- Phase 2 onwards: a publish step loads approved days into D1 tables. The Worker reads from D1.

D1 tables (SQLite):

| Table | Key | Purpose |
|---|---|---|
| `days` | `day_id` | Status (draft, published, quarantined), content version |
| `prompts` | `prompt_id` | Text, category, position, day |
| `answers` | `answer_id` | Canonical form, aliases, tier, sources, estimated share, origin (curated, bank, judge-reviewed) |
| `answer_counts` | `prompt_id, norm` | Count of distinct sessions that gave this normalised answer |
| `score_cache` | `prompt_id, norm` | Result with provenance: scored by, provider, model, prompt version, time |
| `submissions` | `id` | Prompt, normalised answer, result, hashed session, time. Deleted after 30 days (proposed, Q9) |
| `locks` | `prompt_id, session_hash` | One scored attempt per prompt per session |
| `reports` | `id` | Player reports for review |

Cache:

- The score cache in D1 is the source of truth. Each Worker instance also keeps a small in-memory map for hot answers. KV is not used in Phase 1.
- Cache key: `(prompt_id, normalised answer)`. Entries record which judge and prompt version produced them, so a judge change can be re-scored deliberately (ADR-006).
- Concurrent identical unknown answers are de-duplicated in memory so the judge is called once.

Rarity:

- A prompt shows real percentages once it has at least 200 distinct sessions (`RARITY_MIN_SAMPLES`, working value). Before that the reveal uses the content's estimated shares, labelled "estimated".

## Alternatives considered

- KV for the cache: eventually consistent and a second store to manage. Can be added later for hot reads if D1 reads become a limit.
- Postgres (hosted): more than this needs and not free at the edge.

## Consequences

- Writes per answer are the first free-tier limit to watch (see `../03-cost-model.md`). Counts can be batched later if needed.

## Revision 2026-11-29: the `bank` table (D-029)

Task P1-08 added a `bank` table to `app/api/migrations/0001_init.sql`, and the owner approved it in D-029. It holds the curated, pre-scored answers for the answer bank (the bank stage of ADR-007).

| Table | Key | Purpose |
|---|---|---|
| `bank` | `prompt_id, norm` | Pre-scored answer: `kind` (scored or no_signal), `tier`, `matched_answer_id` (null when the answer is valid but unlisted) |

- The Worker only reads it. `AnswerBank` has `get` and no `put`. The content tools and the weekly review write it; player requests never do.
- A matched bank hit is served at the lower of its stored bank tier and the answer's current curated tier (D-021), so a stale bank row cannot outscore the day's content. An unmatched hit is capped at the unlisted maximum tier, except a hallucination.
- The same migration adds `written_by` to `score_cache`: `judge` for rows the judge chain wrote (the default) and `review` for rows the weekly review wrote. When the unlisted cap changes, the runbook flush deletes only `written_by = 'judge'` rows (D-021).

## Verify

- D1 free-plan limits (rows read and written per day, storage) on the provider's page before Phase 2.
