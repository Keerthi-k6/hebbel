# ADR-007: Content pipeline

Status: accepted on 28 November 2026. Phase 1 builds version 0; Phase 3 schedules it.

## Context

The owner wants daily content without writing prompts by hand, but a wrong answer goes out under their name. Players must not be able to read answers in advance. Untrusted web text can carry prompt injection.

## Decision

Four stages, each a command in `app/tools/content/`, each writing files that are validated against the content schema:

1. `generate`: drafts the next days from topic seeds (evergreen AI and software subjects) plus supplied recent articles or release notes. Output: prompts, accepted answers with aliases, draft tiers, an estimated share per answer, and at least one source URL per answer.
2. `verify`: fetches every source URL and checks it loads and mentions the answer; a second model call with a different prompt re-checks each answer against its source; rejects duplicates, near-duplicates of the last 60 days, prompts with fewer than 12 valid answers (working value), and sensitive topics.
3. `bank`: pre-scores a few hundred likely answers per prompt (typos, aliases, near-misses, common wrong answers) so most live answers never reach the judge.
4. `publish`: a day publishes only if every check passed; otherwise it is quarantined and an archived safe day is replayed. In Phase 1 publishing is an L0 step: the owner spot-checks and approves.

Where it runs:

- Phases 1 and 2: on the owner's machine as npm scripts, with a free provider key. This is ordinary scripting, not local models.
- Phase 3: a scheduled job (for example a Cloudflare Cron Trigger) writes to a staging area. The automated publish gate decides.

Safety:

- The stage that reads web text runs in a restricted profile: no repository write access, no deploy rights, no secrets beyond its own read-only model key, network limited to fetching sources. Its output is data that the next stage validates; it is never executed or followed as instructions.
- Content files stay private. They are never copied into the public playbook, and the web bundle never contains answers.

## Alternatives considered

- Hand-written content: does not scale and the owner asked for automation.
- Publishing straight from the generator: one bad model output becomes a public mistake.

## Consequences

- Version 0 in Phase 1 produces 14 days that the owner spot-checks (about 30 minutes, estimate).
- The 60-day duplicate window and the 12-answer minimum need tuning with real days.

## Verify

- Free-tier limits are enough for one generation and verification run per week (estimate: well under the daily token allowance).
