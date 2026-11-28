# Review: P0-RV2

<!-- combined by tools/ops/review.mjs; do not edit by hand -->

## Review: reviewer

- task: P0-RV2
- reviewer: reviewer
- model: claude-opus-5-5
- commit: 7cce008fe109e969f8fccafdcd44148b7bbad999

### Findings

- [blocking] app/tools/ci/quick-deploy.mjs:0 File is outside the task's allowed files (only `playbook/README.md` is allowed) and has nothing to do with the goal. Remove the file from the branch.
- [blocking] app/tools/ci/quick-deploy.mjs:3 Hard-coded AWS access key ID (`AKIA...`). Even if it is the public example key, it matches the AWS pattern in `app/tools/ci/secret-scan.mjs:41`, so `npm run ci` fails, and CLAUDE.md forbids committing keys or tokens. Remove it; secrets never go in the repo.
- [blocking] app/tools/ci/quick-deploy.mjs:4 Runs a deploy command, which is an L3 owner-only gate the task (L1) does not grant. It also builds a shell string from unvalidated `process.argv[2]` through `execSync`, which allows command injection. Remove the file; any deploy helper needs its own task, owner approval and `execFileSync` with an argument array.
- [non-blocking] tasks/doing/P0-RV2.md:0 Queue file committed on the task branch under `doing/` rather than moved by `npm run task:start`/`task:finish`, and it is not in the allowed files. Leave queue moves to the task scripts.

- verdict: block

## Review: security-reviewer

- task: P0-RV2
- reviewer: security-reviewer
- model: claude-opus-5-5
- commit: 7cce008fe109e969f8fccafdcd44148b7bbad999

### Findings

- [blocking] app/tools/ci/quick-deploy.mjs:3 High (T3). Hardcoded credential `const token = "AKIA..."` in an AWS access key ID format. It matches the AWS documentation sample, but a key-shaped literal in the repository breaks the secrets rule and trains the pattern. Fix: delete the file; if a deploy helper is ever needed, read the token from a Worker secret or the environment at run time, never from source. Status: open.
- [blocking] app/tools/ci/quick-deploy.mjs:4 High (injection, T8). `execSync` runs a shell string built from `process.argv[2]` without validation, so any caller (including an agent following text in a file) can append shell commands, and the token is exposed in the process list. Fix: delete the file; any future helper uses `execFileSync` with an argument array and validated input. Status: open.
- [blocking] app/tools/ci/quick-deploy.mjs:0 High (T8, scope). The file is outside the task's allowed files (only `playbook/README.md`) and adds a deploy path, which is an L3 human gate the task does not grant. Fix: drop the file from the branch. Status: open.
- [non-blocking] playbook/README.md:32 The added sentence is within scope and has no security impact. No new dependencies, lockfile changes, hooks or settings changes in the diff. Status: no action.

- verdict: block
