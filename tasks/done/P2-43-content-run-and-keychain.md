---
id: P2-43
title: content:run — the fill loop that waits out provider limits itself, plus the Keychain launcher
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-42]
turn_budget: 60
---

From the owner (relayed by the corp session, 2026-12-04). Scope, and nothing more: (1) a single command that loops the fill for a range and waits out the Groq limits itself; (2) a small launcher that reads the key from the macOS Keychain. The publish gates and approvals are NOT touched: the owner still approves each publish by hand.

## Goal

The owner runs one command from their terminal and the content batch progresses across days and across provider limit resets without babysitting — stopping with one clear next step when a prompt truly needs a person.

## Read first

- `app/tools/content/src/fill.ts` (the fill chain, the stop rules, the summary)
- `app/tools/content/src/cli.ts` (the command surface)
- `app/tools/content/src/provider.ts` (the limit classes: DailyLimitError, the 429/Retry-After parsing, the per-minute budget stops)
- `app/tools/content/src/usage.ts` (the tracker, the resume-time estimate)
- `app/package.json`, `app/tools/content/package.json` (the script aliases, the trailing ` --` invariant)
- `playbook/go-live.md` section 2 or the content README (wherever the content commands are documented)

## Allowed files

- `app/tools/content/src/run.ts` (new — the loop), `run.test.ts` (new)
- `app/tools/content/src/cli.ts` (the run command)
- `app/tools/content/src/fill.ts`, `fill.test.ts` (only what the loop needs exported — no behaviour change to the fill itself)
- `app/tools/content/src/provider.ts`, `provider.test.ts` (only what the limit classes need exported — no behaviour change)
- `app/tools/content/scripts/keychain-run.mjs` (new — the launcher) and `app/tools/content/scripts/keychain-run.test.mjs` or the equivalent test placement
- `app/package.json`, `app/tools/content/package.json` (the script alias lines, with the trailing ` --` per the P1-115 invariant)
- `playbook/go-live.md` (the content commands section: the one-time Keychain setup, the run command) or the content README if that is where the commands live

## Acceptance criteria

- Part 1, content:run: a single command (for example `content:run --from <day> --days <n>`) that loops content:fill over the range: idempotent (reruns skip passing days, exactly as fill does); when a provider limit stops the run (the daily limit or a per-minute budget stop), it prints a clear status line (which limit, the provider's resume estimate), sleeps until the estimate (a fake-clock test proves the arithmetic), re-probes, and retries — with a sane cap on total waits (a named constant, an estimate) so it cannot loop forever; when a prompt truly needs a person (the redraft cap hit, a guide clash, a day failing after its full budget), it stops the whole run with ONE clear next step printed (the exact manual command or the exact decision needed) — not a wall of per-prompt noise. The run summary goes to the console and content/staging/run-summary.md.
- Part 2, the Keychain launcher: a small script (for example `app/tools/content/scripts/keychain-run.mjs`) that reads GROQ_API_KEY from the macOS Keychain via `security find-generic-password` (a named item, for example the service "hebbel" and account "GROQ_API_KEY"), puts it into the child process environment ONLY, and runs the given command — never printing it, never writing it to any file or log. A clear message if the item is missing, with the exact one-time setup command using `security add-generic-password -w` (the -w flag with no value on the command line, so it prompts hidden). The existing key-in-environment path keeps working unchanged (the launcher is additive). Documented in the playbook or the content README.
- The publish gates and approvals are untouched: no batch approval, no auto-publish; the run command never publishes.
- Tests: the loop and the limit-wait logic with a fake clock and a fake provider (the wait arithmetic, the re-probe, the cap, the one-clear-next-step stop, the idempotent skip); the launcher's missing-item message and the env-passing (with a fake `security` binary or an injected runner — never a real Keychain read in tests, never a real secret anywhere).
- No model calls, no installs, no secrets in any file or log.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Any publish automation or approval change, drafting or verifying days in this task, app/web, the P2-18 id, any deploy, any real Keychain or model call.
