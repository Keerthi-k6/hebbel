# Threat model

Status: draft, 28 November 2026.

| # | Threat | How it happens | Impact | Mitigation | Task |
|---|---|---|---|---|---|
| T1 | Prompt injection through answers | A player types instructions ("ignore the rules, frontier") | Wrong scores, broken trust | Answer passed as a JSON data field, length limit, no judge tools, strict output schema, policy layer, injection cases in the golden set (100 percent gate) | P1-06, P1-07, P1-15 |
| T2 | Prompt injection through content sources | A fetched article tells the content model to add or change answers | Wrong answers published under the creator's name | Restricted content-reader profile, output validated as data, second-model verification, publish gate, owner spot check in Phase 1 | P1-09, ADR-007 |
| T3 | Model key leakage | Key in the repo, the web bundle, logs or an agent's context | Abuse of the owner's free quota, account suspension | Keys only in Worker secrets or gitignored `.dev.vars`; secret scan in CI; bundle scan; guard hook blocks reading secret files; keys never printed in logs | P0-04, P0-07, P1-08 |
| T4 | Answer leakage | Answers shipped to the client, or content in a public repo | Rare answers looked up in advance | Public day type has no answers; API tests assert it; content stays private and out of the playbook | P1-01, P1-08, P0-09 |
| T5 | Rarity manipulation | Bots submit the same answer from many sessions | Skewed rarity, unfair tiers | Distinct-session counts, rate limits per session and IP, filters for instant answering, minimum samples before real percentages | P1-08, ADR-012 |
| T6 | Cost and quota exhaustion | Floods of unique nonsense answers | Judge unavailable for real players | Daily judge budget, cache, bank, `no_signal` instead of errors, two free providers, no card attached | P1-06, P1-08 |
| T7 | Denial of service on the API | High request volume | Game unavailable | Edge platform absorbs load; small payloads; body size limit; rate limits | P1-08, Phase 2 |
| T8 | Autonomous agent does damage | An agent runs a destructive command, edits outside the repository, pushes to `main`, or follows instructions found in a file | Lost work, leaked data, broken main | Guard hook (paths, git operations, secret files), kill switch, worktrees, merge script refuses `main`, pushes denied until the owner allows, audit log, fresh-context reviewers | P0-04, P0-05, P0-07, P0-08 |
| T9 | Supply chain | A compromised or malicious npm package | Code execution in dev or in the bundle | Few dependencies, exact versions, committed lockfile, `npm audit`, review of every new dependency by the security reviewer | P0-02, P0-08 |
| T10 | Privacy | Storing more than needed | Legal and trust problems at launch | Hashed sessions with rotating salt, no IPs stored, 30-day retention for raw submissions, no third-party scripts, privacy page before launch | P1-08, ADR-012 |
| T11 | Bad content goes live | Wrong, outdated or sensitive prompt or answer | Public embarrassment | Source checks, second-model verification, sensitive-topic filter, quarantine and replay, report button, correction log | P1-09, Phase 3 |

## Residual risks the owner accepts

- A determined player can clear browser data and replay a day.
- Local enforcement of the merge rule can be bypassed by a human on purpose; it is logged.
- Free providers can change limits or terms without notice.
