---
id: P0-11
title: Dev container and isolation
phase: 0
workstream: phase-0
model: sonnet
risk: high
autonomy: L1
depends_on: [P0-02, P0-04]
turn_budget: 80
---

## Goal

Give the project a Docker dev container (the "virtual environment") so builds, tests, audits and hands-off agent runs affect nothing else on the Mac.

## Read first

- `../adr/015-isolation-and-security-audit.md`, `../adr/001-everything-in-game-folder.md`
- Claude Code's dev container documentation and Anthropic's reference container (current versions)

## Allowed files

- `.devcontainer/**` (new)
- `playbook/isolation.md` (new)
- `CLAUDE.md` (add a short "Where to run things" section)

## Acceptance criteria

- `.devcontainer/devcontainer.json` and its Dockerfile, based on Anthropic's reference container and the Claude Code Dev Container Feature, with Node 22, Git and the GitHub CLI.
- The repository is mounted; npm cache, Playwright browsers, Wrangler state and audit tools live in named volumes.
- An egress firewall allows only: the npm registry, GitHub, the Groq API, Cloudflare APIs and documentation sites. Everything else is refused and the refusal is visible in logs.
- Ports for the web app and the API are forwarded so the Mac's browser and the Chrome DevTools tools can reach them.
- Inside the container: `npm ci`, `npm run ci`, `npm run dev`, Playwright and the audit tools from P0-12 all work.
- Proof of isolation: a listing of new or changed files outside `game/` on the Mac, taken before and after a full container run, shows nothing from the project (record both listings' summary in `playbook/isolation.md`).
- Documented: how to start a hands-off session inside the container without `--dangerously-skip-permissions`, and the credential warning from the docs.

## Checks

- The acceptance runs above, recorded in the audit entry.

## Out of scope

- Production deployment.
