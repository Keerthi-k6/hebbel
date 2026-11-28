# Contracts

Runtime schemas (zod) and inferred types for every contract. Drafts: [docs/architecture/contracts/](../../../docs/architecture/contracts/). Freeze status is recorded there once the planner approves.

- One module per contract: `content`, `scoring`, `judge`, `api`, `golden`, `player-state`, `renderer`, `config`.
- `TIERS` holds the working tier values. `judgeOutputJsonSchema` and `dayJsonSchema` are the JSON Schema exports.
- Interfaces for functions and renderers (`ScoreAnswer`, `JudgeProvider`, `SceneRenderer`) are types only. Data shapes have schemas.
- Request and response schemas are strict: unknown keys fail, so answers cannot leak into public payloads.
- After the freeze, change a contract only through `ops/reviews/contract-change-<n>.md`.
