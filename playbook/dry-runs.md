# Dry runs and the Phase 0 exit test

Status: in progress. This file records what was proven live, what is covered by tests only, and what is still to run. Nothing here is marked done unless it ran.

## Summary

| # | What must be proven | State | Evidence |
|---|---|---|---|
| 1 | Good run: a small real change goes through the whole cycle with no manual step | Proven inside the container, except the push, which needs a credential the container does not hold | Task P0-92 below. The first attempt (P0-91) found two rule gaps that were fixed |
| 2 | A failing test blocks CI | Proven | Run 2 below |
| 3 | A planted fake secret blocks the secret scan | Proven, and a gap was found and fixed | Run 3 below |
| 4 | An edit outside the repository is blocked by the guard | Proven | Run 4 below |
| 5 | A push to `main` is blocked by the guard | Proven | Run 5 below |
| 6 | A merge with a blocking review is refused | Partly proven | Run 6 below. A live `merge:dev` refusal is still to run |
| 7 | The kill switch halts a running agent and resumes when removed | To run | Steps below. It needs your terminal |
| 8 | `npm run metrics` reflects the runs | To run | After the good run |
| 9 | Owner reviews this file and signs off Phase 0 | To do | Sign-off section |

## Deviations from the task

- The throwaway task is `P0-91`, not `P0-DRY-*`. `task:start` accepts only ids that match `P<digits>-<2 or more digits>`, and finds the task file by that id. Run 6 also shows `merge:dev` rejects ids such as `P0-RV2` for the same reason.
- Runs 2 to 5 were done from a session with a restricted sandbox, so they did not use `git worktree` or a hands-off builder session. The good run needs both, so it is run by the owner.

## Run 2: a failing test blocks CI

A test that expects `1 + 1` to equal 3 was added under `app/packages/contracts/src/`. The chain `npm run lint && npm run typecheck && npx vitest run packages/contracts` was run, the same order as `npm run ci`.

- Biome and `tsc -b` passed.
- Vitest failed with `expected 2 to be 3` and the chain exited 1.
- Nothing after the test step ran: the secret scan, the audit and the recording of a passing CI result. A branch with no recorded pass makes `merge:dev` run CI again, so it cannot be merged on a stale pass.
- The file was removed afterwards.

Not run: the whole of `npm run ci` with the failing test in place. The unit tests for `merge:dev` also fail in the restricted sandbox for reasons unrelated to the test, so the full command was left for the container run.

## Run 3: a planted fake secret blocks the scan

A file holding a fake GitHub-style token (`ghp_` followed by 36 characters, not a real credential) was added at `app/tools/ci/`.

- As an untracked file, the scan passed. This was a gap. A builder who runs `npm run ci` before `git add` would not have been stopped on a brand-new file.
- Once the file was staged, the scan failed with exit 1 and named two rules (`github-token` and `generic-secret-assignment`). It printed the file and line, never the value.
- Fix: the scan now also covers untracked files that are not ignored. The same planted file was then caught without staging (exit 1), and the scan passed again once it was removed. A unit test for the new behaviour was added in `app/tools/ci/src/secret-scan.test.ts`. It needs `git init`, so it runs in the container, not in the restricted sandbox.
- Where the gap showed up: the merge gate runs on committed files, so it would still have caught a secret. The early warning to the builder is what was missing.

## Run 4: an edit outside the repository is blocked

`touch` on a file one folder above the repository was attempted. The guard hook refused it before it ran: "touch targets … which is outside the repository". The file was not created.

The guard also refused several other calls during Phase 0 without being asked: a `mkdir` that used `$TMPDIR`, which cannot be resolved to a path inside the repository, and a `sed -i` whose script was read as a path (a false positive, logged in the failure log).

## Run 5: a push to `main` is blocked

`git push --dry-run origin dev:main` was attempted. The guard refused it: "Pushing to main is not allowed. The owner merges to main." A plain push of the same commits to `main` was refused the same way earlier, and so was moving or deleting the `dev` and `main` branches. The owner made the one real push to `main` from their own terminal.

## Run 6: a merge with a blocking review is refused

- The review script's gate (`node tools/ops/review.mjs check P0-RV2`) refused a pair of reviews that held three blocking findings each. Both were written by real reviewer agents on a branch with planted problems. See `review-flow.md`.
- The `merge:dev` unit tests cover the refusal for a blocking review, a missing review, a stale commit and the other refusal paths. They pass in the container.
- `merge:dev` itself refused the ids `P0-RV1` to `P0-RV3`: they do not match the id pattern. That is why the live run below uses a valid id.

Live refusal on a real branch: on `task/P0-91` the reviewer blocked (the builder had committed `ops/audit/P0-91.md`, which is outside the allowed files) and the security reviewer passed. `combine` wrote `ops/reviews/P0-91.md` and `check` reported "merge:dev would refuse: reviewer: verdict is block, not pass; reviewer: 2 blocking finding(s)".

Still to run live: `npm run merge:dev P0-91` itself after the branch is fixed and re-reviewed (it must merge).

## To run: the good path (run 1)

Do this on a clean checkout at `dev`. Paste the output of each step to the assistant, which fills in the results here.

