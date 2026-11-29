# Security audit: API dev dependency acceptance, 2026-11-29

- tool: npm audit (all dependencies) and `npm run audit:licences`, read from the P1-08 builder report (decision D-029)
- target: `app/` workspace, the new API dev dependencies `wrangler` and `miniflare` (with `workerd` and a nested `sharp`)
- findings: 3 advisories (high, in `sharp` and in `undici` under miniflare) and 5 licence findings (medium, LGPL-3.0-or-later `sharp-libvips` builds and `sharp-wasm32`)
- blocks merge to main: no, accepted for the interval below (see Notes)

Format and the high-blocks-main rule: `ops/security/TEMPLATE.md`.

## Findings

| Severity | Finding | Location | Fix | Status |
|---|---|---|---|---|
| high | Advisories in `sharp` (nested under the Worker tooling) | `wrangler`, `miniflare`, `sharp` | Resolved by the D-029 overrides in `app/package.json`; `npm audit` reports 0. P1-33 found no stable `wrangler` or `miniflare` that carries the fix, so the overrides stay | resolved by overrides |
| high | Advisory in `undici` under `miniflare` | `miniflare`, `undici` | Resolved by the D-029 overrides; `npm audit` reports 0 | resolved by overrides |
| medium | Licence LGPL-3.0-or-later on `sharp-libvips` arm64 builds (4 packages after P1-33 pruned three stale entries), not on the allowlist. The `@img/sharp-win32-*` builds are Apache-2.0 AND LGPL-3.0-or-later. The arm64 builds are non-dev entries through astro's optional `sharp` in the web app, so LGPL is in the web dependency chain too | `wrangler`, `miniflare` and `astro`, through `sharp` | Cannot be avoided while the tooling depends on `sharp`. Whether LGPL may ship is the separate open owner decision | accepted until the expiry in the notes |

## Notes

- Accepted by the owner on 29 November 2026, relayed by the assistant, under decision D-029 and threat T9.
- Why it is acceptable for now: all of it is dev-only. `npm audit --omit=dev`, which `npm run ci` runs, is clean, so none of it reaches a production bundle or the deployed Worker. The packages run only on the owner's machine and in the container, behind the container firewall.
- This acceptance ends when the overrides can be removed or the findings are re-accepted in writing, and before Phase 2. Before Phase 2, re-check `npm view miniflare dist-tags` and `npm view wrangler dist-tags` to see whether a stable release now carries the fixes, so the overrides can go. `npm audit` becomes a gate in Phase 2 (ADR-011).
- The LGPL `sharp-libvips` builds are accepted for now as tooling and as optional entries in the dependency chain (they also appear as non-dev entries through astro's optional `sharp`, so they are in the web chain, not only the Worker tooling). Whether LGPL is allowed in anything that ships stays a separate, still open owner decision, as set out in the dependency audit acceptance of 28 November 2026. It must be settled before Phase 2.
