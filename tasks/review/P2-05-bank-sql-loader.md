---
id: P2-05
title: Bank SQL emitter for D1
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 35
---

## Goal

Nothing loads `content/bank/<day>.json` into the D1 `bank` table today, so the live Worker would have an empty bank. Add a command that turns the bank files into one SQL file the owner applies with `wrangler d1 execute --remote --file`. The file must be safe to apply twice. Builder: the content builder (Sonnet).

## Read first

- `CLAUDE.md`, `docs/architecture/tasks/README.md`, `playbook/go-live.md` (sections 2 and 4)
- `app/tools/content/src/bank.ts` (`buildBank`, `writeBank`), `app/tools/content/src/cli.ts`, `app/tools/content/src/paths.ts` (`dirs`, `writeJsonInside`), `app/tools/content/package.json`
- `app/api/migrations/0001_init.sql` (the `bank` table), `app/api/src/storage/d1.ts` (`createBank`), `docs/architecture/adr/005-data-and-cache.md` (revision 2026-11-29)
- `app/packages/contracts/src/` (`BankEntrySchema`)

## Allowed files

- `app/tools/content/src/bank-sql.ts` (new), `app/tools/content/src/bank-sql.test.ts` (new)
- `app/tools/content/src/cli.ts`
- `app/tools/content/package.json`
- `app/package.json` (one script line)

If another file is needed, stop and say so.

## Acceptance criteria

1. `bank-sql.ts` exports `renderBankSql(entries: BankEntry[])`, a pure function. Every entry is re-validated with `BankEntrySchema`; an invalid entry throws and nothing is written.
2. The output starts with a comment header (generated, do not edit, row count), then `DELETE FROM bank WHERE prompt_id IN (...)` for every prompt id present, then `INSERT OR REPLACE INTO bank (prompt_id, norm, kind, tier, matched_answer_id) VALUES ...` in batches of at most 50 rows per statement. It touches no other table. Order is deterministic (sorted by prompt id, then norm), so two runs on the same input are byte-identical.
3. Values are escaped: single quotes doubled, and any value containing a NUL, a newline, a semicolon outside a quoted string or a backslash is handled by quoting only (test with the hostile norm `o'brien; DROP TABLE bank;--` and one with a newline, and assert the statement count is exactly the expected count when the output is split on statement boundaries by a small test parser).
4. Mapping: outcome `scored` gives `kind = 'scored'`, `tier`, `matched_answer_id` (or `NULL` when the answer is valid but unlisted); outcome `no_signal` gives `kind = 'no_signal'` with `tier` and `matched_answer_id` both `NULL`. A unit test covers both, plus an entry with a `tier` outside the known tier ids (rejected).
5. `cli.ts` gets a `bank-sql` command: reads every `content/bank/*.json`, refuses to run when there are none (message names `content:bank`), and writes `content/bank/bank.sql` through the existing inside-the-repository writer. `package.json` (tool) gets `content:bank-sql`; `app/package.json` gets `"content:bank-sql": "npm run content:bank-sql -w @hebbel/tool-content"` next to the other content scripts.
6. A test round trip: build a bank from a fixture day with `buildBank`, render, and check the row count in the SQL equals the entry count and that no tier or answer id in the SQL is missing from the day.

## Checks

- `cd app && npm run ci`
- `cd app && npm run test -- tools/content` (amended by the queue session: the original line `npm run test -- app/tools/content` matches no test files because vitest filters are root-relative from app/, so it always fails; the builder ran the equivalent green and full CI green)

## Out of scope

- Applying the SQL (owner step, `playbook/go-live.md` section 4).
- Loading days, prompts or answers into D1 (v1 bundles them into the Worker).
- Changing the migration or the bank contract.
