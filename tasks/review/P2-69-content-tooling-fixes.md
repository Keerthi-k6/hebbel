---
id: P2-69
title: Content tooling fixes: day numbers from the day id, the stem clash, a bigger topic pool
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: []
turn_budget: 40
---

Three small, related gaps in the content tools. Together they have kept the live beta dark since 2026-12-20. No contract change, no publish change.

## Goal

After this task a resumed fill or run batch numbers its days correctly on its own, a narrow topic is no longer rejected for containing a broader used topic's stem, and the topic pool supports 14 days again with headroom. The content pipeline can then stage and publish 2026-12-20 onwards without hand edits.

## Origin

- **Misnumbered days, 2026-12-16 to 12-18.** `fillRange` numbers days `i + 1` inside its own `--from/--days` window, so every resumed batch restarts at 1. 12-16..12-18 were published as 5, 6, 7 instead of 15, 16, 17 and fixed by hand in commit ce5df03. The queue has since stamped numbers by hand after publish (12-19 set to 18 by hand), which is fragile.
- **Stem clash, 2026-12-18 to 12-20.** The 12-20 prompt 4 redraft drew "early programming language" (`app/tools/content/src/topics.ts:386`) on every retry, and every model draft was rejected as "about 'programming language', which another prompt already uses". Four manual attempts failed on 2026-12-18 and the day has been stuck since.
- **Pool exhaustion, 2026-12-20 (now).** 12-20 is published in the tree but the CI commit is blocked: the "supports 14 days after skipping the topics of the staged and published days" test in `topics.test.ts` fails. After the used topics, too few unused ones are left for day 14 (it needs 7).

## Fixes (decided here, so the builder does not guess)

### 1. Day number from the day id

- Add one exported helper, `hebbelNumberOf(dayId)`, in `fill.ts`: whole days from 2026-12-01 to the day id. 2026-12-02 is #1, 2026-12-15 is #14, 2026-12-20 is #19, 2026-12-21 is #20. Anchor: the published day files in `content/days/` (12-02 is number 1; 12-20 carries 19).
- `fillRange` (`fill.ts:125-153`) uses it for every entry. `run.ts:468` builds its range through `fillRange`, so it inherits the fix; confirm no second numbering path exists (`fill.ts:629`, `run.ts:498-501`).
- **`--number k` keeps its meaning:** the k-th day of the `--from/--days` window (1-based, validated against `--days`). Only the stamped Hebbel number changes: the entry is `{ dayId: addDays(from, k - 1), number: hebbelNumberOf(thatDayId) }`. The flag help and the fill summary line (`fill.ts:555`, which prints ` --number ${result.number}` for the resume hint) must keep the resume hint correct: it prints the window position k, not the Hebbel number. If that needs a separate field on `FillDay` (for example `windowPosition`), add it.
- A day id before 2026-12-02 gives number below 1: throw `ContentError` naming the day, rather than stamping 0 or a negative.

### 2. Prefer the longest matching stem

- The clash is in the classification of the drafted prompt (`generate.ts:1332-1334`, `subjectOfPrompt` in `topics.ts:543`) and in `usedTopics` (`topics.ts:627-637`), which counts a topic used when any stem is a substring of any prompt text: "programming language" is inside "early programming language".
- Make classification prefer the longest (most specific) matching stem, as P2-41 already does for `subjectOfPrompt`, and apply the same rule in `usedTopics` so a text that matches a narrower topic's stem does not also mark the broader topic used by accident, and the reverse. When the drafted prompt's subject equals the assigned subject it is never a clash (the assigned subject is outside the used set by construction).
- Keep the existing exclusion: a prompt genuinely about "programming language" still maps to that topic and still clashes with a used "programming language".
- Real case to verify, in `topics.test.ts` or `generate.test.ts`: with 2026-12-20's used set, the assigned "early programming language" no longer clashes, and a drafted prompt such as "Name a programming language" does.

### 3. Extend the topic pool

