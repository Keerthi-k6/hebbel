# Setup

This page describes each piece of the system and why it is there. The aim is that a reader can build an equivalent system without copying any private code.

## Principle

Everything lives inside the repository, so the method can be versioned, reviewed and copied. Nothing depends on a paid AI service in continuous integration (CI).

## Pieces

| Piece | What it is | Why it exists |
|---|---|---|
| Agent definitions | One file per role, each naming a model, the tools it may use and its instructions | Limits what each agent can do and makes roles repeatable |
| Task files | One file per unit of work, with a goal, files the agent may touch, acceptance criteria and checks | Keeps each change small and checkable, and gives a reviewer something to review against |
| Worktrees | One git worktree and branch per task | Lets several agents work at once without overwriting each other |
| Guard hook | A script that runs before every tool call and blocks risky actions | Enforces rules locally, because hosting plans may not enforce branch protection |
| Format hook | A script that formats each edited file | Removes style noise from reviews |
| Stop hook | A script that runs the task's checks before the agent may finish | Stops an agent declaring a task done while checks fail |
| Kill switch | A file that, when present, blocks every tool call | Gives a person one way to halt all agents at once |
| CI command | A single command that runs lint, type checks, tests, a secret scan and a dependency audit | Gives one pass-or-fail answer, locally and in CI |
| Reviewer roles | Separate agents with fresh context that review a branch and write a review file | Avoids the author marking its own work |
| Merge script | A script that merges only when CI passed and the reviews have no blocking findings | Turns the gates into code instead of habit |
| Audit trail | One record per task: agent, model, times, files changed, checks, verdicts, interventions and retries | Source of the [metrics](metrics.md) and of the failure analysis |

## Roles

- A planner writes plans and task files. It does not merge code.
- Builders edit only the files named in their task, run the checks and open a branch.
- A chore agent does mechanical edits such as renames and formatting.
- Reviewers read a branch against its task and write findings marked blocking or not.
- A restricted reader handles untrusted web text, with no access to secrets and no ability to push.

Match the model to the job. Use a smaller model for mechanical or routine work, and keep the strongest model for planning and review.

## Task flow

1. A task moves from "todo" to "doing" when an agent starts it, on its own branch and worktree.
2. The builder works only within the allowed files. The stop hook runs the checks before it can finish.
3. The CI command must pass.
4. The task moves to "review". Reviewers write their findings.
5. The merge script merges into the development branch only if CI passed, the reviews exist with no blocking findings, and the risk label is low or medium.
6. The task moves to "done" and the audit entry is closed.
7. Anything that touches the main branch, deploys, infrastructure, secrets, billing or data deletion is done by a person.

## Isolation

Run unattended agents inside a container, and do not use any flag that bypasses permission prompts. Keep secrets out of the container and out of the repository.

## Known limits

- Local enforcement can be bypassed by a person on purpose. For a one-person project that is acceptable if the bypass is logged.
- Review throughput depends on the review sessions that people run.
- Some agent features are experimental or limited to certain account types. Record in the [failure log](failure-log.md) whenever one behaves differently from its documentation.

See [autonomy.md](autonomy.md) for the levels and gates.
