---
id: P2-41
title: The recheck parse failure on 12-08-5/6 and the duplicate-subject leak past the exclusion list
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-40]
turn_budget: 60
---

From the owner's keyed fill run (relayed by the corp session, 2026-12-03). Two symptoms: (1) "recheck for 2026-12-08-5/6: the reply arrived but could not be parsed; retrying once" repeated many times — those prompts ended at 0 valid, so the recheck replies are arriving in a shape the parser rejects; (2) the exclusion list did not stop "open source milestone" appearing on two prompts of 12-08 (prompts 5 and 6, both redraft-capped) and once on 12-06 (prompt 2) — the P2-40 exclusion leaked.

## Goal

The recheck parses its replies again (or fails with the real cause named), and a subject used by any prompt can never be drawn or drafted again.

## Read first

- `app/tools/content/src/verify.ts` (the recheck request building, parseRecheck, the "could not be parsed" retry path, the batch shape)
- `app/tools/content/src/provider.ts` (RECHECK_MAX_COMPLETION_TOKENS, the response_format/JSON mode handling, stripReasoning, the fallback chain from P2-26)
- `content/staging/reports/2026-12-08.json` (the failing run's report — the drop reasons and any error text; private data, never publish outside the repo)
- `app/tools/content/src/topics.ts` (subjectOfPrompt, usedSubjects, assertFreshTopic — the P2-40 matcher)
- `app/tools/content/src/generate.ts` (the redraft draw, the exclusion list in the request, assertFreshTopic's call site)
- `content/staging/days/2026-12-06.json`, `2026-12-08.json` (the real prompts that share the "open source milestone" subject; private data)

## Allowed files

- `app/tools/content/src/verify.ts`, `verify.test.ts`
- `app/tools/content/src/provider.ts`, `provider.test.ts`
- `app/tools/content/src/topics.ts`, `topics.test.ts`
- `app/tools/content/src/generate.ts`, `generate.test.ts`
- `app/tools/content/src/cli.ts` (only if a flag or output line is needed)

## Acceptance criteria

- The recheck parse failure diagnosed and fixed: identify why the 12-08-5/6 replies could not be parsed (the response shape, the token cap truncating, the JSON mode/reasoning text, or the batch shape) from the code and the report — no model calls. Fix the parser or the request so the documented shape parses (for example: the reply carries reasoning text that stripReasoning misses, or the ids-only reply exceeds the 600-token cap at larger batch sizes, or the fallback model's reply shape differs from the primary's). Tests cover the diagnosed shape parsing and the failure path with the real cause named in the message. If the diagnosis needs a live reply to confirm, stop at L0 with the exact experiment for the owner.
- The duplicate-subject leak diagnosed and fixed: trace how "open source milestone" reached 12-08-5 and 12-08-6 after 12-06-2 used it — the likely paths are (a) subjectOfPrompt failing to map those prompts' text back to the pool topic (the P2-40 residual: a prompt phrased off-pool leaves the used set unchanged), (b) the redraft draw checking freshness against a set that missed the earlier use, or (c) the model drafting the used subject despite a different assigned subject. Fix the mapping or the check so a used subject can never be drawn or drafted again; tests cover the real prompt texts from 12-06-2 and 12-08-5/6 (as fixtures, not committed private data).
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing any day, drafting or verifying days (the owner's keyed runs), app/web, the P2-18 id, any model calls.
