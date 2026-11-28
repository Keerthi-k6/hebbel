---
id: P1-16
title: End-to-end tests
phase: 1
workstream: eval
model: sonnet
risk: low
autonomy: L2
depends_on: [P1-14]
turn_budget: 60
---

## Goal

Automate full-round tests with Playwright against the local app and API with the fixture judge.

## Read first

- `../02-test-plan.md` (integration and end-to-end row), `../adr/011-tooling-and-tests.md`

## Allowed files

- `app/e2e/**` (new), `app/playwright.config.ts`, `app/package.json` (scripts only)

## Acceptance criteria

- Browsers installed into `app/.cache/ms-playwright` only.
- Scenarios: full round; a hallucination; a `no_signal` retry; a timeout; reload mid-round; challenge link; renderer fallback forced by disabling WebGL. Each runs at 390 by 844 and 1440 by 900.
- Basic accessibility smoke checks (labels, focus order) in the same run.
- Passes three times in a row locally.

## Checks

- `cd app && npm run test:e2e`

## Out of scope

- CI execution (local until Q1).
