---
id: P0-12
title: Security audit toolkit
phase: 0
workstream: phase-0
model: sonnet
risk: medium
autonomy: L1
depends_on: [P0-11]
turn_budget: 50
---

## Goal

Set up the tools and the findings log for the security audits in ADR-015, all running inside the dev container.

## Read first

- `../adr/015-isolation-and-security-audit.md`, `../04-threat-model.md`

## Allowed files

- `.devcontainer/**` (add tools only), `app/tools/security/**` (new), `ops/security/` (new, with `TEMPLATE.md`), `app/package.json` (scripts only)

## Acceptance criteria

- `npm run audit:static` runs Semgrep with a rule set for TypeScript, web and secrets, inside the container.
- `npm run audit:dast -- <url>` runs the OWASP ZAP baseline scan against a local or staging URL, inside the container.
- `npm run audit:headers -- <url>` checks security headers and the content security policy.
- `npm run audit:licences` lists dependency licences and flags any not on an allowlist.
- Findings are written to `ops/security/<date>-<tool>.md` with severity, location, fix and status; the template explains the high-blocks-main rule.
- The tools are pinned to exact versions in the container image.

## Checks

- Each audit command runs once against the placeholder app and writes a findings file.

## Out of scope

- Fixing findings in code that does not exist yet.
