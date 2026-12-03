---
id: P2-42
title: The excerpt extractor skips header/TOC/nav boilerplate when centring
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-41]
turn_budget: 40
---

From the corp session (2026-12-03), after the 12-08 prompt 6 analysis: the excerpt centring on the first mention lands in Wikipedia nav/TOC boilerplate, so the recheck sees navigation text instead of evidence. A general weakness worth fixing in the tooling.

## Goal

The excerpt centres on the first mention that is real content — header, TOC and navigation boilerplate is skipped when searching for the mention and when centring.

## Read first

- `app/tools/content/src/verify.ts` (findMention at line 123, the excerpt centring at lines 530/540, RECHECK_EXCERPT_CHARS, the verdict cache keyed by prompt id + answer id + the excerpt hash — an unchanged answer is never re-sent, a changed excerpt is re-judged)
- `app/tools/content/src/reader.ts` (the page fetching and text extraction — where boilerplate could be stripped earlier if that is the cleaner fix)
- `content/staging/reports/2026-12-08.json` (the real case: prompt 6's excerpts are nav/TOC boilerplate; private data, never publish outside the repo)

## Allowed files

- `app/tools/content/src/verify.ts`, `verify.test.ts`
- `app/tools/content/src/reader.ts`, `reader.test.ts` (if stripping at fetch time is the cleaner fix)

## Acceptance criteria

- The boilerplate skip: when finding the mention and centring the excerpt, header/TOC/nav boilerplate is skipped — a Wikipedia-style fixture with a nav block, a TOC, and real content below proves the excerpt centres on the real-content mention, not the first boilerplate hit. The skip is conservative: only clear boilerplate shapes (nav menus, TOC link lists, repeated site chrome), never judgement about content.
- The verdict cache keys stay intact: the cache remains keyed by prompt id + answer id + the excerpt hash (plus the prompt text) — an answer whose excerpt text does not change is never re-sent; an answer whose centring moves gets re-judged (the existing content-addressed behaviour). No cache-key structure change.
- Tests: the Wikipedia-style nav/TOC fixture (the mention in boilerplate is skipped, the real-content mention is found, the excerpt centred on it); a page with no boilerplate unchanged in behaviour; a page that is all boilerplate falls back to the current behaviour (named, not silent); the cache-key test proving an unchanged excerpt does not re-verify.
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing or drafting any day, app/web, the P2-18 id, any model calls, any deploy (tooling only).
