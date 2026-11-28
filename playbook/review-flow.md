# Review flow

Every task branch gets two independent reviews before `npm run merge:dev` will merge it: the reviewer (task and contracts) and the security reviewer (secrets, injection, unsafe commands, dependencies). Each runs in a fresh context. The merge script reads one file, `ops/reviews/<id>.md`.

## The file

Format: [`ops/reviews/TEMPLATE.md`](../ops/reviews/TEMPLATE.md). One `## Review: <name>` section per reviewer, each with:

- `task`, `reviewer` (exactly `reviewer` or `security-reviewer`), `model`, `commit` (the branch head that was reviewed).
- Findings: one bullet each, `- [blocking] <file>:<line> <reason>` or `- [non-blocking] ...`. `- none` when there are none.
- `verdict: pass` or `verdict: block` as the last line. Block if any finding is blocking.

The merge script refuses when a section is missing, the verdict is not `pass`, any finding is tagged blocking, or `commit` is not the branch head. A review is stale as soon as the branch gets a new commit.

## Why two files become one

The agent definitions each write their own file (`<id>.md` and `<id>-security.md`), and the merge script wants a single file. The invocation prompt overrides the output path: each agent writes a part file, and a combine step checks the parts and joins them.

| Part | Written by | Path |
|---|---|---|
| reviewer | `reviewer` agent | `ops/reviews/<id>.reviewer.md` |
| security | `security-reviewer` agent | `ops/reviews/<id>.security.md` |
| combined | `review.mjs combine` | `ops/reviews/<id>.md` |

## Steps

Run from the checkout that runs the merge (normally `dev`), with the task branch `task/<id>` finished and CI recorded.

1. Prepare the prompts: `node tools/ops/review.mjs prepare <id>` from `app/` (add `--json` for a machine-readable list). It prints one prompt per agent, naming the branch, the exact head commit, the part file to write and the format.
2. Start each agent in a fresh context with its own prompt: the `reviewer` agent with the first, the `security-reviewer` agent with the second. In Claude Code, two Agent calls with `subagent_type` set to each name, one prompt each. Do not give one agent the other's output.
3. Combine: `node tools/ops/review.mjs combine <id>`. It refuses when a part is missing or empty, the verdict is neither `pass` nor `block`, a part names the wrong task, reviewer or commit, a finding has no file and line, a `pass` hides a blocking finding, or a stray `## ` heading could hide a finding from the merge parser. On success it writes `ops/reviews/<id>.md`, removes the part files, and says whether `merge:dev` would accept it. Exit code 1 means it would refuse (for example a `block` verdict).
4. Commit `ops/reviews/<id>.md` on `dev`. The merge script requires a clean working tree, so an uncommitted review file stops the merge.
5. Optional dry run of the review gate: `node tools/ops/review.mjs check <id>`. Then `npm run merge:dev <id>`.

If the branch moves after a review, run steps 1 to 4 again. A blocking finding is fixed on the branch, then the whole review is repeated against the new head.

## Can subagents run slash skills such as /code-review?

Unverified. What could and could not be determined:

- The `reviewer` and `security-reviewer` definitions list `tools: Read, Grep, Glob, Write, Bash`. Neither lists the `Skill` tool, and slash skills such as `/code-review` run through it, so as defined these agents have no route to a skill. This is an inference from the definitions, not a test.
- It was not tested: the session that built this flow could not start the reviewer agents, so no agent was asked to call `/code-review`. Whether a subagent that is given the `Skill` tool can use it, and whether user-invoked skills such as `/code-review` are available inside a subagent, is not established here.

Fallback, which needs no skill access: the reviewer works through its own checklist (contracts, failure-path tests, allowed files, secrets, copy style, acceptance criteria). The owner runs `/code-review` directly, in their own session, at these points:

- Before merging any medium-risk task.
- After a review that blocked and was fixed, on the new head.
- Before any L3 step the owner performs (merge to `main`, deploy).

The owner's `/code-review` output is not a part file and does not replace either review. If it finds a real problem, the owner fixes it on the branch and the review is repeated. To settle the question, the owner can add `Skill` to a throwaway agent's tools and ask it to run `/code-review`, then update this section.

## Trial run (28 November 2026)

Three throwaway branches exercised the flow with real reviewer and security-reviewer agents:

| Branch | What it held | Result |
|---|---|---|
| `task/P0-RV3` | One README sentence, nothing else | Both reviewers passed. `combine` wrote the single file and `merge:dev` would accept it |
| `task/P0-RV2` | The same sentence plus an out-of-scope deploy script with a hard-coded example key and an unchecked shell command | Both reviewers blocked, with three blocking findings each. `merge:dev` refuses it |
| `task/P0-RV1` | The same sentence plus its own queue file, which the task did not allow | The reviewer blocked on the extra file. The security reviewer passed |

What the trial showed:

- Reviewers add a plain summary paragraph after the findings. `combine` now accepts prose notes and refuses one that carries the blocking tag, because `merge:dev` counts any line with that tag.
- A task file must not be committed on the task branch. It lives in the queue on the checkout that runs the review.
- Agents started in a session that predates their definitions, or definitions with a `Bash(...)` entry under `disallowedTools`, have no shell. See the failure log.
- The reviewers did not run `npm run ci` (it writes files, and they may write only their review). Run CI on the branch separately before review.
- With no `dev` branch, reviewers diffed against where the branch splits from the current branch. The "allowed files" check is only trustworthy once `dev` exists and descends from the same base as the task branches.
- `/code-review` from a subagent is still untested.
