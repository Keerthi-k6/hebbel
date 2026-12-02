---
id: P0-04
title: Guard hooks, permissions and kill switch
phase: 0
workstream: phase-0
model: sonnet
risk: high
autonomy: L1
depends_on: [P0-02]
turn_budget: 80
---

## Goal

Make the safety rules mechanical: a guard hook, formatting and stop hooks, a permission allowlist, cache environment variables and a kill switch, all under `.claude/`.

## Read first

- `../adr/010-phase-0-workflow.md` (enforcement section), `../adr/011-tooling-and-tests.md` (caches), `../04-threat-model.md` (T3, T8)
- Claude Code's hooks and settings documentation (current version)

## Allowed files

- `.claude/settings.json` (new)
- `.claude/hooks/**` (new)
- `app/tools/ci/hooks.test.mjs` or similar test file (new)

## Acceptance criteria

- `PreToolUse` guard blocks, with a clear message: file writes or edits whose resolved path is outside the repository; shell commands that `cd` or write outside the repository where detectable; `git push` while pushes are not allowed (a flag file `ops/ALLOW_PUSH`, absent by default); any push to `main`; force pushes; `git reset --hard`, `git rebase` or `git filter-*` on `dev` or `main`; reading `.dev.vars`, `.env*`, `*.pem`, `*.key`; and every tool call while `ops/STOP` exists.
- Pushes (Q2 answered yes): `task/*` and `dev` may be pushed to `origin`; any push to `main`, any force push and any push to another remote is blocked. The `ALLOW_PUSH` flag becomes unnecessary and is not created.
- Project settings turn on the Claude Code Bash sandbox (enabled, unsandboxed retries refused, fail if unavailable, network allowlist from ADR-015), and add permission deny rules for reading or editing outside the repository and for secret files, because the sandbox does not cover the Read, Edit and Write tools.
- The project does not rely on `--dangerously-skip-permissions`; the allowlist must make normal work prompt-free without it.
- `PostToolUse` formats edited files with Biome.
- `Stop` hook runs the active task's checks (read from `tasks/doing/*.md`) and blocks the stop on failure, at most the task's retry count.
- `settings.json` sets `env` for `npm_config_cache`, `PLAYWRIGHT_BROWSERS_PATH` and `WRANGLER_LOG_PATH` to paths inside `app/.cache/`, and a permission allowlist for routine commands (npm scripts, git status, diff, log, branch, worktree, commit on `task/*`).
- Tests prove each blocked action is blocked and each allowed action passes.
- Verified and written into the audit entry: the hooks fire when Claude Code is started from the repository root (`game/hebbel/`). If they do not, stop and report (L0).

## Checks

- `cd app && npm run ci` and the hook tests.

## Out of scope

- Agent definitions, merge script.
