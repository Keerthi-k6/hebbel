# Contracts (drafts)

These TypeScript files are the draft interface contracts. Task P1-01 implements them as runtime schemas (zod) in `app/packages/contracts/`, exports JSON Schema where useful, and freezes them. After the freeze, a change needs a proposal in `ops/reviews/contract-change-<n>.md` and the planner's approval, because several workstreams build against them in parallel.

**Frozen on 2026-11-28** (P1-01, planner approval in `ops/reviews/P1-01.planner.md`). Runtime schemas: `app/packages/contracts/`.

| File | Contract | Used by |
|---|---|---|
| `content.ts` | Tiers, day content, public day, answer bank | content tools, scoring, API, eval |
| `scoring.ts` | Normaliser, scoring function, cache, bank, policy | scoring, API, eval |
| `judge.ts` | Judge request and output, provider interface, chain | scoring, providers, eval |
| `api.ts` | HTTP endpoints, bodies, responses, errors | API, web app, e2e tests |
| `golden.ts` | Golden-set case format | eval, content |
| `player-state.ts` | Stored player state, challenge link | game core, web app |
| `renderer.ts` | Network topology, batch plan, scene renderer interface | game core, renderers, web app |
| `config.ts` | Configuration and secrets: names, defaults, where they live | API, tools, ops |

Conventions:

- Day ids are UTC dates, `YYYY-MM-DD`.
- Times are ISO 8601 strings in UTC.
- Tier ids are `hall`, `slop`, `baseline`, `fine`, `emergent`, `frontier`. Display names come from `TIERS`.
- `RarityReveal.top[].display` is never raw player text. It is the bank's display form when the answer matched, otherwise the normalised answer (trimmed, at most 60 characters). Plain text with no markup; the UI renders it as text only, never as HTML.
- URLs in sources and answers are `http` or `https` only.
- All numbers in `TIERS` are working values from `../../10-locked-theme.md`, to be tuned with real data.

- 2026-11-30: contract change 1 (renderer id is `canvas`, five new mascot moods, `settings.renderer` is `auto`/`canvas` with legacy values read as `auto`), see `ops/reviews/contract-change-1.md`.
- 2026-11-30: contract change 3 (`attemptsLeft` on a `no_signal` reply accepts 0 to 3, was 0 to 2), see `ops/reviews/contract-change-3.md`.
- 2026-11-30: contract change 4 (optional `onLayerLit(step, steps)` hook on `BatchHooks`, one call per route segment), see `ops/reviews/contract-change-4.md`.
- 2026-11-30: contract change 5 (optional trace hooks on `BatchHooks` for the connect-back pulse: `onTraceNode(index, count, pan)`, `onTraceFizzle`, `onTraceDone`), see `ops/reviews/contract-change-5.md`.
- 2026-12-01: contract change 6 (optional `suggestion` on a `no_signal` reply: the display form of the closest listed answer, set only on a counted reply with attempts left above 0), see `ops/reviews/contract-change-6.md`.
- 2026-12-17: contract change 7 (the phase 4 surface, additive: `account.ts`, `leagues.ts` and `stats.ts` contracts with `/auth/*` route shapes except sign-in, `/leagues/*`, `/stats/:dayId`, a named `account` schema in player state, and an `ACCOUNTS_ENABLED` switch defaulting to off), see `ops/reviews/contract-change-7.md`.
