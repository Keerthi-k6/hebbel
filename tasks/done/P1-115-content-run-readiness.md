---
id: P1-115
title: Content run tooling check: the pipeline is ready for the owner's first real run
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L2
depends_on: []
turn_budget: 50
---

## Goal

The content pipeline (generate, verify, bank, publish) exists and is merged (P1-09, ADR-007). No real day has been generated yet, because the Groq key is an owner-only step (D-013, D-096). This task proves the pipeline is ready for the owner's first real run (runbook step 6): a fixture dry run end to end, every gate shown to fail closed, and the owner's exact steps documented. It generates no real content and publishes nothing.

## Read first

- `playbook/go-live.md` (step 6: the owner's content commands this task must verify)
- `ops/decisions.md`: D-013 (the content tools and the owner-run generate), D-096 (the content run comes before the first live day)
- `docs/architecture/adr/007-content-pipeline.md`
- `app/tools/content/src/cli.ts`, `app/tools/content/src/generate.ts`, `app/tools/content/src/verify.ts`, `app/tools/content/src/publish.ts`, `app/tools/content/src/bank.ts`, `app/tools/content/src/paths.ts`
- `content/fixtures/day-fixture.json` (the dry-run input), `app/api/scripts/build-content.mjs` (the bundling step)

## Allowed files

- `app/tools/content/src/**` (fixes only; the publish and verify gates do not change)
- `app/package.json` (the four content:* script aliases only, under the D-063/D-066 standing permission: append " --" so flags reach the CLI, per the builder's L0 question 1)
- `content/staging/**` (dry-run outputs only; deleted at the end of the task)
- `ops/content-readiness.md` (new)
- `playbook/go-live.md` (step 6 only, and only if a command or flag there is wrong)

## Acceptance criteria

- A fixture dry run works end to end as far as the gates allow: a copy of `content/fixtures/day-fixture.json` staged under `content/staging/days/` passes `npm run content:verify -- --fixture` and writes a verify report under `content/staging/reports/`.
- Every gate fails closed, with the exact message recorded in `ops/content-readiness.md`:
  - `content:generate` without `GROQ_API_KEY` writes nothing and exits non-zero.
  - `content:verify` without a key and without `--fixture` fails closed.
  - `content:publish` without `--approved-by` refuses (the L0 approval gate).
  - `content:publish` refuses a day whose verify report came from the fixture provider.
  - `content:publish` refuses a day that changed after verify.
  - `content:bank` without published days refuses.
- `ops/content-readiness.md` documents the owner's real-run steps and matches the runbook: export the key in the owner's shell, `npm run content:generate -- --from <yyyy-mm-dd> --days 14`, `npm run content:verify`, the spot-check (estimate: about 30 minutes for 14 days), `npm run content:publish <yyyy-mm-dd> --approved-by <owner name>` per approved day, `npm run content:bank`, `npm run content:build -w @hebbel/api` (the days are bundled into the Worker for go-live; D1 loading is out of scope).
- At least one failure-path test per stage exists and passes in `app/tools/content/src` (add the missing ones; the existing pipeline tests stay green).
- The dry-run files under `content/staging/` are deleted at the end of the task, so no fixture-verified day can be mistaken for a real one, and `ops/content-readiness.md` records exactly what was run and deleted.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Generating or verifying real days (needs the owner's Groq key, runbook step 6), publishing any day, the owner spot-check and approval.
- Changing the publish or verify gates, the 12-answer minimum, the 60-day duplicate window, or the frozen content contract.
- D1 content loading, the golden set (P1-116), the bank's weekly-review workflow.
