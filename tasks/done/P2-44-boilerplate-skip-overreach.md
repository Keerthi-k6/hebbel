---
id: P2-44
title: The boilerplate skip overreach fix: article bodies survive, and the fallback log collapses to one summary line
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-43]
turn_budget: 50
---

From the owner's fill run (relayed by the corp session, 2026-12-04). P2-42's boilerplate skip is broken in practice: the log floods with "boilerplate skip fell back on <url>: the page is all boilerplate" for nearly every Wikipedia page plus many docs sites (dart.dev, learn.microsoft.com, arxiv abs pages) — thousands of lines per run. The fallback is safe (the full text is searched) but it means the extractor treats ordinary article pages as all chrome, so the intended fix never happens.

## Goal

Ordinary article pages keep their body: the skip removes real chrome and only real chrome, and the fallback log is one summary line per verify run.

## Read first

- `app/tools/content/src/reader.ts` (stripBoilerplate — the P2-42 implementation: the tag-based removal, the whole-word chrome tokens in class/id/role, the nesting-aware close search, the all-boilerplate emptiness check)
- `app/tools/content/src/reader.test.ts` (the P2-42 tests)
- `app/tools/content/src/verify.ts` (the per-url fallback log line; the verdict cache keys)
- A real Wikipedia article's HTML shape (the likely cause: a wrapper element — body, a content container, or a skin/layout div — carries a class or id token like nav, menu, toc or sidebar, and the nesting-aware removal strips the whole article; check the Vector-2022 skin's body/div class names)

## Allowed files

- `app/tools/content/src/reader.ts`, `reader.test.ts`
- `app/tools/content/src/verify.ts`, `verify.test.ts` (the log collapse; the cache keys untouched)

## Acceptance criteria

- The overreach fixed: a real-Wikipedia-article-shaped HTML fixture (body and content containers carrying skin classes, a real nav block, a real TOC, and article prose) keeps the article body — only the nav and TOC elements are removed. The fix addresses the root cause (a chrome token on a wrapper/container element must not strip its whole subtree — for example: never remove body/html, never remove an element whose subtree holds most of the page's text, or scope the token match to elements that are themselves small/chrome-shaped), with the reasoning in a comment.
- Docs-site shapes: the dart.dev / learn.microsoft.com / arxiv-abs shapes (from the owner's log) survive too — add fixtures for at least one docs-site layout with a sidebar so the sidebar goes and the content stays.
- The log collapse: the per-url fallback line becomes one summary line per verify run (the count plus the first few URLs), not one line per page.
- The verdict-cache behaviour intact: unchanged excerpts never re-verify; a moved centring re-judges (the existing content-addressed keys, untouched).
- Tests: the Wikipedia fixture (article body survives, nav/TOC removed), the docs-site fixture, the all-boilerplate fallback still named (in the summary line), the no-boilerplate page byte-identical, the log collapse, and the cache test unchanged.
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Publishing or drafting any day, app/web, the P2-18 id, any model calls, any deploy.
