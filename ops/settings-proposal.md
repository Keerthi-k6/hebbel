# Proposed changes to `.claude/settings.json` and the guard hook

For the owner to apply. Agent sessions cannot edit these files, by design. Nothing here has been applied.

## Why

1. An unattended run stops at any command that is not on the allowlist. The orchestrator in `playbook/orchestrator.md` uses a few commands that are not yet allowed.
2. A newer Claude Code checks the file and warns that some rules never match.

## Add to `permissions.allow`

- `Bash(node tools/ops/review.mjs *)`
- `Bash(git mv *)`
- `Bash(git add *)` and `Bash(git commit *)` are already allowed.
- `Bash(git push origin dev)`: push `dev` only. The existing `Bash(git push origin *)` is broader than this needs, and the `main` pushes stay blocked by the deny rules and the hook.
- `Bash(npm run merge:dev *)`, `Bash(npm run task:start *)`, `Bash(npm run task:finish *)`, `Bash(npm run metrics)`: already covered by `Bash(npm run *)`, listed for clarity.

## Remove or fix

- Remove every `Write(...)` entry in `allow` and `deny`. Claude Code matches only `Edit(...)` rules for file edits, and an `Edit` rule covers all file-editing tools. Each `Write(...)` entry already has an `Edit(...)` twin, so nothing is lost.
- Change `Bash(git push * main:*)` to `Bash(git push * main*)`. The first form mixes `*` with the `:*` prefix syntax and never matches.

## Guard hook (`.claude/hooks/guard.mjs`)

- Do not read the script text of `sed -e`, `sed -f` or the first non-option argument of `sed` as a path. Today `sed -i -e '/x/d' file` is blocked as an edit outside the repository. Add a test to `app/tools/ci/hooks.test.mjs`.
- Optional: block `git commit` and `git merge` on `main`, so a session cannot move `main` by committing on it.

## Also worth doing on GitHub

Turn on branch protection for `main` (Settings, Branches): require a pull request and block force pushes. If the container ever gets a push token, this stops it from reaching `main` even if a guard rule is bypassed.
