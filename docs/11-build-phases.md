# Build phases

Status: agreed on 28 November 2026. Phases 1 and 2 are the owner's. Phase 0 was proposed by the assistant and approved by the owner on 28 November 2026, and the planning model may refine it. Phases 3 to 7 are proposed and open to change.

## Decisions behind the phases

| Topic | Decision |
|---|---|
| Launch | A public site later, promoted by its creator. Everything stays private until the owner says otherwise. |
| Platform | A website. Installable app support is not decided and can wait. |
| Topic scope | AI and the whole software industry. Anyone in computing should be able to play. |
| Content | Automated, with guardrails (see "Content automation"). |
| Rendering | Build several animation variants and let the owner choose (see Phase 1). |
| Development method | Hands-off development as an experiment: agents code, test, review and open pull requests, humans hold the gates (see Phase 0). The workflow is documented so it can be published. |
| Merge rule | Agents may auto-merge into a `dev` branch when required checks are green and the AI review has no blocking findings. A human approves merges to `main`, deploys, and anything involving secrets, money or deleting data. |
| CI | Tests, linting, type checks, secret scan and build only. No paid AI in CI, so CI costs nothing. AI review runs in the owner's own Claude Code sessions. |
| Repository | A new repository at `game/hebbel/`, remote `Keerthi-k6/hebbel` (private). Docs live in `docs/` (ADR-001). |
| Frontend | Astro for search-friendly pages, React for the game, Tailwind CSS v4, Motion for interface animation (ADR-002). |
| Accounts and friends | Anyone plays without logging in. Optional sign-in later to save progress across devices and join friend leagues (ADR-013). |
| Community | Each player's network stays personal; the community shows through shared rarity and daily stats, as in other games of this genre (ADR-013). |
| SEO | Static pages, an archive of closed days, structured data and share previews (ADR-014). |
| Isolation and audits | Builds and hands-off runs inside a dev container, the Claude Code sandbox on the Mac, no permission-bypass flag, security audits at every stage (ADR-015). |
| Advisor | Sonnet builders consult Opus when stuck, through Claude Code's advisor or an advisor agent (ADR-010). |
| Provisional defaults | Marked below. They were picked so work can start and can be changed at any time. |

Provisional defaults, not yet confirmed by the owner:

- Monthly spend: 0 US dollars at the start. No payment method is attached to any model account, so no bill is possible. A paid cap (suggested 20 US dollars, with alerts at 50 and 80 percent) is set only if and when a card is added.
- Reset time: one global reset at 00:00 UTC, so everyone in the world plays the same day.
- Rarity seeding: skipped for now. Early rarity is clearly labelled as estimated. Revisit before the soft launch.
- Accounts: play without login always. Until optional sign-in arrives (ADR-013), streak and the trained network live on the player's device.
- License: undecided. The repository stays private, so this can wait.
- Name, domain and handles: still to check before Phase 2 buys anything.

## Phase 0: the hands-off development system

Goal: set up the repository and the working method so that Phase 1 can be built mostly by agents, with humans at defined gates, and write the whole thing down as a playbook that can be published later.

Status: approved by the owner on 28 November 2026. The planning model (Opus) may change the design below when it writes the architecture plan, but it must keep the human gates in the autonomy table.

Refinements from the architecture plan (28 November 2026, see `architecture/adr/010-phase-0-workflow.md` and tasks P0-01 to P0-10):

- Everything, including agent configuration, lives in the repository at `game/hebbel/`, and Claude Code is started there.
- The repository root is `game/hebbel/` (decided 28 November 2026), so GitHub Actions runs CI: tests and linting, no AI.
- The merge rule is enforced by a guard hook and a merge script, because a free private GitHub repository may not enforce branch protection.
- Pushing of any kind waits for the owner's answer to Q2. Until then all branches stay local.
- A kill switch file (`ops/STOP`) halts every agent at its next tool call.
- Tool caches are redirected into `app/.cache/`.

Deliverables:

1. Repository scaffolding: layout, `CLAUDE.md` with conventions and commands, a protected `main` branch and an auto-merge `dev` branch, a pull request template with a risk label, and a task template.
2. Project subagents (in `.claude/agents/`): a builder per workstream pinned to Sonnet, a reviewer and a security reviewer that start with a fresh context, a release watcher, and Haiku for mechanical jobs. Planning and hard review use Opus.
3. Hooks and permissions: block force-push and edits outside the agent's worktree, block secret files, format and lint after edits, run the tests before an agent stops, and a pre-commit secret scan. A permission allowlist so routine commands do not stop for approval.
4. One git worktree per agent, small pull requests, conventional commit messages.
5. CI in GitHub Actions with no paid AI: lint, type check, unit tests, secret scan, dependency audit and build. The golden-set evaluation runs locally until a free provider key is set up for CI.
6. Review: a reviewer subagent runs `/code-review` and `/security-review` in a separate session before a merge to `dev` and posts its findings on the pull request.
7. Task files with acceptance criteria, a turn and time budget per task, and stop conditions.
8. An audit log per task (what was changed, which checks ran, cost and time, human interventions) and a kill switch that halts all agents.
9. A `playbook/` folder that records the setup, the decisions, a failure log and the metrics, written for a public reader.

