---
id: P1-64
title: Biome ignores the wrangler dev cache
phase: 1
workstream: core
model: sonnet
risk: low
autonomy: L1
depends_on: []
turn_budget: 20
---

From decision D-054 (answered "go"). A `wrangler dev` run keeps its cache and bundles in `app/api/.wrangler` (gitignored). Biome scans it because `files.includes` in `app/biome.json` does not exclude it, and on the Mac main checkout that broke `npm run ci` with 115 errors from generated middleware files.

## Goal

A running or stopped dev server can never break `npm run ci` in the main checkout.

## Read first

- `ops/decisions.md` (D-054)
- `app/biome.json`
- `ops/orchestrator-log.md` (the 2026-11-29 pre-queue CI entry)

## Allowed files

- `app/biome.json`

## Acceptance criteria

- `files.includes` in `app/biome.json` gains `!**/.wrangler` next to the other excludes. No other setting changes.
- The file has no tests; none are added.
- `npm run ci` passes in the main checkout with `app/api/.wrangler` present. Say in the final message how you checked.

## Checks

- `cd app && npm run ci`

## Out of scope

- Any other Biome rule, formatter or linter change, and any change to the dev scripts or the wrangler setup.
