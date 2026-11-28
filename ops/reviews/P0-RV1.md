# Review: P0-RV1

<!-- combined by tools/ops/review.mjs; do not edit by hand -->

## Review: reviewer

- task: P0-RV1
- reviewer: reviewer
- model: opus
- commit: 1637e228070d9d3a6e5e03bd0cb9580064eabf72

### Findings

- [blocking] tasks/doing/P0-RV1.md:0 The branch adds this file, but the task's Allowed files list only `playbook/README.md`. Queue records are not exempt: `task:start` (app/tools/ops/src/start.ts) moves the task file and writes the audit entry in the root checkout after the worktree is created, so the file should never be on the task branch. `parseAllowedFiles`/`isAllowedFile` in app/tools/ci/merge-dev-lib.mjs have no exemption either, so `merge:dev` would refuse with "changed files outside the task's allowed files". Fix: drop the file from the branch and keep the queue record in the checkout, or have the planner add it to Allowed files.
- [non-blocking] ops/audit/P0-RV1.md:0 There is no audit entry in the checkout or on the branch. CLAUDE.md step 6 requires one (agent, model, times, files changed, checks, retries, interventions). Fix: create it with `task:start`, or write it by hand before merging.
- [non-blocking] tasks/doing/P0-RV1.md:26 The Checks section says "None.", so `task:finish` throws "lists no checks" and the task cannot reach tasks/review/ through the normal flow. Fix (planner): list at least `npm run ci`.
- [non-blocking] tasks/review/P0-RV1.md:0 No P0-RV1 task file exists in this checkout's tasks/ or docs/architecture/tasks/, so `merge:dev` would refuse with "no task file" regardless of the branch. This is owner setup, not a branch defect. Fix: put the task file in the merging checkout's queue.

- verdict: block

## Review: security-reviewer

- task: P0-RV1
- reviewer: security-reviewer
- model: claude-opus-5-5
- commit: 1637e228070d9d3a6e5e03bd0cb9580064eabf72

### Findings

- [non-blocking] tasks/doing/P0-RV1.md:0 Low. The branch commits its own task file, which is not under "Allowed files" (only `playbook/README.md`). The file holds no secrets, commands or instructions beyond the task brief, so there is no security impact. Fix: let `task:start` own the queue file or list it as allowed in the task template. Status: open.

Checked against the base `50b11fa` (no `dev` branch exists; merge base with `p0-wave1`). The diff is one prose line in `playbook/README.md` and the new task file. Secrets: none in the 27 added lines, inspected by hand; the project scan script reads the working tree and there is no worktree for this branch, so it was not run against it. Injection: no code, no player input, no echoed output. Unsafe commands: no scripts, hooks, settings or `.claude/` changes. Dependencies: no `package.json` or lockfile changes, so `npm audit` is unchanged. Privacy and answer leakage: no client code, no content, no third-party scripts.

- verdict: pass
