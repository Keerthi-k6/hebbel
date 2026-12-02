# Open questions

Settle these before handing the project to a planning model. Add your decision and the date next to each.

## Product

- [x] **Name.** Final: Hebbel (decided 28 November 2026), from Hebb. Origin and caveats in `01-vision.md`. Note the similar names Hebbia (an AI company) and HAU Hebbel am Ufer (a Berlin theater with digital games), and that it can be pronounced two ways, so the about page should say how. Availability lookup on 28 November 2026 (not a registration, confirm at a registrar): hebbel.com is registered and parked; hebbel.io, hebbel.ai, hebbel.gg, hebbel.fun, hebbel.xyz, playhebbel.com and hebbelgame.com looked available; hebbel.app, hebbel.dev and hebbel.games gave no clear answer; the GitHub user `hebbel` is taken while `hebbelgame` and `playhebbel` were free. Social handles and trademarks are still unchecked. Nothing has been bought or claimed.
- [x] **Tier names.** Decided: Hallucination (invalid), Slop, Baseline, Fine-tuned, Emergent, Frontier. Point values are still placeholders to tune with real data.
- [x] **Score scale.** Per-prompt maximum and total maximum.
- [x] **Timer length.** Working value is 25 seconds.
- [x] **Daily reset time zone.** One global reset, or per-player local midnight? Provisional default (28 November 2026): one global reset at 00:00 UTC. Owner not yet confirmed.
- [x] **Topic scope.** Decided 28 November 2026: AI and the whole software industry, so anyone in computing can play.
- [x] **Visual world and progress metric.** Locked 28 November 2026: a neural network that trains on the player's answers (forward pass, backward pass, loss, epochs), with a pixel mascot that grows and shows faces, set in deep space (D-035; first set inside a computer). Parameter count stays as the size meter. Full spec in `10-locked-theme.md`. Parameter scale and all weights are still working values.
- [x] **Art direction for the setting.** Options were a circuit board, motherboard traces, chip, terminal chassis, or a mix. Settled by D-035: deep space (the v7 look), not a circuit board.
- [x] **Rendering library.** Settled by D-030 and D-040: one renderer, plain canvas 2D plus one WebGL shader pass, no extra library (three dropped in D-030, pixi in D-040). See Phase 1 in `11-build-phases.md`.
- [x] **Share card format.** Text only, image, or both.
- [x] **Rarity reveal after each answer.** Decided 28 November 2026: show the tier, the share of players and the top three answers. Estimated until real data exists. See `02-gameplay-and-scoring.md`.
- [x] **Challenge link.** Decided 28 November 2026: a no-account link carrying the day and the sender's tier strip and total, never answers. See `02-gameplay-and-scoring.md`.
- [x] **Accessible prompts.** Decided 28 November 2026: at least two prompts per round that a newcomer can answer.
- [x] **Prototype first.** Decided 28 November 2026: build and test a playable prototype with about 10 people before any backend work.
- [x] **Persistent mascot and network across days.** Decided 28 November 2026: the mascot and the trained network persist, and one day is one epoch. See `10-locked-theme.md`.
- [x] **Collective model.** Decided 28 November 2026: as in other games of this genre, each network stays personal; the community shows through shared rarity and a daily stats panel (players today, score distribution, percentile). See `architecture/adr/013-accounts-friends-community.md`.
- [ ] **Streak and archive in version one.** Local-storage streaks and a short archive of past days. Suggested, to confirm.
- [ ] **Seed the rarity data.** Recruit about 50 real players before public launch to replace LLM-estimated rarity. Suggested, to confirm.

## Content

- [ ] **Prompt mix.** Ratio of evergreen to news-tied prompts.
- [ ] **Source standards.** What counts as an acceptable source for an accepted answer.
- [x] **Review workflow.** Decided direction 28 November 2026: content is automated with guardrails (automatic source and answer checks, quarantine on any failure, a kill switch and a weekly spot check). See `11-build-phases.md`. The exact checks and how far ahead to prepare days are for the plan.
- [ ] **Dispute process.** How players challenge a score.

## Technical

- [ ] **Frontend stack.** Plain HTML/JS or a framework.
- [ ] **Backend and hosting.** Which serverless platform.
- [ ] **Database.** Which one, and whether the score cache lives in it.
- [x] **Model strategy.** Decided 28 November 2026: free-first provider chain behind a swappable interface (see "Model providers" in `11-build-phases.md`). Which exact model sits in each slot is still decided by the evaluation on the golden set.
- [ ] **Accuracy target.** Minimum scorer accuracy to ship.
- [x] **Monthly spend cap.** Decided 28 November 2026: 0 US dollars to start, free tiers only, no payment method attached anywhere. If a card is ever added, set a hard cap first (suggested 20 US dollars, alerts at 50 and 80 percent). See "Model providers" in `11-build-phases.md`.
- [ ] **Repo layout.** Where this game lives relative to the rest of the open source project.

## Business and policy

- [ ] **Open source license** for code, data and brand. The project stays private for now (28 November 2026), so this can wait until before launch.
- [ ] **Monetization.** None at launch, ads later, or an unlock.
- [x] **Accounts.** Decided 28 November 2026: anyone plays without logging in; optional passwordless sign-in in a later phase saves progress across devices and unlocks friend leagues. See `architecture/adr/013-accounts-friends-community.md`.
- [ ] **Privacy and consent.** What is collected and whether a policy is needed at launch.
- [ ] **Stop conditions.** What would make you pause or end the project.

## Research to confirm

- [x] Re-check whether an AI-news rare-answer game already exists. Done 28 November 2026: none found, but the genre is crowded and niche versions are appearing fast. See the landscape section in `01-vision.md`. Re-check shortly before launch.
- [ ] Confirm the current pricing of the chosen hosting, database and model API.
