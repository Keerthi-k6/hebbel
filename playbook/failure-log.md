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

### 2026-11-28: Claude Code would not start in the container

- Date: 2026-11-28
- What went wrong: The project settings turn Claude Code's own Bash sandbox on and refuse to start without it. That is right on the Mac. On Linux the sandbox needs bubblewrap, socat and namespace rights that Docker does not grant, so Claude Code exited with no output in the container. A managed settings file meant to override it was ignored.
- How it was caught: A person started Claude Code in the container and it exited. A non-interactive run with the settings warnings filtered out showed the real message.
- Fix: A `claude` wrapper, first on the container's PATH, starts it with the sandbox off through the `--settings` flag. The container, the firewall, the non-root user, the guard hook and the permission rules are the isolation there.
- Follow-up: The same run showed that `Write(...)` permission rules are never matched (only `Edit(...)` rules are, and they cover writes), and that `Bash(git push * main:*)` never matches. Both are in `.claude/settings.json`, which the owner changes.

### 2026-11-28: the container had no git identity, and no way to push

- Date: 2026-11-28
- What went wrong: The first commit inside the container failed with "unable to auto-detect email address". A builder worked around it with a one-off author. Later, the push failed because the container holds no GitHub credential.
- How it was caught: The hands-off session stopped and reported both, as its prompt required.
- Fix: The container sets a separate git identity through environment variables, so the repo config shared with the Mac is untouched. The push stays with the owner until a decision is made about a scoped token in the container.

### 2026-11-28: `merge:dev` left a worktree holding `dev`

- Date: 2026-11-28
- What went wrong: Run from a checkout that was not on `dev`, `merge:dev` did the merge in the task's worktree, removed the task branch and left the worktree on `dev`. A later `git checkout dev` in the main checkout was refused.
- How it was caught: A person's checkout failed.
- Fix: Run `merge:dev` from a checkout on `dev`; the second dry run did, and left nothing behind. A person removed the leftover worktree once.
- Follow-up: Make `merge:dev` refuse to run unless the current branch is `dev`, with a test.

### 2026-11-29: the gallery merged with green CI and showed nothing in the browser

- Date: 2026-11-29
- What went wrong: The dev-only renderer gallery (P1-22) merged after passing CI and two reviews, but in the dev server the page showed only a heading. It loaded its React component through a hand-written dynamic import instead of an Astro island, so the React plugin's dev startup code was missing and the component threw "can't detect preamble". The interface components from P1-10 were also not shown on any page.
- How it was caught: The first real-browser check of the dev server, with the Chrome DevTools tools, a console check and a screenshot.
- Fix: Tasks P1-28 (use an Astro island, with a test that guards the cause) and P1-29 (a `/dev/ui` preview page).
- Follow-up: CI and the reviews cannot see dev-only runtime errors, because nothing opens a browser. For any task that adds a page, require a real-browser check of the dev server before the task counts as done. An end-to-end browser test (P1-16) will cover the built site, not the dev server.

### 2026-11-28: the guard hook read a sed script as a file path

- Date: 2026-11-28
- What went wrong: `sed -i -e '/pattern/d' file` was blocked as an edit outside the repository, because the script text after `-e` was read as a target path. It is a false positive that stops legitimate edits and may push agents toward worse workarounds.
- How it was caught: A person's session hit it while resolving a merge conflict.
- Fix: Not fixed. The hook is write-protected in agent sessions, so the owner changes it. The work was done with a different tool.
- Follow-up: Teach `.claude/hooks/guard.mjs` to skip the script argument of `sed -e`, `sed -f` and the first non-option argument of `sed`, and add a test to `app/tools/ci/hooks.test.mjs`.
