---
id: P2-40
title: A mechanical tier re-derive for staged days, and redraft subject exclusions with a per-prompt cap
phase: 2
workstream: content
model: sonnet
risk: medium
autonomy: L1
depends_on: [P2-39]
turn_budget: 50
---

From the owner's second fill run (relayed by the corp session, 2026-12-03). Two problems: (1) the staged days 12-05..09 were drafted before P2-38, so their stored tiers are stale and the D-121 gate fails them (12-05 fails only on [tier_disagrees]: PHP stored baseline derives fine, TypeScript stored baseline derives fine, Go stored fine derives emergent) — a mechanical re-derive clears this with no model calls; (2) the redraft loop keeps choosing subjects already used by other prompts ("diagram tool" and "password manager" collide with 12-05 prompt 7's earlier "Name a diagramming tool"; 12-07 prompt 7 sits at 0 valid with subjects drifting each redraft without converging), burning calls without progress.

## Goal

Staged days pass the D-121 gate without a key, and redraft never re-offers a used subject and stops cleanly when a prompt cannot be saved.

## Read first

- `app/tools/content/src/rarity.ts` (deriveRarity, normaliseShares — the P2-38 rule)
- `app/tools/content/src/verify.ts` (rarityIssues, the tier_disagrees gate)
- `app/tools/content/src/generate.ts` (redraftPrompt, the redraft loop, drawTopics call sites)
- `app/tools/content/src/topics.ts` (drawTopics, usedTopics, the failed-subject list)
- `app/tools/content/src/fill.ts` (the redraft step and its caps)
- `content/staging/days/*.json` (the staged days to re-derive; private data, never publish outside the repo)

## Allowed files

- `app/tools/content/src/rarity.ts`, `rarity.test.ts`
- `app/tools/content/src/verify.ts`, `verify.test.ts`
- `app/tools/content/src/generate.ts`, `generate.test.ts`
- `app/tools/content/src/topics.ts`, `topics.test.ts`
- `app/tools/content/src/fill.ts`, `fill.test.ts`
- `app/tools/content/src/cli.ts` (a re-derive command if one is needed)
- `app/tools/content/src/publish.ts`, `publish.test.ts` (the rarity-gate call only, granted by the queue session under the D-063/D-066 standing permission: the live 12-03 republish shipped pre-P2-38 tiers because publishDay runs the report-currency and guide-clash checks but not the D-121 rarity gate — a staged day whose sealed report predates the gate can publish stale tiers; add the rarityIssues check to publishDay (both the fresh-publish and the update path) with a test, so a stale-tier day can never publish again)
- The staged day files under `content/staging/days/` (the mechanical re-derive output — tiers and normalised shares only, no answer or prompt text changes)
- `app/packages/scoring/src/score/score-answer.ts`, `score-answer.test.ts` (the bank hit path's capTier call only, granted by the queue session under the D-063/D-066 standing permission: the bank hit path at line 149 serves the bank's stored tier directly with no cap against the day's current tier — the cache path caps (line 110, "never above the stored tier") but the bank path does not, so a stale D1 bank entry overrides the day's current tier live (the observed +70/+20 on the rolled-back Worker); apply the same cap on the bank path — the served tier is the lower of the bank's stored tier and the matched answer's current tier — with a test proving a stale bank entry cannot lift a score above the day's current tier)
- `app/tools/content/src/pipeline.test.ts` (test-only changes, ratified by the queue session under the D-063/D-066 standing permission: (a) its "strips dropped answers on publish" fixture staged a day with unnormalised shares, which the granted publish gate now correctly refuses — the fixture re-derives the day before staging; (b) the per-day bank-cap test lives here because the scoring package's tsconfig has no node types, so score-answer.test.ts cannot read the published day files)

## Acceptance criteria

- Part 1, the mechanical re-derive: a non-model command (for example content:rederive-tiers, or a flag on an existing command) that loads each staged day, normalises its shares and re-derives its tiers through the P2-38 rule (the same deriveRarity path the drafting uses), and writes the staged day back — no model calls, no key, no prompt or answer text changes. Run it on the staged days 12-05..09 (and any other staged day the gate fails). After the run, the D-121 gate passes on every staged day (verify each; report the before/after tiers that moved). A test covers the re-derive on a fixture.
- Part 2, the redraft exclusions and cap: redraft never offers a subject already used by ANY prompt in the staged or published days — the used-subject set (usedTopics plus the subjects of every prompt in the staged and published days, plus the failed-subject list) is passed to the subject draw and to the redraft prompt as an exclusion list, and a duplicate subject is rejected before any model call is spent. The redraft loop per prompt is capped (a named constant): a prompt that still fails after its cap stops with a clear follow-up line (the prompt id, its valid count, and the exact manual command), instead of drifting through redrafts. Tests cover the exclusion (a used subject is never drawn, a duplicate is rejected before a call), and the cap with the clear stop.
- No model calls anywhere in this task; the owner reruns the fill after the merge.
- `npm run ci` passes.

## Checks

- `cd app && npm run test -- tools/content`
- `cd app && npm run ci`

## Out of scope

- Drafting or verifying new days (the owner's keyed runs), publishing any day, app/web, the P2-18 id, any model calls.
