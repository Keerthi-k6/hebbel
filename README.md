# Hebbel

You are training a small neural network. Every day it hands you seven prompts about AI and the whole software industry. Twenty-five seconds each, typed, no multiple choice. The rarer your correct answer, the heavier the connection your network grows. Slop earns a thin flicker. A frontier answer lights a fat, bright route that your pixel mascot—waiting at the output layer—will visibly enjoy.

Play it in your head right now:

> **Name a modern operating system that runs on personal computers.**
>
> Everyone types *Windows*. Slop, +5 points, a faint line. *Ubuntu* is better—fine-tuned, +45. But if you typed *Garuda Linux*, almost nobody's hand went there: frontier, +100, and a highway burns through the layers while the mascot has already formed an opinion.

The tiers come from what players actually typed, and nobody sees the answers before the day closes. Being early and being odd are the whole game.

The name is the idea: Hebb's rule, neurons that fire together wire together. Your network keeps its weights from day to day. Loss goes down. The mascot evolves. You are, in the most literal sense, raising a small model on current events.

## What is built

- **Live, in private beta**: seven prompts a day, real Groq-judged answers, rarity tiers from live answer shares, and a network you can pull back and admire at any time. A closed day becomes a static archive page.
- **The rare-answer twist**: a judge chain (ADR-006) scores what you typed against the day's answer bank, so the answer nobody thought of still scores. Unlisted answers pass a second model under a hard tier cap—a genuinely new thing is never an unfair zero. When the judge is unsure it says "no signal. try again", never a hallucination for an answer it simply doesn't know yet.
- **The picture is the mechanic**: rarity is weight, weight is thickness and brightness. A stranger can read your network without a legend.
- **Phase 4, in flight**: optional passwordless sign-in (ADR-016, option C: Google or GitHub in the Worker), progress sync across devices, friend leagues with invite codes, and daily community stats. Always skippable—playing without an account stays the full game.
- **Built mostly by agents**, through a queue of task files, reviews and human gates the repo documents in detail (ADR-010, `playbook/`).

## Where to start

- [`docs/10-locked-theme.md`](docs/10-locked-theme.md): the locked theme—what the game is and how it looks.
- [`docs/README.md`](docs/README.md): index of the planning docs.
- [`docs/11-build-phases.md`](docs/11-build-phases.md): the phases and their decisions.
- [`docs/architecture/00-overview.md`](docs/architecture/00-overview.md): architecture, decision records, contracts and tasks.
- [`docs/demo/hebbel-v7-network.html`](docs/demo/hebbel-v7-network.html): the reference demo. Open it in a browser.
- [`playbook/orchestrator.md`](playbook/orchestrator.md): how agents work this repo.

## Rules for anyone working here

- Work only inside this repository. Never commit secrets.
- Start Claude Code from this folder, without the permission-bypass flag.
- `main` is pushed and merged by the owner only.
