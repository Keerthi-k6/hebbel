# Failure log

Record every failure, including near misses and ones caught by a person. Do not edit past entries to make them look better. If an entry turns out to be wrong, add a correction below it.

## How to use this log

- Add an entry the day the failure is found.
- Describe the effect on the work, not who was at fault.
- Say how it was caught: a hook, a check, CI, a reviewer, a person or a user.
- Say what changed so that it cannot happen the same way again.
- Keep entries free of private details. Run the [sanitisation checklist](sanitise-checklist.md) before sharing.

## Template

Copy this block for each entry.

```markdown
### YYYY-MM-DD: short title

- Date:
- What went wrong:
- How it was caught:
- Fix:
- Follow-up (optional):
```

## Entries

### 2026-11-28: subagents had no shell because of a deny pattern

- Date: 2026-11-28
- What went wrong: Eleven agent definitions listed `Bash` under `tools` and also put patterns such as `Bash(git push *)` under `disallowedTools`. Agents started from them had no Bash tool at all. Four reviewer runs stopped without a verdict.
- How it was caught: The reviewers reported it. Two throwaway probe agents then isolated the cause: one with plain `Bash` ran a command, one with a `Bash(...)` deny pattern had no shell.
- Fix: Removed the `Bash(...)` patterns from every definition. The git rules stay in each prompt, in the guard hook and in the project permission rules.
- Follow-up: Nothing now stops a reviewer from running `git commit` on a feature branch except its prompt. Consider a guard-hook rule.

### 2026-11-28: the Claude Code Feature overwrote the firewall script

- Date: 2026-11-28
- What went wrong: The dev container Feature installs its own `/usr/local/bin/init-firewall.sh` after the Dockerfile runs. It replaced ours, and its version stopped the container start on a host that no longer resolves.
- How it was caught: A person ran the container and read the trace, which showed rules and domains that were not in our script.
- Fix: Renamed our scripts with a project prefix so a Feature cannot shadow them.

### 2026-11-28: container setup stopped at a password prompt

- Date: 2026-11-28
- What went wrong: The post-create step ran `sudo chown`, but the sudo rule covered only the firewall script. A later step also ran `sudo` to install Playwright's system libraries.
- How it was caught: A person ran the container and saw the prompt.
- Fix: A root-owned script with no arguments fixes ownership, and sudo may run only that script and the firewall script. The Playwright step was removed until the project depends on it.

### 2026-11-28: tests passed on the Mac and failed in the container

- Date: 2026-11-28
- What went wrong: Four merge tests relied on a global git identity that a clean container does not have.
- How it was caught: A person ran CI inside the container.
- Fix: Each test repository now sets its own identity.
- Follow-up: Run CI in the container before calling a task done.

### 2026-11-28: build files were tracked in git, twice

- Date: 2026-11-28
- What went wrong: TypeScript build info files were committed with the scaffold. A later merge brought them back after they had been untracked.
- How it was caught: A builder agent reported it, then a status check after the merge.
- Fix: The files are ignored and untracked.
- Follow-up: Check `git ls-files` for generated files after merging branches that were cut from an older base.

### 2026-11-28: the secret scan skipped new files that were not added yet

- Date: 2026-11-28
- What went wrong: The scan read only tracked and staged files. A planted fake token in a brand-new, unstaged file passed `npm run ci`, so a builder would get no warning until after `git add`.
- How it was caught: The Phase 0 dry run planted a fake token on purpose.
- Fix: The scan now also reads untracked files that are not ignored, with a unit test. The merge gate was never exposed, because it runs on committed files.

### 2026-11-28: two copies of the audit entry, and a rule that blocked every task

- Date: 2026-11-28
- What went wrong: `CLAUDE.md` and the agent prompts told builders to write and commit `ops/audit/<id>.md` on the task branch. But `task:start`, `task:finish` and `merge:dev` read and write that file in the queue checkout, and no task lists it under allowed files. Every task would have had two copies of one file and a refused merge.
- How it was caught: The first real good-path dry run. The reviewer blocked the branch, correctly, because the file was outside the allowed files.
- Fix: The tools own the audit entry. `CLAUDE.md` and all agent prompts now say builders do not create or commit it, and report their notes in the final message. The reviewer checks that no copy is on the branch.

### 2026-11-28: a reviewer blocked on a CI failure that was only its sandbox

- Date: 2026-11-28
- What went wrong: The reviewer re-ran `npm run ci` in a restricted sandbox, where tests that run `git init` fail, and blocked the branch. A CI pass for the same commit was already recorded, from an unrestricted run.
- How it was caught: A person compared the review with the recorded CI result.
- Fix: The reviewer prompt now says to read the recorded result for the head commit and not to re-run CI in a restricted sandbox.

### 2026-11-28: the guard hook read a sed script as a file path

- Date: 2026-11-28
- What went wrong: `sed -i -e '/pattern/d' file` was blocked as an edit outside the repository, because the script text after `-e` was read as a target path. It is a false positive that stops legitimate edits and may push agents toward worse workarounds.
- How it was caught: A person's session hit it while resolving a merge conflict.
- Fix: Not fixed. The hook is write-protected in agent sessions, so the owner changes it. The work was done with a different tool.
- Follow-up: Teach `.claude/hooks/guard.mjs` to skip the script argument of `sed -e`, `sed -f` and the first non-option argument of `sed`, and add a test to `app/tools/ci/hooks.test.mjs`.
