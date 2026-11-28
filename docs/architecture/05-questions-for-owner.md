# Questions for the owner

Updated 28 November 2026.

## Answered

| # | Question | Answer (28 November 2026) |
|---|---|---|
| Q1 | Should the project get its own repository root? | Yes: a new repository at `game/hebbel/`, docs moved as the planner sees fit (ADR-001) |
| Q2 | May agents push branches to the private GitHub repository? | Yes: `task/*` and `dev`; `main` stays with the owner. Remote: `Keerthi-k6/hebbel` |
| Q3 | Accept local enforcement of the merge rule? | Yes |
| - | Frontend framework | Use a framework: Astro, React, Tailwind CSS, Motion (ADR-002) |
| - | Accounts and friends | Play without login always; optional sign-in to save progress and play friend leagues (ADR-013) |
| - | Collective model | Do what games in this genre do: personal network, shared rarity and daily community stats (ADR-013) |
| - | SEO | Required (ADR-014) |
| - | Isolation and security audit | Dev container plus sandbox; audits at every stage (ADR-015) |
| - | Advisor pattern | Sonnet builders consult Opus (ADR-010 revisions) |
| - | Worktrees | Cleaned up after each task (ADR-010 revisions) |
| Q11 | Start without the `--dangerously-skip-permissions` alias; hands-off runs in the dev container? | Yes |
| Q12 | Vendor small MIT-licensed skills into `.claude/skills/` after a security review instead of installing plugins? | Yes |
| Q13 | First push of `main` | The owner pushes it (`git push -u origin main` from `game/hebbel/`) |

## Still open (each has a recommendation)

| # | Question | Recommendation | Blocks |
|---|---|---|---|
| Q4 | When will you create the free Groq account and key? | Before P1-07 and P1-09 start; until then the fixture judge is used | P1-07, P1-09 |
| Q5 | Seed days drafted by a free model and spot-checked by you (about 30 minutes, estimate)? | Yes | P1-09 |
| Q6 | Build all three renderers in Phase 1? | Yes, kept small | P1-12, P1-13 |
| Q7 | One scored attempt per prompt, up to three "no signal" retries? | Confirm | P1-08 |
| Q8 | Model-only answers capped at Emergent until reviewed? | Confirm | P1-06 |
| Q9 | Raw submissions kept 30 days, then counts only? | Confirm | P1-08 |
| Q10 | Reset at 00:00 UTC? | Confirm | P1-03, P1-08 |
