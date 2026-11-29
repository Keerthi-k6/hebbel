# Security audit: API dev dependency acceptance, 2026-11-29

- tool: npm audit (all dependencies) and `npm run audit:licences`, read from the P1-08 builder report (decision D-029)
- target: `app/` workspace, the new API dev dependencies `wrangler` and `miniflare` (with `workerd` and a nested `sharp`)
- findings: 3 advisories (high, in `sharp` and in `undici` under miniflare) and 5 licence findings (medium, LGPL-3.0-or-later `sharp-libvips` builds and `sharp-wasm32`)
- blocks merge to main: no, accepted for the interval below (see Notes)

Format and the high-blocks-main rule: `ops/security/TEMPLATE.md`.

## Findings

| Severity | Finding | Location | Fix | Status |
|---|---|---|---|---|
| high | Advisories in `sharp` (nested under the Worker tooling) | `wrangler`, `miniflare`, `sharp` | Bump the tooling in task P1-33 | accepted until P1-33 merges |
| high | Advisory in `undici` under `miniflare` | `miniflare`, `undici` | Bump the tooling in task P1-33 | accepted until P1-33 merges |
| medium | Licence LGPL-3.0-or-later on `sharp-libvips` and `sharp-wasm32` builds (5 packages), not on the allowlist | dev-only, under `wrangler` and `miniflare` | Cannot be avoided while the tooling depends on `sharp`; keep dev-only | accepted (dev-only) |

## Notes

- Accepted by the owner on 29 November 2026, relayed by the assistant, under decision D-029 and threat T9.
- Why it is acceptable for now: all of it is dev-only. `npm audit --omit=dev`, which `npm run ci` runs, is clean, so none of it reaches a production bundle or the deployed Worker. The packages run only on the owner's machine and in the container, behind the container firewall.
- This acceptance ends when P1-33 merges, and in any case before Phase 2. `npm audit` becomes a gate in Phase 2 (ADR-011), so the advisories must be fixed or re-accepted in writing before launch.
- The LGPL builds are accepted only as dev-only tooling. Whether LGPL is allowed in anything that ships stays a separate owner decision, as set out in the dependency audit acceptance of 28 November 2026.
