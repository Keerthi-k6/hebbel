# ADR-010: The hands-off development system

Status: accepted on 28 November 2026. Refines Phase 0 in `../../11-build-phases.md`. The human gates are fixed by the owner.

## Context

The owner wants to experiment with agents that code, test, review and merge, while humans keep the risky gates, and to publish the method. Constraints: everything inside the repository, no paid AI in CI, no GitHub Actions until the repository root question (Q1) is settled, and a free private GitHub repository, which may not enforce branch protection.

## Decision

Roles (agent definitions in `.claude/agents/`):

| Agent | Model | Can |
|---|---|---|
| planner | Opus | Write plans, ADRs and task files. No code merges |
| builder-core, builder-scoring, builder-api, builder-ui, builder-renderer, builder-content, builder-eval | Sonnet | Edit files listed in their task, run checks, open a branch |
| chore | Haiku | Mechanical edits: renames, formatting, docs links |
| reviewer | Opus, fresh context | Review a branch against its task and the contracts, write a review file |
| security-reviewer | Opus, fresh context | Review for secrets, injection, unsafe commands, dependency risk |
| content-reader | Sonnet, restricted | Read untrusted web text for the content pipeline. No secrets, no push, no edits outside `content/staging/` |

Task flow:

1. A task file moves `tasks/todo/` to `tasks/doing/` when an agent starts it (`npm run task:start <id>`), on a branch named `task/<id>` in its own git worktree inside `.worktrees/` (gitignored).
2. The builder works only within the task's allowed files. Before it stops, the stop hook runs the task's checks.
3. `npm run ci` must pass: Biome, type check, unit tests, the secret scan and a dependency audit.
4. The task moves to `tasks/review/`. The reviewer and security reviewer each write `ops/reviews/<id>.md` with findings marked blocking or not, and a verdict.
5. `npm run merge:dev <id>` merges into `dev` only if CI passed on the branch head, both reviews exist with no blocking findings, and the task's risk label is low or medium. It refuses `main` outright.
6. The task moves to `tasks/done/` and the audit entry is closed.
7. Merges to `main`, deploys, infrastructure, secrets, billing and data deletion are L3: the owner does them.

Enforcement (because the GitHub plan may not enforce protection):

- A `PreToolUse` hook (`.claude/hooks/guard.mjs`) blocks: any file edit outside the repository; `git push` to `main`; force pushes; `git reset --hard` or history rewrites on `dev` or `main`; reading `.dev.vars`, `.env*` or other secret files; and every tool call when `ops/STOP` exists (the kill switch).
- A `PostToolUse` hook formats edited files with Biome.
- A `Stop` hook runs the active task's checks and refuses to end the turn on failure, up to the task's retry budget.
- `git push` of any kind is denied until the owner allows pushing to the private remote (Q2). Until then everything stays local.

Audit and metrics:

- `ops/audit/<id>.md` per task: agent, model, start and end time, files changed, checks run with results, review verdicts, human interventions, retries, estimated tokens.
- `npm run metrics` aggregates them into `playbook/metrics.md`: tasks done, time per task, interventions per task, escaped defects (found after merge), blocked bad changes.

Playbook:

- `playbook/` records the setup, the decisions, a failure log and the metrics for a public reader. A sanitisation checklist (no content, no secrets, no personal or employer data) runs before anything is published.

## Alternatives considered

- AI review in GitHub Actions: costs API tokens and needs the repository root change.
- Fully unattended merges to `main`: rejected by the owner.

## Consequences

- Reviews run in the owner's Claude Code sessions, so throughput depends on those sessions.
- Local enforcement can be bypassed by a human on purpose. That is acceptable for a one-person project, and it is logged.

## Verify (task P0-04 and P0-10)

- Hooks fire when Claude Code is started from the repository root.
- Subagents can or cannot invoke slash skills such as `/code-review`. If not, the reviewer follows the same checklist in its own prompt and the owner can run `/code-review` directly.
- Whether the GitHub plan enforces branch protection on a private repository.

## Revisions on 28 November 2026 (after the owner's answers)

These override the sections above where they differ.

- **Repository and CI.** The repository is `game/hebbel/` (ADR-001). GitHub Actions runs `npm run ci` (no AI) on pushes to `task/*` and `dev` and on pull requests. Local CI is still required before `merge:dev`.
- **Pushing (Q2: yes).** Agents may push `task/*` and `dev` branches to the private remote. Pushing `main` stays with the owner. The guard hook enforces both.
- **Branch protection (Q3: yes).** Local enforcement by hooks and the merge script is accepted.
- **Advisor.** Builder sessions run on Sonnet with Claude Code's built-in advisor set to Opus (`/advisor opus` or the `advisorModel` setting), so the builder can ask Opus at decision points, on repeated errors and before declaring a task done. The advisor is experimental, only works on some account types and bills at Opus rates. Where it is not available, the fallback is an `advisor` subagent pinned to Opus: a builder consults it when it hits a stop condition (two failed check runs, 70 percent of its turn budget used, or a contract question), and the advice is recorded in the audit entry.
- **Worktree cleanup.** `merge:dev` removes the task's worktree and deletes its local branch, and the remote branch if it was pushed. `npm run worktrees:prune` removes stale worktrees of abandoned or finished tasks, and the Stop hook warns when more than three worktrees exist.
- **Isolation.** Hands-off runs happen inside the dev container (ADR-015). No permission bypass flag.
- **New roles.** `advisor` (Opus, read-only, answers questions from builders) and `seo-auditor` (Sonnet, read-only, runs the SEO audit skill in later phases).
