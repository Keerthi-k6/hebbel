# ADR-011: Tooling and tests

Status: accepted on 28 November 2026.

## Context

Agents need fast, predictable checks, few tools to learn, and nothing that writes outside the repository. The machine has Node 22 and npm 10; pnpm is not installed.

## Decision

- npm workspaces with the root at `app/`. One lockfile, committed. Exact versions for direct dependencies.
- TypeScript strict, project references, `tsc -b` for type checks.
- Biome for linting and formatting (one tool, fast).
- Vitest for unit and component tests. Worker integration tests run against the local Worker runtime (Cloudflare's Vitest integration, to verify in task P1-08).
- Playwright for end-to-end tests, with browsers stored in `app/.cache/ms-playwright`.
- Secret scan: a small script in `app/tools/ci/secret-scan.mjs` (patterns for common key formats plus an allowlist file), so no extra binary is installed.
- `npm audit --omit=dev` for known vulnerable dependencies, reported as a warning in Phase 1 and a gate from Phase 2.

Caches kept inside the repository (set in `.claude/settings.json` `env` and in npm scripts):

| Tool | Variable or setting | Path |
|---|---|---|
| npm | `npm_config_cache` | `app/.cache/npm` |
| Playwright | `PLAYWRIGHT_BROWSERS_PATH` | `app/.cache/ms-playwright` |
| Wrangler | `WRANGLER_LOG_PATH`, local state under `app/api/.wrangler` | `app/.cache/wrangler` |
| Vite | default `node_modules/.vite` | inside `app/` |

Scripts (in `app/package.json`):

| Script | Does |
|---|---|
| `dev` | Runs the Worker and the web app together |
| `ci` | Biome check, `tsc -b`, Vitest, secret scan, audit |
| `test`, `test:e2e`, `eval` | Unit tests, Playwright, golden-set evaluation |
| `task:start`, `task:finish`, `merge:dev`, `metrics` | Phase 0 workflow (ADR-010) |
| `content:generate`, `content:verify`, `content:bank`, `content:publish` | Content pipeline (ADR-007) |

## Alternatives considered

- ESLint and Prettier: two tools and more configuration than Biome.
- Jest: slower and less suited to Vite.
- An external secret scanner binary: would install outside the repository.

## Consequences

- Every check an agent needs is one npm script.

## Verify

- Which tools still write outside the repository (for example global config or telemetry files), listed in the playbook.

## Revision on 28 November 2026

Inside the dev container (ADR-015) all caches and browsers live in container volumes, so the cache redirection above is mainly for sessions on the Mac. Front-end tooling follows the revised ADR-002: Astro, React, Tailwind CSS v4 and Motion, with Vitest and Playwright unchanged. Static analysis (Semgrep) and the OWASP ZAP baseline scan run in the container for the security audits.
