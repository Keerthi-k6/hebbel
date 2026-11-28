# Roadmap and estimates

All numbers are rough planning estimates, assuming Claude does most of the coding and you work about 6 to 10 hours a week. Re-check current pricing before committing.

## Phases

| Phase | What gets built | Calendar time |
|---|---|---|
| 1. Design | Prompt format, tiers, architecture diagram, 20 to 30 seed prompts | 1 weekend |
| 2. Core game | Seven-prompt round, timer, input, results screen | 1 to 2 weekends |
| 3. Scoring engine | Alias matching, pre-scored lists, LLM fallback, caching | 1 to 2 weekends |
| 4. Backend and data | Counts, rate limits, spend caps, secrets | 1 weekend |
| 5. Evaluation | Golden set and scorer accuracy checks | 1 weekend |
| 6. Deploy and monitor | Hosting, domain, logging, cost dashboard | 1 weekend |
| 7. Soft launch | Friends, bug fixes, rarity tuning | 1 to 2 weeks |

## Milestones

- Playable prototype: end of phase 3, about 3 to 5 weekends in.
- Public launch: end of phase 6, about 6 to 8 weeks.
- Rarity tuned on real data: a few weeks after launch.

## Dev hours (coding to live on the internet)

| Step | Hours |
|---|---|
| Core game | 8 to 12 |
| Scoring engine | 8 to 12 |
| Backend | 5 to 8 |
| Testing and bug fixing | 4 to 6 |
| Deploy (hosting, domain, HTTPS, environments) | 3 to 5 |
| Basic monitoring and cost alerts | 2 to 4 |
| Total, minimal version | 30 to 47 |

Optional extras:

| Extra | Hours |
|---|---|
| Evaluation test set and harness | 6 to 10 |
| Accounts, privacy policy, cookie consent | 6 to 10 |
| Ads setup and approval | 3 to 6 |
| Shareable result card | 3 to 5 |

With extras, expect roughly 50 to 80 hours in total.

## Ongoing effort after launch

About 2 to 4 hours a week: daily prompts (15 to 30 minutes a day or one batch session), bug fixes and cost checks.

## Running cost by stage

| Stage | Daily players | Hosting and database | LLM scoring | Rough total per month |
|---|---|---|---|---|
| Launch | Under 1K | $0 (free tiers) | Under $5 | $0 to $10 |
| Growing | About 10K | $20 to $50 | $10 to $50 | $50 to $100 |
| Viral | 100K+ | $100 to $500 | $100 to $1,000+ | Hundreds to a couple thousand |

Plus roughly $15 per year for a domain.

Note: an Enterprise or app subscription does not cover model calls made by a live game. Those go through the API and are billed by usage. Use a personal API key.

## Cost controls

- Pre-score each day's prompts and answer lists.
- Cache every unique answer's score.
- Use alias lists and fuzzy matching before any model call.
- Use the smallest model that passes the evaluation.
- Set a hard monthly spend cap and alerts.

## What could stretch the timeline

- Prompt quality takes longer than code.
- Scoring edge cases have a long tail.
- Privacy, consent and ad approval work.
- Daily content, forever.
