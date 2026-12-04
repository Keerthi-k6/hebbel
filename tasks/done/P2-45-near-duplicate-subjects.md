---
id: P2-45
title: Near-duplicate subjects map to one subject: machine learning framework, ML libraries and deep learning library are one topic
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-44]
turn_budget: 40
---

From the owner's note (relayed by the corp session, 2026-12-04): 12-06 prompt 6 ("Name a machine learning framework": TensorFlow, PyTorch) is a near-repeat of the published 12-03 prompt 2 ("Name a machine learning library": PyTorch, TensorFlow), and 12-08 prompt 2 ("deep learning library") is a third. The subject exclusion must map these to one subject so a near-duplicate prompt cannot be drawn or drafted across days.

## Goal

Prompts asking for the same kind of thing map to the same subject, so the used-subject exclusion catches near-duplicates, not just exact stem matches.

## Read first

- `app/tools/content/src/topics.ts` (subjectOfPrompt — the P2-41 specificity-first matcher; the pool's stems; usedSubjects)
- `content/staging/days/*.json` and `content/days/*.json` (the real near-duplicate cases; private data, never publish outside the repo)
- `app/tools/content/src/topics.test.ts` (the P2-41 mapping tests)

## Allowed files

- `app/tools/content/src/topics.ts`, `topics.test.ts`
- `app/tools/content/src/generate.ts`, `generate.test.ts` (only if the exclusion wiring needs it)

## Acceptance criteria

- Near-duplicate mapping: the three real cases map to one subject — "machine learning framework", "machine learning library" and "deep learning library" (and the obvious siblings: ML framework, ML library, deep learning framework) all resolve to the same pool subject (for example the existing "machine learning framework" topic, or a canonical alias structure). The mechanism is the owner's to choose between: (a) broaden the pool stems with synonym groups (a topic may carry several stems, all mapping to it), or (b) a synonym/alias table the matcher consults before the pool stems — pick the simpler, say which in the final message.
- The exclusion catches them: a used near-duplicate subject is never drawn or drafted (the existing usedSubjects and assertFreshTopic paths, now fed by the unified mapping). Tests cover the three real prompt texts as fixtures mapping to one subject, and the exclusion rejecting a near-duplicate draw.
- No regression: the existing P2-41 mapping tests (the specificity-first preference, the unknown-subject contract, the milestone cases) keep passing.
- No model calls anywhere in this task.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Redrafting any staged day (the owner's keyed runs), publishing, app/web, the P2-18 id, any model calls, any deploy.
