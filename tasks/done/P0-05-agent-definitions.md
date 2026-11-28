---
id: P0-05
title: Project agent definitions
phase: 0
workstream: phase-0
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-03, P0-04]
turn_budget: 50
---

## Goal

Create the agent definitions in `.claude/agents/` from the roles table in ADR-010.

## Read first

- `../adr/010-phase-0-workflow.md` (roles), `CLAUDE.md`, `../04-threat-model.md` (T2, T8)
- Claude Code's subagent documentation (current version)

## Allowed files

- `.claude/agents/*.md` (new)

## Acceptance criteria

- One file each: `planner` (opus), `builder-core`, `builder-scoring`, `builder-api`, `builder-ui`, `builder-renderer`, `builder-content`, `builder-eval` (sonnet), `chore` (haiku), `reviewer` and `security-reviewer` (opus), `content-reader` (sonnet, restricted), `advisor` (opus, read-only), `seo-auditor` (sonnet, read-only).
- Advisor: project settings set Claude Code's built-in advisor to Opus for builder sessions where the account supports it (experimental; record in the audit entry whether it worked). Builder prompts also say when to consult the `advisor` subagent instead: two failed check runs, 70 percent of the turn budget used, or a contract question.
- Each pins its model and lists only the tools it needs. Builders cannot push. Reviewers are read-only except for writing `ops/reviews/`. `content-reader` has no shell access beyond fetching sources and may write only to `content/staging/`.
- Each prompt tells the agent to read its task file and `CLAUDE.md` first, to stay within allowed files, and to stop at L0 when a decision is missing.
- The reviewer prompt contains the review checklist: contract conformance, tests for failure paths, allowed files only, no secrets, copy style, and a verdict line `verdict: pass | block`.

## Checks

- Each file parses as valid frontmatter. A dry invocation of `chore` on a trivial docs link fix works.

## Out of scope

- The review flow plumbing (P0-08).
