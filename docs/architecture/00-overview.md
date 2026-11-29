# Architecture overview

Status: draft for the owner's review, written on 28 November 2026 by the planning model from `../12-architecture-brief.md`. Every estimate is labelled as one. Free-tier limits and prices come from third-party reports and must be checked on each provider's own page before anyone relies on them.

## Ground rules for this plan

- Everything lives inside the repository. Nothing in this plan creates or edits files outside it (ADR-001).
- Cache first, model last. The cheapest correct answer wins.
- The server scores. The client draws. The server never sends answer lists to the browser, and it never needs the network's weights.
- 0 US dollars at launch scale, no payment method attached (see `03-cost-model.md`).

## The system in one picture

```mermaid
flowchart LR
  subgraph Browser["Player's browser"]
    UI["Web app<br/>Astro pages, React island: HUD, prompt card, input, cards"]
    Core["Game core<br/>round, timer, network maths, state"]
    R["Scene renderer<br/>canvas 2D + one WebGL pass"]
    LS[("localStorage<br/>player state")]
    UI --- Core --- R
    Core --- LS
  end
  subgraph Edge["API (Cloudflare Worker)"]
    API["HTTP routes<br/>validate, rate-limit, lock"]
    S["Scoring<br/>normalise, match, cache, bank, judge chain, policy"]
    API --> S
  end
  DB[("D1<br/>counts, score cache, submissions, reports")]
  C[("Day content<br/>content/, private")]
  G["Groq free tier"]
  WA["Workers AI free tier"]
  UI -- "GET day, POST answer" --> API
  S --> DB
  API --> C
  S -. "unknown answers only" .-> G
  S -. "fallback" .-> WA
  Tools["Content tools and eval<br/>owner's machine (Phases 1-2)"] --> C
```

## What happens on one answer

1. The client sends `POST /api/v1/answer` with the day, the prompt, the raw answer, an anonymous session id and the attempt number.
2. The API validates the request, applies the rate limit, and checks that this session has not already scored this prompt.
3. Scoring runs the chain from ADR-006: normalise, exact or alias match, fuzzy match, score cache, the day's answer bank, the first judge (Groq), the second judge (Workers AI), then the policy layer.
4. A confident result is stored (submission and count) and returned as `scored`. A doubtful one returns `no_signal`, and the player may try again.
5. The client turns the tier into a training step: game core plans the route, updates weights and loss, and the renderer plays route, then signal, then backward pass, then the result card.

## Where state lives

| State | Where | Why |
|---|---|---|
| Today's prompts (no answers) | API, cached at the edge | Same for everyone |
| Accepted answers, aliases, tiers, sources, bank | Server only (bundled into the Worker in Phase 1, D1 from Phase 2) | Players must not see them before answering |
| Answer counts, score cache, raw submissions, reports | D1 | Rarity, consistency, review |
| Network, loss, epoch, total size, streak, settings | The player's localStorage | No accounts in version one |
| Secrets (model keys) | Worker secrets, or a gitignored `.dev.vars` inside `app/api/` locally | Never in the repo, never in the browser, never in an agent's context |

## Folder layout (repository root `game/hebbel/`)

```
game/hebbel/
  README.md
  docs/                planning docs 01-12, architecture/ (this plan), demo/
  app/                 npm workspace (Phase 0 creates it)
    web/               Astro site with the React game island
    api/               Cloudflare Worker (Hono)
    packages/
      contracts/       schemas and types (frozen first)
      game-core/       round, timer, network maths, state, share
      scoring/         normalise, match, judge chain, policy
      renderers/       canvas/
    tools/             eval/, content/, ci/
  content/             days/, bank/, golden/  (private, never published)
  tasks/               todo/, doing/, review/, done/
  ops/                 audit/, reviews/, STOP (kill switch, gitignored)
  playbook/            the publishable account of the hands-off method
  .claude/             agents/, hooks/, skills/, settings.json
  .devcontainer/       the isolated build environment
  .github/workflows/   CI: tests and linting, no AI
  CLAUDE.md
  assets/ tools/       art and the scripts that generate it
```

## Environments

- Local (Phases 0 and 1): `wrangler dev` runs the Worker with local D1, `vite` serves the app. No cloud account needed. The live judge needs a free Groq key; without one the fixture judge is used.
- Preview and production (Phase 2): Cloudflare, behind access protection until launch.

## Decisions

| ADR | Decision |
|---|---|
| [001](adr/001-everything-in-game-folder.md) | The repository lives at `game/hebbel/`; docs under `docs/` |
| [002](adr/002-frontend-stack.md) | Astro, React, Tailwind CSS v4, Motion |
| [003](adr/003-rendering-abstraction.md) | One `SceneRenderer` interface, one renderer: plain canvas 2D plus one WebGL shader pass (three dropped in D-030, pixi in D-040) |
| [004](adr/004-api-and-hosting.md) | Cloudflare Worker with Hono, static assets on Cloudflare |
| [005](adr/005-data-and-cache.md) | D1 for counts, cache and submissions; content bundled server-side in Phase 1 |
| [006](adr/006-judge-chain.md) | Free-first judge chain behind one provider interface |
| [007](adr/007-content-pipeline.md) | Generate, verify, bank, publish; private content |
| [008](adr/008-player-state.md) | Tier history is the source of truth; weights are derived |
| [009](adr/009-evaluation.md) | Golden set, local runner, release gates |
| [010](adr/010-phase-0-workflow.md) | Hands-off development system inside the repository |
| [011](adr/011-tooling-and-tests.md) | npm workspaces, strict TypeScript, Biome, Vitest, Playwright, caches inside the repository |
| [012](adr/012-privacy-anti-cheat-abuse.md) | Minimal data, one scored attempt, no answers to the client |
| [013](adr/013-accounts-friends-community.md) | Play without login; optional sign-in to save progress and join friend leagues; community stats, personal network |
| [014](adr/014-seo.md) | Static pages, archive of closed days, structured data, share preview images |
| [015](adr/015-isolation-and-security-audit.md) | Dev container plus sandbox; security audits at every stage |

## Other documents

- Contracts (drafts to freeze in task P1-01): [`contracts/`](contracts/)
- Order of work: [`01-dependency-graph.md`](01-dependency-graph.md)
- Tests and definitions of done: [`02-test-plan.md`](02-test-plan.md)
- Cost model: [`03-cost-model.md`](03-cost-model.md)
- Threat model: [`04-threat-model.md`](04-threat-model.md)
- Questions for the owner: [`05-questions-for-owner.md`](05-questions-for-owner.md)
- Tasks for builders: [`tasks/`](tasks/)