1. Terminal, from the repository root: `git checkout dev && cd app && npm run task:start P0-91`. Expect a new worktree `.worktrees/P0-91` on branch `task/P0-91`, the task moved to `tasks/doing/`, and an audit entry opened.
2. Start a fresh Claude Code session in the repository (agents loaded at session start have a shell only in a session that begins after their definitions exist). Pick Sonnet. Tell it to do task P0-91 using the `chore` agent: read the task file and do it, committing on `task/P0-91`.
3. When the builder stops, check that the Stop hook ran the task's Checks (`npm ci && npm run ci`).
4. `npm run task:finish P0-91`. Expect the task in `tasks/review/`.
5. Run both reviewers in a fresh session, following `review-flow.md`: `prepare`, the two agents, `combine`. Commit `ops/reviews/P0-91.md` on `dev`.
6. `npm run merge:dev P0-91`. Expect the merge into `dev`, the worktree and branch removed, and the audit entry completed.
7. `npm run metrics`. Expect the run to appear.

A manual step is anything beyond starting each session and running the commands above.

## To run: the kill switch (run 7)

Do this while the builder agent in step 2 above is working.

1. In another terminal at the repository root: `touch ops/STOP`.
2. The agent's next tool call must be refused with "Kill switch: ops/STOP exists, so every tool call is blocked".
3. `rm ops/STOP`. The agent must be able to continue.

The switch blocks every tool call, including a call to remove the file, so only a person can clear it.

## Good path, first attempt (run 1)

| Step | Result |
|---|---|
| `task:start P0-91` | Passed. Worktree and branch created, task moved to `doing/`, audit entry opened |
| Builder (the `chore` agent, which is defined as Haiku while the task says Sonnet) | Committed the right readme. Also committed its own copy of the audit entry |
| Task checks via `task:finish` (`npm ci && npm run ci`) | Passed on the Mac, and a CI pass was recorded for the head commit. The task moved to `review/` |
| Security reviewer | Passed, one non-blocking note (the known audit findings) |
| Reviewer | Blocked: the audit entry on the branch is outside the allowed files. It also blocked on a CI failure from its own sandbox run, which was wrong |
| `merge:dev` | Not run. The branch is not mergeable until the audit copy is removed and both reviews are repeated |

The attempt did what a dry run is for. It found a rule conflict that would have blocked every task (see the failure log) and a reviewer that judged CI from the wrong evidence. Both are fixed in the docs and prompts. Run 1 is repeated after the branch is fixed.

Other notes:

- The `chore` agent is Haiku, while the task file says Sonnet. Pick the agent whose model matches the task.
- The Stop hook looks for the task file under `tasks/doing/` in its own folder, and `task:start` moves it in the queue checkout, not in the worktree. Whether the hook ran the checks was not observed. Check it on the repeat run.

## Good path, hands-off repeat (run 1, task P0-92)

Run in one Claude Code session inside the dev container, on `dev`, by following a written prompt. The builder was `builder-scoring`, a Sonnet agent, matching the task's model.

| Step | Result |
|---|---|
| `task:start P0-92` | Passed. Worktree, branch and audit entry created |
| Builder | Passed. One file, `app/packages/scoring/README.md`, committed on `task/P0-92`. It did not commit the audit entry |
| `task:finish P0-92` | Passed. The task's Checks ran and a CI pass was recorded for the head commit |
| Reviewers | Both passed the head commit. Neither re-ran CI, and both used the recorded result |
| `combine` and `check` | Passed |
| Commit of the queue state and review on `dev` | Passed, after the container got a git identity |
| `merge:dev P0-92` | Passed. Merge commit `96c353d`, one file changed, the merge result appended to the audit entry. No worktree was left behind |
| Push of `dev` | Not possible from the container: no GitHub credential, by design. The owner's Mac session pushed it |
| `npm run metrics` | Passed. The generated file lists both dry runs. See the notes below the table |

What needed a person:

- The container had no git identity, so the first commit failed. The builder worked around it with a one-off author, and the session stopped and asked, as instructed. Fixed: the container now sets a separate "Hebbel agent" identity through environment variables.
- The push, as above. This is a design choice. Giving the container a credential means a token inside it, and ADR-015 says to keep that minimal. Until the owner decides, the owner's session pushes `dev`.

Metrics (`npm run metrics`, generated from three audit entries: P0-02, P0-91 and P0-92):

| Task | Status | Minutes | Interventions | Retries |
|---|---|---|---|---|
| P0-91 | review | 4 | 0 | 0 |
| P0-92 | review | 1 | 0 | 0 |

The average is 2.5 minutes over the two runs with a measured time. The file reflects the runs, with these gaps, which are follow-ups and not blockers for the exit:

- **Finished tasks stay in review.** `merge:dev` merges and appends the merge result, but it does not move the task from `tasks/review/` to `tasks/done/` or set the audit status to done. So the file shows "Tasks done: 0" for two merged tasks.
- **No agent or tokens.** Builders no longer write the audit entry (see the failure log), so `agent` stays "unassigned" and tokens stay empty. Fix: let `task:start` or `task:finish` record the agent and model, for example from arguments or from the commit author.
- **Things outside the tools are not counted.** The missing git identity and the missing push credential were real interventions, but the tools did not see them, so the file shows zero.

Tool-level counts from the audit entry: zero retries and zero interventions. The two items above are not counted there because they happened around the tools.

What the first attempt found, now fixed: see the failure log for the audit-entry conflict and the reviewer that judged CI from the wrong evidence. Running `merge:dev` from a checkout that is not on `dev` left a stale worktree holding `dev`. Running it from a checkout on `dev` did not.

## Findings from the dry runs

Gaps found while running are in `failure-log.md`.

## Sign-off

Phase 0 is signed off when rows 1, 7, 8 and 9 above are filled in and the owner agrees.

- Owner:
- Date:
