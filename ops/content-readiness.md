# Content run readiness (P1-115)

Record of the fixture dry run of the content pipeline (generate, verify, spot-check, publish, bank, build) and the owner's steps for the first real run (runbook step 6). Run on 2026-11-30 in the `task/P1-115` worktree. No real content was generated and nothing was published: the dry run stayed on `content/fixtures/day-fixture.json`, and every file it wrote under `content/staging/` was deleted at the end of the task (list below).

## Result

The pipeline's gates all fail closed, with the exact messages recorded below. Two blockers came out of the dry run; both sit in files this task may not edit, so they are handed back as questions:

1. The root `content:*` npm aliases swallowed flags (affects `--fixture`, `--from`/`--days` and `--approved-by`). Found in the dry run, fixed in this task: each alias now ends with ` --`, and `app/tools/content/src/alias.test.ts` fails if that is ever dropped.
2. The fixture day does not pass `content:verify --fixture`: six of its 84 sources have drifted since the fixture was written. Source refresh proposed below (with the owner; the fixture is outside this task's allowed files).

Until the fixture is refreshed, the dry run stops at "report written, day fails". The owner's runbook commands use the `-w @hebbel/tool-content --` form, which works with or without the alias fix (runbook step 6 keeps it as the documented form).

## Blocker 1 (fixed): the root aliases swallow flags (`app/package.json`)

The root aliases call the workspace script through a second `npm run`, and that second npm strips flags unless they follow its own `--`:

- `npm run content:verify -- --fixture` reaches the CLI as plain `verify`. The dry-run flag is lost and verify fails closed with the no-key message even when `--fixture` was intended.
- `npm run content:generate -- --from <yyyy-mm-dd> --days 14` loses both flags; once a key exists, generate would silently run with its defaults (from today, 14 days) instead of the requested dates.
- `npm run content:publish <yyyy-mm-dd> --approved-by <owner name>` loses `--approved-by`, so the L0 approval gate refuses every publish. The owner could never publish with the documented command.

Fix (applied in this task, after the coordinator approved `app/package.json` for exactly these four aliases): each alias ends with ` --`, for example `"content:publish": "npm run content:publish -w @hebbel/tool-content --"`. The trailing `--` makes the inner npm pass every following argument to the CLI. `app/tools/content/src/alias.test.ts` guards it two ways: it fails if an alias loses the trailing `--`, and it runs `npm run content:publish -- not-a-day --approved-by ci` end to end — with the flag forwarded the CLI says `not a valid day id`, with the old alias form it dies on `owner approval required` instead. The short forms (`npm run content:publish <yyyy-mm-dd> --approved-by <owner name>`) work again; the runbook keeps the `-w @hebbel/tool-content --` form as an equivalent that never depended on the fix.

## Blocker 2: the fixture day fails verify (needs `content/fixtures/day-fixture.json`)

`content:verify --fixture` on the staged copy of the fixture day wrote `content/staging/reports/2026-12-01.json` and failed the day: 6 dropped answers, 4 prompts left with 10 to 11 valid answers (12 needed). The report is real output of the pipeline; the failures are page drift, not tool bugs:

| Answer | Code | Cause |
|---|---|---|
| C | source_failed | `https://www.iso.org/standard/74528.html` answers HTTP 403 (bot block) |
| MMLU | source_missing_answer | `https://arxiv.org/abs/2009.03300` loads but the page never says "MMLU" |
| DeepSeek | source_failed | `https://www.deepseek.com` fetch failed |
| Command R | source_missing_answer | `https://cohere.com/command` loads but no "Command R" phrase on the page |
| Tabnine | source_failed | `https://www.tabnine.com` fetch failed |
| Codeium | source_missing_answer | `https://codeium.com` loads but no "codeium" mention (rebranded to Windsurf) |

Proposed fix (owner or planner call; the fixture is outside this task's allowed files): refresh those six source URLs in `content/fixtures/day-fixture.json` so the fixture day passes verify again, then rerun the dry run from this document. The task criterion "the staged copy passes `npm run content:verify -- --fixture`" stays unmet until then.

## Gate results (all fail closed)

Each command ran from `app/` in the worktree, with no `GROQ_API_KEY` in the environment. Exit codes are the CLI's.

| Gate | Command | Exit | Exact message |
|---|---|---|---|
| generate without a key | `npm run content:generate -- --from 2026-12-01 --days 2` | 1 | `No model key (GROQ_API_KEY) in the environment. Stopping before generating; nothing written. (Q4 is open.)` |
| generate writes nothing | same, file list of `content/staging/days/` before and after | - | unchanged: only the staged fixture copy was there |
| verify without a key, without `--fixture` | `npm run content:verify` | 1 | `No model key for the second-model check. Failing closed; use --fixture for a dry run.` |
| verify with nothing staged | `npm run content:verify` after the staging cleanup | 1 | `No staged days to verify (content/staging/days/ is empty). Failing on purpose.` |
| publish without approval | `npm run content:publish 2026-12-01` | 1 | `owner approval required: pass --approved-by <name> after the spot check` |
| publish of a fixture-verified day | publish with a sealed report whose provider is `fixture` | 1 | `verify report came from the fixture provider; rerun with a real second model` |
| publish of a day changed after verify | publish with a sealed report whose `contentHash` no longer matches the day | 1 | `day 2026-12-01 changed since verify; rerun content:verify` |
| bank with nothing published | `npm run content:bank` | 1 | `No published days to bank. Publish first (content:publish), then bank.` |

Notes on the two publish refusals that need a passing report to reach: the real verify run failed the fixture day (blocker 2), so its report cannot reach those gates. The probe staged sealed reports built with the pipeline's own `sealReport` to exercise them end to end; the same refusals are covered by unit tests in `app/tools/content/src/pipeline.test.ts` ("refuses a failed report, a fixture report, or an edited day"). Publish wrote nothing in any case: `content/days/` was never created.

## Dry run: what was run

In order, from `app/`:

1. Staged a copy: `content/fixtures/day-fixture.json` to `content/staging/days/2026-12-01.json`.
2. `npm run content:verify -w @hebbel/tool-content -- --fixture` (the root-alias form loses `--fixture`, blocker 1). The reader fetched the day's 84 source URLs in a child process with an empty environment; the report landed in `content/staging/reports/2026-12-01.json`; the day FAILED (blocker 2). Exit 1.
3. The six gate commands from the table above.
4. `npm run test -- tools/content`: 74 tests pass, including a failure-path test per stage (generate: no provider without a key; verify: unparsable recheck, source failures, 429 backoff exhaustion; publish: approval, fixture, edited-day and failed-report refusals; bank: refuses with nothing published, new in this task).
5. Deleted everything under `content/staging/` (below). `content/days/` and `content/bank/` were never created.

Deleted at the end of the task:

- `content/staging/days/2026-12-01.json` (the staged fixture copy)
- `content/staging/reports/2026-12-01.json` (verify report, plus the two probe reports)
- `content/staging/extracts/verify-*.json` (fetched source pages)
- `content/staging/verify-*.urls.json` (reader input lists)
- `content/staging/generate-gate.log`, `verify-nokey-gate.log`, `bank-gate.log`, `publish-noapproval-gate.log` (gate transcripts)
- `content/staging/probe.ts` (the sealed-report probe)

No fixture-verified day can be mistaken for a real one: nothing left the staging folder, and a fixture report is refused at publish by design.

## The owner's first real run (runbook step 6)

Run in the owner's own terminal. The Groq key is typed or exported by the owner only; it never enters the repository, a log, a commit or an agent context. Full context: `playbook/go-live.md` step 6, D-013, D-096, ADR-007.

1. Export the key in the owner's shell: `export GROQ_API_KEY=<the key>`. Never committed.
2. `cd app`
3. Generate 14 days: `npm run content:generate -w @hebbel/tool-content -- --from <yyyy-mm-dd> --days 14`. Drafts land in `content/staging/days/`.
4. Verify: `npm run content:verify`. Every source URL is fetched and a second model call re-checks each prompt; reports land in `content/staging/reports/`. A day passes only with zero issues.
5. Spot-check the staged days in `content/staging/days/` (estimate: about 30 minutes for 14 days). Answers, aliases, tiers and sources deserve a read; verify only checks sources and shape, not taste.
6. Publish each approved day: `npm run content:publish -w @hebbel/tool-content -- <yyyy-mm-dd> --approved-by <owner name>`. The approval name lands in the publish line for the audit entry. Without `--approved-by` nothing publishes.
7. Bank: `npm run content:bank`. Pre-scores every published day into `content/bank/`.
8. Bundle: `npm run content:build -w @hebbel/api`. The published days are bundled into the Worker for go-live (`CONTENT_SOURCE=bundled`); loading days into D1 is a later follow-up (ADR-005).

If a verify fails: fix or drop the day in staging and rerun step 4; publish refuses any day without a passing, current report. If the second model rate-limits, verify backs off on 429 automatically and gives up after four retries per prompt.
