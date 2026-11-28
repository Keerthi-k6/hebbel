# Brief for the planning model: architecture plan and Phase 0

Written on 28 November 2026 for Opus (or another planning model). Read this first, then the files in "Read in this order".

## Your job

1. Write the deep technical architecture plan for Hebbel.
2. Refine Phase 0 (the hands-off development system) in `11-build-phases.md`. You have the authority to change its design where you can improve it, with one exception: the human gates in the autonomy table stay.
3. Break Phase 0 and Phase 1 into tasks that Sonnet agents can run in parallel without waiting on each other.

## Locked decisions (do not change without asking the owner)

- Name: Hebbel. Private for now. A public launch later, promoted by its creator.
- Theme: a neural network that trains on the player's answers, with a pixel mascot that grows. Full spec in `10-locked-theme.md`. The look (inside a computer, not space) and the animations are open for iteration.
- Topic scope: AI and the whole software industry.
- Website first. Anyone plays without logging in; optional sign-in for saved progress and friend leagues comes in a later phase (ADR-013). Until then player state lives on the device.
- Content: automated, with guardrails (see `11-build-phases.md`).
- Model strategy: free-first, swappable judge chain, 0 US dollars, no card attached. See "Model providers" in `11-build-phases.md`.
- Rendering: several interchangeable variants, the owner chooses.
- Phases: 0 to 2 as written, 3 to 7 proposed.
- Development method: hands-off with the merge rule and CI scope in `11-build-phases.md`.
- Personal accounts, devices and keys only. No secrets in the repository.
- Provisional defaults the owner has not confirmed: 00:00 UTC reset, no rarity seeding, license undecided.

## Read in this order

1. `README.md`, then `10-locked-theme.md`, then `11-build-phases.md`.
2. `07-open-questions.md` for what is decided and what is not.
3. `02-gameplay-and-scoring.md`, `03-architecture-baseline.md`, `04-llm-lifecycle-plan.md`, `05-risks-and-caveats.md`, `06-roadmap-and-estimates.md`, `08-workstreams.md`, `01-vision.md`. Where they disagree with files 10 or 11, files 10 and 11 win.
4. `demo/hebbel-v7-network.html` for what the round looks and feels like. It is a reference, not production code.

## What to produce

Write these under `docs/architecture/` (the owner has not chosen the final repository layout, so propose one):

- `00-overview.md`: the system in one page with a component diagram.
- `adr/NNN-title.md`: one short decision record per major choice, with alternatives considered and the reason. Cover at least: repository layout, frontend stack, rendering abstraction, API and hosting, data store and cache, the judge chain and provider interface, the content pipeline, player-state format, evaluation, and the Phase 0 workflow.
- Draft interface contracts as JSON Schema or TypeScript types, written first and meant to be frozen: content schema, scoring function, API schema, judge output schema, golden-set format, scene renderer interface, player-state format, config and secrets.
- A dependency graph and an order of work.
- Task files for Phase 0 and Phase 1, each with a goal, inputs, acceptance criteria, files it may touch, the checks that must pass, the model tier to use, a risk label and a turn budget.
- A test plan and a definition of done for every workstream.
- A cost model (it should show 0 US dollars at launch scale and where cost would first appear) and a threat model covering prompt injection, key leakage, abuse, cost attacks and the autonomous agents themselves.
- A short list of questions for the owner that you could not answer from the docs.

## Rules

- Keep documents short and specific. Label every estimate as an estimate.
- Prefer simple and cheap. Cache first, model last.
- The judge treats player text as data, never as instructions. It validates a strict output schema and says "no signal. try again" when unsure, never an unfair zero.
- Free-tier limits and prices come from third-party reports: tell the reader to verify them on the provider's page.
- Copy style: sentence case, no spaces around dashes or slashes, dry and friendly tone.
- Keep employer-confidential material out of every file.
- Do not buy, register or claim anything. Do not push or commit unless the owner asks.

## Handoff to builders

Your task files are what Sonnet agents will pick up. A task is ready only if an agent that has read nothing else could finish it from the file, the frozen contracts and `CLAUDE.md`. If a task needs a decision, say so in the task and stop at L0 (propose only).
