---
id: P2-52
title: The eval tool compares chains: a --compare mode runs two or more judge chains over the same golden set and writes one side-by-side report
phase: 2
workstream: eval
model: sonnet
risk: low
autonomy: L1
depends_on: [P2-26]
turn_budget: 40
---

From `ops/phase-3-plan.md`, item 3: the judge chain takes a fallback list (P2-26, done), so comparing models is a config change plus eval runs. The owner names the candidates later; none are named here. What is missing is the harness: a compare mode that runs two or more chains over the same golden set and writes one side-by-side report, testable offline. The live comparison stays the owner's keyed run. The identical-chains refusal and offline testing are reconciled in the criteria: stub chains and a fixture smoke path, never a test-only exception.

## Goal

`npm run eval -- --compare <spec> --compare <spec>` runs every chain over the same golden set and writes one stamped report: a per-chain metrics section plus a comparison table, with nothing about a single-chain run changed.

## Read first

- `ops/phase-3-plan.md` (item 3, the origin)
- `app/tools/eval/src/cli.ts` (parseArgs, main, the 2200 ms Groq default, the preflight skip when fetch is injected, the stamped file name, insideRepo)
- `app/tools/eval/src/cli.test.ts` (the stub-fetch pattern the offline tests reuse, and the refusal tests)
- `app/tools/eval/src/chain-spec.ts` (parseChainSpec, buildProviders, chainLabel, preflightChain—reused as-is)
- `app/tools/eval/src/metrics.ts` (GATE, Metric, summarise—reused as-is)
- `app/tools/eval/src/report.ts` (renderReport, mark—the per-chain tables reuse this markup)
- `app/tools/eval/src/runner.ts` (runCases—reused as-is; the throttle placement and the injectable sleep and clock)
- `docs/architecture/adr/009-evaluation.md` (the gate and the working values)
- `tasks/done/P2-26-incremental-verify-and-usage-tracker.md` (the fallback list this builds on)

## Allowed files

- `app/tools/eval/src/cli.ts`, `app/tools/eval/src/cli.test.ts`
- `app/tools/eval/src/compare.ts` (new), `app/tools/eval/src/compare.test.ts` (new)
- `app/tools/eval/src/report.ts` (additive only: export an existing helper if the per-chain table is shared; renderReport's output and signature unchanged)

## Acceptance criteria

- CLI shape: `--compare` takes one full chain spec per occurrence, exactly the format `--chain` takes today, and repeats for each chain (for example `--compare groq:model-a,fixture --compare groq:model-b,fixture`). A code comment records why the list is not comma-joined: a spec may itself be a comma-separated fallback chain, so a comma between specs is ambiguous; one occurrence carries one spec.
- Refusals, each exit 2 with a message naming the offending spec and never the key: fewer than two occurrences; two identical chains (same parsed entries, judged by `chainLabel`, so `--compare fixture --compare fixture` and `--compare groq:m --compare groq:m` both stop); an invalid item, reusing the existing parse errors (unknown provider, a missing model, workersAi, empty); `--chain` together with `--compare` (mutually exclusive). With `--compare` given, `EVAL_JUDGE_CHAIN` is ignored.
- Single-chain runs stay byte-identical: with no `--compare`, today's `--chain`, `EVAL_JUDGE_CHAIN` and fixture fallbacks, report, logs and exit codes are unchanged, and the existing `cli.test.ts` tests pass unchanged.
- One golden set, loaded once: every chain runs the same cases through its own providers (the existing `parseChainSpec` and `buildProviders` per spec). `--golden`, `--out` and `--throttle-ms` keep today's meaning and the `insideRepo` checks.
- Preflight before any work: on a real run (no injected fetch) the union of groq models across all chains is preflighted once, before the first chain starts, so a retired model in the last chain costs no tokens. An injected fetch skips the preflight, exactly as today.
- Pacing: within a chain, today's rule unchanged (2200 ms default when the chain uses groq, else 0; an explicit `--throttle-ms` overrides). Between chains, a gap of the Groq default 2200 ms when any chain uses groq and no explicit `--throttle-ms` was given; the free-tier per-minute limit is about 30 requests (an estimate). An explicit `--throttle-ms` sets both, so the flag stays the single pace knob and `--throttle-ms 0` keeps tests fast. The gap uses an injectable sleep or clock, the runner's pattern, so a test proves it without waiting.
- Logs per chain, today's shape: chain index and label, case counts, the i/n progress lines, then the gate result per chain, then one compare line saying how many chains passed. Never the Groq key, a request body or an answer text.
- The report: one file per compare run in the `--out` directory, stamped like today (`<stamp>-compare.md`, the stamp from the compare start). A header (run time, golden set and case counts, prompt version, the throttle and the between-chain gap, the chain count, the working-values line from today's report); then one section per chain in command-line order: the label, the run facts (cases that reached the judge, infra failures, retried, tokens when reported) and today's metrics table with the same markup; a fixture-only chain carries today's fixture disclaimer. Case-level detail (disagreements, tag coverage, fixture notes) stays in the single-chain report, keeping the compare file a summary.
- The comparison table: one row per chain, one column per gate metric—all seven, latency p95 and cost included, their value when measured and n/a when not—each cell with the value and its pass/fail/n/a status, plus the chain's overall gate outcome; rows sorted with the passing chains first, then by label, stable sort.
- Exit codes: 0 when every chain passes, 1 when any fails, 2 for spec and usage errors, 3 unexpected—today's meanings.
- No changes to GATE, the metric formulas, `runner.ts` or `chain-spec.ts` parsing; `report.ts` changes, if any, are additive exports.
- Offline tests, no key and no network: the full path through two distinct stub chains (`--compare groq:stub-a --compare groq:stub-b --throttle-ms 0`, the `cli.test.ts` injected-fetch pattern, the stub replying per model so the rows differ) asserting one file, both sections, the sorted table, and that neither the key nor request text appears; the refusals and the mutual exclusion; the gap rule; and a zero-network smoke path of two distinct fixture specs (`--compare fixture --compare fixture,fixture`) that needs no key and no stub. No test-only exception to the identical-chains refusal: the stub tests exercise the real path around the product rule.

## Checks

- `cd app && npm run test -- tools/eval`
- `cd app && npm run ci`

## Out of scope

- Naming or choosing model candidates, and any live comparison run (the owner's keyed run, later).
- GATE values, metric formulas, the runner, chain-spec parsing, the api and production judge chains, the content tool's RECHECK_MODEL fallback list.
- Schedule or launchd work, any deploy, any content or golden-set change, new dependencies.
