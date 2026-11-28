---
id: P0-07
title: Local CI, secret scan and merge script
phase: 0
workstream: phase-0
model: sonnet
risk: high
autonomy: L1
depends_on: [P0-02]
turn_budget: 70
---

## Goal

Complete `npm run ci` with the secret scan and dependency audit, and write the merge script that enforces the merge rule locally.

## Read first

- `../adr/010-phase-0-workflow.md` (task flow step 5), `../adr/011-tooling-and-tests.md`, `../04-threat-model.md` (T3, T8, T9)

## Allowed files

- `app/tools/ci/**` (new)
- `app/package.json` (scripts only)
- `ops/secret-scan-allowlist.txt` (new)
- `.github/workflows/ci.yml` (new)

## Acceptance criteria

- `secret-scan.mjs` scans tracked and staged files in the repository for common key formats (cloud keys, API tokens, private keys, `.dev.vars` content), honours the allowlist, and exits non-zero on a hit. Tests with planted fake secrets and known false positives.
- `ci` runs Biome, `tsc -b`, Vitest, the secret scan and `npm audit --omit=dev` (warning only in Phase 1).
- `npm run merge:dev <id>` merges `task/<id>` into `dev` with `--no-ff` only if: CI passed on the branch head (re-run or a recorded result for that commit), `ops/reviews/<id>.md` exists for both reviewers with `verdict: pass` and no blocking findings, the task's risk is low or medium, and the branch changed only allowed files. It refuses any target other than `dev`. It appends the result to the audit entry.
- After a successful merge, removes the task's worktree, deletes the local `task/<id>` branch and, if it was pushed, the remote branch.
- Creates the `dev` branch if missing.
- `.github/workflows/ci.yml` runs `npm ci && npm run ci` on pushes to `task/*` and `dev` and on pull requests. No AI steps, no secrets needed.
- Tests for every refusal path.

## Checks

- `cd app && npm run ci`, the script tests.

## Out of scope

- AI review in CI (not allowed: no paid AI in CI).
