---
id: P2-23
title: Generate --top-up and --redraft-prompt, a fairer source check, and an honest days-to-redraft summary
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-22]
turn_budget: 70
---

From decision D-111, after P2-22's one-day trial on 2026-12-02. Valid answers per prompt came out 10, 16, 12, 13, 2, 6, 10 (12 needed; prompts 2, 3, 4 pass). The drops are mostly at the source stage: source_failed 23, source_missing_answer 29, recheck_failed 20. The minimum of 12 stays.

## Goal

A day reaches 12 valid answers per prompt without a full redraft: top up the thin prompts, redraft only the hopeless ones, and stop losing answers to a source check that looks at one page only.

## Read first

- `ops/decisions.md` (D-111 — the four-part fix; D-110/D-107/D-109 for the machinery it builds on)
- `content/staging/reports/2026-12-02.json` (the trial run's report — the per-prompt yields and drop reasons; private staging data, read for the diagnosis, never publish)
- `app/tools/content/src/generate.ts` (the two-stage flow, the topic pool draw, the repair loops, rangeFor)
- `app/tools/content/src/verify.ts` (the source check that emits source_failed and source_missing_answer, the excerpt building, the days-to-redraft summary)
- `app/tools/content/src/cli.ts` (the command flags)
- `app/tools/content/src/generate.test.ts`, `verify.test.ts` (the fake-provider patterns)

## Allowed files

- `app/tools/content/src/generate.ts`, `app/tools/content/src/generate.test.ts`
- `app/tools/content/src/verify.ts`, `app/tools/content/src/verify.test.ts`
- `app/tools/content/src/cli.ts`
- `app/tools/content/src/report.ts` (only if the summary printing lives there; extended by the queue session under the D-063/D-066 standing permission to cover the loadedPages field's parse and seal — the summary itself lives in verify.ts, but the report serialisation lives here, so the new field had to be added in both; old reports without the field fail the seal check and are treated as stale, which is the intended nudge to re-verify)

## Acceptance criteria

- `--top-up <day>`: for each prompt currently under 12 valid answers, one top-up call asks for `ceil(shortfall * 2.5)` more answers (a named estimate constant), avoiding every answer already drafted for that prompt (the avoid list in the request), and preferring answers on pages that loaded successfully for that prompt (name the loaded pages in the request). At most 2 top-up rounds per prompt; a prompt still under 12 after 2 rounds is reported, not silently accepted. The top-up respects the P2-21 truncation and repair machinery and the P2-15 pacing.
- `--redraft-prompt <day> <n>`: redrafts only prompt n of the day with a new subject drawn from the topic pool (the P2-22 draw, skipping used topics), keeping the other prompts' answers as they are. The owner uses this for prompts still under 6 valid after top-up.
- Fairer source check: before dropping an answer as source_missing_answer, look for it in the other pages that loaded for the same prompt (not just its own nominated page); an answer found on any loaded page for that prompt passes with its excerpt centred on the first match. source_failed stays for answers whose evidence exists on no loaded page. The excerpt centring is tested.
- Honest summary: when a day fails, the days-to-redraft line never says "none" — it prints each failing prompt with its valid count and the exact `--top-up` / `--redraft-prompt` commands to run, in copy the owner can paste.
- The minimum of 12 valid answers per prompt is not lowered anywhere.
- Fake-provider tests: the top-up request shape (shortfall x 2.5, the avoid list, the loaded pages named, one prompt per call); 2-round cap then a clear report; --redraft-prompt redrafts only the named prompt with a fresh subject; the source check finding an answer on a sibling page; the excerpt centred on the first match; the failing-day summary printing prompts and commands.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Changing either model or the caps, lowering the 12 minimum, publishing any day, the P2-18/P2-19 ids, any key handling, the API Worker.
