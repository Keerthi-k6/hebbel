---
id: P1-119
title: The fixture day's six drifted sources refreshed
phase: 1
workstream: content
model: sonnet
risk: low
autonomy: L1
depends_on: [P1-115]
turn_budget: 40
---

From decision D-100 (item 2) and the P1-115 dry run: 6 of the fixture day's 84 sources drifted, so `content:verify --fixture` fails. The fixture is dev data, not live content.

## Goal

The six drifted sources are replaced with live pages that mention the answer, and `content:verify --fixture` passes, meeting P1-115's dry-run criterion.

## Read first

- `ops/decisions.md` (D-100), `ops/content-readiness.md` (the dry-run record and the six failures)
- `content/fixtures/day-fixture.json`
- `app/api/src/content/bundled.generated.ts` (the generated bundle only, under the D-063/D-066 standing permission: regenerated with the project's own content:build command after the fixture edit, never by hand — the CI test compares it against the fixture) (the six drifted sources: C — iso.org 403 bot block; MMLU — the arxiv abstract never says "MMLU"; DeepSeek and Tabnine — fetch failed; Command R and Codeium — the mention is gone, Codeium rebranded to Windsurf)
- `app/tools/content/src/` (the verify tooling, read only)

## Allowed files

- `content/fixtures/day-fixture.json`
- `app/api/src/content/bundled.generated.ts` (the generated bundle only, under the D-063/D-066 standing permission: regenerated with the project's own content:build command after the fixture edit, never by hand — the CI test compares it against the fixture)

## Acceptance criteria

- Each of the six drifted sources is replaced with a live, public page that genuinely mentions the answer (the same answer, a real source — never a fabricated or self-written page). Where the answer itself has rebranded (Codeium to Windsurf), prefer a source that mentions the original name (a historical mention is fine for a fixture).
- The other 78 sources are untouched.
- `npm run content:verify -w @hebbel/tool-content -- --fixture` passes (the P1-115 dry-run criterion met).
- The fixture stays dev data: no live content, no bank, nothing published.
- `npm run ci` passes.

## Checks

- `cd app && node -e "const{copySync,rmSync}=require('node:fs');copySync('../../content/fixtures/day-fixture.json','../../content/staging/days/2026-12-01.json')" && npm run content:verify -w @hebbel/tool-content -- --fixture; rm -rf ../../content/staging`
- `cd app && npm run ci`

## Out of scope

- The content tooling, the model swap (P2-00), any live content.
