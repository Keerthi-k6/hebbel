# Security audit: dependency audit acceptance, 2026-11-28

- tool: npm audit (`npm audit --omit=dev`), read from the P1-01 and P1-10 security reviews
- target: `app/` workspace, Astro 6.4.8 and its dependencies
- findings: 3 packages (Astro critical, sharp high, esbuild low)
- blocks merge to main: no, accepted for the interval below (see Notes)

Format and the high-blocks-main rule: `ops/security/TEMPLATE.md`.

## Findings

| Severity | Finding | Location | Fix | Status |
|---|---|---|---|---|
| critical | Astro 6.4.8: several XSS and one remote code execution advisory, fixed in 7.4.13 or later | `app/web`, `astro` | Upgrade in task P1-25 | accepted until P1-25 merges |
| high | `sharp`: advisories in libvips, libheif and librsvg | `app/web`, `sharp` (through Astro) | Upgrade with Astro in P1-25 | accepted until P1-25 merges |
| low | `esbuild` development-server file read, on Windows only | `esbuild` (through Astro) | Upgrade with Astro in P1-25 | accepted until P1-25 merges |

## Notes

- Accepted by the owner on 28 November 2026, relayed by the assistant, under decision D-014 and threat T9. The interim reasons: the site is private, static and only run locally and in the container; the advisory paths need server-side rendering, image optimisation endpoints or a Windows dev server, none of which is in use yet; and no production deployment exists.
- This acceptance ends when P1-25 merges, and in any case before task P1-14 starts. `npm audit` becomes a gate in Phase 2 (ADR-011), so it must be clean before launch.
- The Mac's Node (22.17.1) is older than Astro 7 needs. After P1-25, run `merge:dev` and `npm run ci` in the container, or update Node.