- Append new curated entries to `TOPIC_POOL` (`topics.ts`, before the closing bracket at line 442), at the end of their category sections. Never reorder or renumber: the draw is seeded by the day id.
- Add at least 30 topics (an estimate, enough for the 98-topic draw plus headroom for the next two weeks). Each one follows the existing rules (D-114): a concrete subject, not a whole category; at least 20 well-known, distinct, citable answers; a category from the existing set; a `match` stem where the topic phrase varies.
- Pick subjects the game has not used. Before choosing, check `content/days/*.json` prompt texts, and check every new topic's stems against the existing pool: no new stem may be a substring or word-subset of an existing entry's stem, or the reverse (the clash in fix 2). Ideas to vet, not decisions: CPU architecture family, GPU vendor, web protocol, authentication standard, open source database, cloud region provider, JavaScript bundler, Python library, Linux distribution, text-to-image model family, programming language standard library, code review tool.
- The failing test pins `98` as the expected capacity (`topics.test.ts:269`, and `:249` for the 20-skip variant). That number is 14 days times 7 and does not depend on pool size, so keep it. The test passes once the pool has enough unused topics; do not lower the number.

## Read first

- `app/tools/content/src/fill.ts` (`fillRange`, `fillOneDay`'s `hebbelNumber` parameter, the run loop at 629-690)
- `app/tools/content/src/run.ts` (the range at 468 and `attemptDay` at 498-501)
- `app/tools/content/src/topics.ts` (`PoolTopic`, `TOPIC_POOL`, `subjectOfPrompt`, `usedTopics`, `usedSubjects`)
- `app/tools/content/src/topics.test.ts` (the 14-day tests at 235-270)
- `app/tools/content/src/generate.ts` (the post-draft subject check at 1325-1338, the redraft assignment)
- `docs/architecture/tasks/README.md` (task fields and rules)
- `tasks/done/P2-70-send-tap-keeps-keyboard.md` (the house format)
- `ops/orchestrator-log.md`, the entries for 2026-12-17 and 2026-12-18 (the incident history)

## Allowed files

- `app/tools/content/src/fill.ts`
- `app/tools/content/src/fill.test.ts`
- `app/tools/content/src/run.ts`
- `app/tools/content/src/run.test.ts`
- `app/tools/content/src/topics.ts`
- `app/tools/content/src/topics.test.ts`
- `app/tools/content/src/generate.ts`
- `app/tools/content/src/generate.test.ts`
- `tasks/todo/P2-69-content-tooling-fixes.md` (this file, as the queue moves it)

Nothing else. `publish.ts`, the contracts and `content/` are out of scope.

## Acceptance criteria

- **Numbers follow the day id.** `hebbelNumberOf("2026-12-02")` is 1, `"2026-12-15"` is 14, `"2026-12-20"` is 19, `"2026-12-21"` is 20. A test builds `fillRange("2026-12-21", 3)` and expects 20, 21, 22 (a window resuming mid-sequence continues the numbers, not 1, 2, 3).
- **Run inherits it.** A `run` test over a window starting mid-sequence passes the day-id-derived number into `attemptDay`.
- **`--number k` is explicit.** `fillRange("2026-12-18", 4, 3)` returns day 12-20 with Hebbel number 19, and the resume hint still reproduces the same single day. Existing out-of-range and bad-format failures (`--number` above `--days`, a bad `--from`) still throw.
- **Failure path.** A day id before 2026-12-02 throws a `ContentError` naming it.
- **Stem clash fixed on the real case.** With 2026-12-20's used subjects, the assigned "early programming language" is not rejected, and a drafted "Name a programming language" is. The existing `subjectOfPrompt` tests (`topics.test.ts:188-211`, `350-375`, `491-507`) stay green unchanged.
- **Pool capacity restored.** Both 14-day tests pass against the real published and staged days, with at least 14 unused topics to spare (an estimate; assert the spare count in the test if that is cheap). Every new topic has a category from the existing set, and a test proves no new stem collides with an existing one.
- Existing tests stay green; a test changes only where this task names it.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- content`
- `cd app && npm run ci`

## Stop condition

If the fix needs any file outside the allowed list, or any change to publish's content-hash rule, stop and say so. The same if a new topic cannot be found with 20 citable answers, or if the longest-stem rule breaks an existing `subjectOfPrompt` test that cannot be fixed inside the rule.

## Out of scope

- `publish.ts`, its content-hash rule and the number it stamps at publish.
- The contracts, `content/` data, the bank and the bundle.
- Renumbering or rewriting any published day.
- Reordering the pool or changing how the draw is seeded.
- Provider limits, the judge chain and the redraft model prompts.