Autonomy levels:

| Level | What the agent may do | Used for |
|---|---|---|
| L0 | Propose only: write a plan or a patch and wait | New areas, anything unclear |
| L1 | Open a pull request | Default |
| L2 | Auto-merge into `dev` when required checks are green, the AI review has no blocking findings and the risk label is low or medium | Routine work |
| L3 (human only) | Merge to `main`, deploy, change infrastructure, touch secrets, billing or data deletion | Never autonomous |

Safety rules:

- Agents that read untrusted text (the content pipeline's news articles, issue text) run in a restricted profile with no secrets and no push rights, because that text can contain prompt injection.
- Secrets never appear in an agent's context or in the repository.
- Every autonomous action is logged.

Exit criteria:

- A small change goes from task file to agent, pull request, CI, AI review and merge into `dev` with no manual step.
- A deliberately bad change (a failing test, a planted fake secret, a force-push attempt) is stopped by a gate.
- The kill switch is tested and the audit log shows both runs.
- The playbook explains how to reproduce the setup.

Publishing plan: the Hebbel repository stays private. A sanitized copy of the playbook (config, hooks, agent definitions, the failure log and the numbers) can be released as its own public repository and write-up when the owner decides.

## Phase 1: a working prototype of the online game, running locally

Goal: what a player sees in the local demos, but real. A stranger can open it on a laptop or a phone on the local network, play a full round with typed answers that are really scored, and see the network train.

Scope:

1. The full round: seven prompts, timer, typed input, "no signal. try again" retry, signal-lost on timeout, result cards, forward and backward pass animation, loss, epochs, mascot growth and expressions, share card with a network snapshot, a challenge link that carries tiers and never answers.
2. Real scoring: normalise, exact and alias match, fuzzy match, score cache, and an LLM judge for unknown answers. The judge sits behind an interface and works with a personal API key in local development. It must treat the player's text as data, never as instructions.
3. A local API that already has the shape of the future production API, so that Phase 2 is a deploy and not a rewrite. The plan assumes Cloudflare Workers with local D1 and KV emulation, which need no cloud account to run.
4. Content: about two weeks of days (14 days, 98 prompts) with accepted answers, aliases, draft tiers and a source for each, produced by a first version of the content script and spot-checked by the owner.
5. Several interchangeable animation variants of the same scene, selected with a URL switch, so the owner can compare them in the real game on a phone and choose. Planned variants:
   - A: plain canvas, as in the v7 demo (the baseline and the fallback).
   - B: a WebGL 2D renderer (for example PixiJS) with a timeline library and bloom, for a richer pixel look.
   - C: a 3D renderer (for example three.js) with bloom post-processing.
   - Each variant is also a chance to try the "inside a computer" setting. Game logic must not know which renderer is running.
6. Mobile first: 390 by 844 phone and desktop, reduced motion, skip and fast modes, an automatic fallback when frames are slow.
7. Tests: unit tests for normalisation, matching, the judge's output validation and the loss and weight maths. A first golden set of about 50 answers. One end-to-end test of a full round.
8. SEO baseline: static pages, the archive template, structured data and share previews (ADR-014, task P1-19).
9. A prototype security audit inside the dev container (ADR-015, task P1-20).

Workstreams (these refine `08-workstreams.md`; contracts are frozen first by the planning model):

| Workstream | Output |
|---|---|
| Game core | State machine, timer, persistence of network and epoch state, share and challenge encoding |
| Scoring and content | Normalisation, matching, judge interface, cache, content schema, seed content |
| Local API | Endpoints for today's prompts, answer scoring and results, with validation and rate limits |
| UI shell | HUD, prompt card, input bar, result cards, gallery, share card, mobile layout, accessibility |
| Renderer variants | One renderer per variant behind a common scene interface |
| Tests and eval | Unit tests, golden set, end-to-end test |

Interface contracts to freeze before parallel work: content schema, scoring function, API schema, judge output schema, scene renderer interface, persisted player-state format.

Exit criteria:

- Fourteen days of content play end to end on a phone and a laptop.
- Scoring passes the unit tests and the first golden set at the accuracy target set in the plan.
- At least two renderer variants are selectable in the real game and the owner has picked a direction.
- A full round runs at a steady frame rate on a mid-range phone, or falls back cleanly.
- Nothing needs a cloud account or a public URL.

## Phase 2: infrastructure

Goal: the same game running at a private URL, with the data and the plumbing a real service needs.

- Name, domain and DNS (after the name check). Personal accounts only.
- Hosting: static site and API on the chosen platform, with local, preview and production environments.
- Database and cache: answers, counts, score cache and the content calendar, with migrations and backups.
- Secrets in the platform's secret store. The model API key lives only on the server.
- Access protection so the site stays private until launch.
- CI and CD: tests and lint on every change, preview deploys, one-command production deploy.
- Observability: logs, requests, latency, cache hit rate, model calls and cost, errors, plus spend alerts and the hard cap.
- Abuse controls: per-address and per-session rate limits, input length limits.

Exit criteria: the owner opens the private URL on a phone, plays a day, and the cost and error dashboards show it.

## Proposed next phases

- Phase 3, content automation and evaluation. Run the content pipeline on a schedule, build the evaluation harness, set the accuracy gate and compare model sizes.
- Phase 4, accounts and friends. Optional passwordless sign-in, progress sync across devices, friend leagues with invite links, daily community stats (ADR-013).
- Phase 5, hardening. Abuse and prompt-injection tests, privacy and consent decisions, accessibility pass, performance budget on low-end phones, analytics that respect privacy.
- Phase 6, soft launch. A small group of invited players, a dispute and report channel, rarity tuning with real answers, a decision on seeding.
- Phase 7, public launch and operations. Domain live, the creator promotes it, public write-ups per lifecycle stage, weekly review of unmatched answers.

## Content automation

The aim is a daily game that runs without the owner writing prompts. The risk is a wrong or unsuitable prompt or answer published under the creator's name. The design below keeps the automation and removes most of that risk.

1. Generate. A scheduled job drafts the next days of prompts from recent news and evergreen topics, with a candidate answer list, aliases, draft tiers and a source URL for every answer.
2. Check automatically. Every source URL must load and mention the answer. A second model call, with a different prompt, verifies each accepted answer against its source. Duplicates, near-duplicates of recent days, and prompts with too few valid answers are rejected. A safety check rejects sensitive or harmful topics.
3. Publish or quarantine. A day publishes by itself only if every check passes. Anything else goes to a quarantine list and the previous safe day is replayed from the archive rather than a bad day going out.
4. Stay in control. A kill switch, a weekly 15-minute spot check of a few published days, a report-this-score button for players, and a public correction log.
5. Learn. Unmatched answers and reported scores feed aliases and the golden set.

Cold-start rarity cannot be known from data, so tiers are estimates until real players supply counts. The interface says so.

## Model providers

Decided on 28 November 2026. The model is a replaceable part. Nothing in the game may depend on which provider or model is running.

### Judge chain (live scoring of unknown answers)

1. Normalise the answer and look for an exact or alias match in the day's accepted answers.
2. Fuzzy match with a conservative threshold.
3. Check the score cache.
4. Prepared answer bank for the day (answers pre-scored when the content was made).
5. First free provider: Groq free tier.
6. Second free provider: Cloudflare Workers AI free tier.
7. If every step fails or the judge is unsure: show "no signal. try again" and log the answer for review. Never score a zero on a doubtful judgement.

A paid model (for example Claude Haiku 5.5, about 0.10 US dollars per million input tokens and 0.50 per million output) is an optional later slot in the chain. It is not used while no card is attached.

### Content automation models

Generation and checking run as a scheduled batch with the strongest model that fits the budget. At this volume even a paid model costs a few US dollars a month, so this slot is the first place to spend money if quality needs it. Free models are candidates until the evaluation says otherwise.

### Known limits of the free tiers (third-party reports, to verify on each provider's page)

- Groq free tier: about 30 requests a minute and, on larger models, about 1,000 requests and 200,000 tokens a day. A burst at the daily reset can hit the per-minute cap.
- Cloudflare Workers AI free tier: 10,000 neurons a day, reset at 00:00 UTC.
- Limits and terms change without notice and carry no uptime promise, which is why there are two providers and a cache.

### Switching models later

Switching is expected and must be cheap.

- Provider and model are configuration (and a runtime flag), not code. The chain order can change without a deploy.
- The judge talks to one interface with a strict JSON output schema that is validated on every response, so providers with different quirks look the same to the game.
- Every cached score records the provider, model and prompt version that produced it.
- Before any switch, the new model must pass the golden-set gate (accuracy, injection resistance, latency, cost). A prompt tuned for one model may need retuning for another.
- When the judge changes, decide per change whether to keep or re-score cached tiers, so players are not shown inconsistent scores for the same answer.
- Moving from free to paid means adding a payment method and setting a hard spend cap first.
