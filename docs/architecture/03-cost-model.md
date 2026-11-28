# Cost model

Status: draft, 28 November 2026. All numbers are estimates. Free-tier limits are third-party reports; check each provider's own page before relying on them.

## Assumptions (per daily player)

- About 10 API requests a day: one `GET day`, seven answers, up to two retries or timeouts.
- About 3 database writes per answer (submission, count, lock), plus one cache write when the judge is used: roughly 22 writes per player per day.
- About 20 percent of answers reach the judge the first time anyone gives them. Repeats hit the cache, so the real share falls as traffic grows.
- About 560 tokens per judge call (prompt, accepted list, answer, short JSON reply).

## Where each limit is reached

| Resource | Free allowance (reported) | 100 players a day | 1,000 players a day | 10,000 players a day |
|---|---|---|---|---|
| Worker requests | about 100,000 a day | about 1,000 | about 10,000 | about 100,000 (at the limit) |
| D1 writes | about 100,000 rows a day | about 2,200 | about 22,000 | about 220,000 (over) |
| D1 reads | about 5 million rows a day | small | small | well under |
| Groq judge (larger model) | about 1,000 requests and 200,000 tokens a day | about 140 calls (fits) | about 1,400 calls (over on tokens) | over |
| Workers AI judge | 10,000 neurons a day | spare capacity | takes the overflow, partly | over |

## What happens at each limit

- Judge limits come first, at roughly 250 to 600 daily players depending on the model and cache hit rate. Nothing is billed: unknown answers start returning `no_signal`. The daily judge budget makes this predictable. Mitigations that cost nothing: a bigger answer bank, more aliases from the weekly review, and the second free provider.
- Database writes come second, at roughly 4,000 to 5,000 daily players. Mitigation: batch count updates in memory and write them every few seconds. Otherwise the Workers paid plan (reported at about 5 US dollars a month minimum) lifts the limits.
- Worker requests come third, at roughly 10,000 daily players.

## Costs that exist regardless

| Item | Cost (estimate) | When |
|---|---|---|
| Domain | about 15 US dollars a year (`.com` or `.io`; `.ai` is usually much more) | Phase 2, when the owner decides |
| Claude Code for development | Under the owner's own plan | Already in use |
| GitHub private repository | 0 US dollars on the free plan | Now |

## Summary

0 US dollars from launch until a few hundred daily players, where judge quality degrades gracefully rather than costing money. The first optional spend is a paid judge slot (a small model at roughly 0.10 US dollars per million input tokens and 0.50 per million output, which would be about 3 US dollars a month at 1,000 daily players) or the Workers paid plan for database writes.
