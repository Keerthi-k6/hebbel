# ADR-002: Frontend stack

Status: revised on 28 November 2026 after the owner asked for a framework and for SEO. Replaces the earlier "Vite, Preact, plain CSS" decision.

## Context

The site has two jobs. It must rank in search (landing page, how to play, about, privacy, a daily archive), and it must run a rich, animated game. The owner wants mainstream frameworks and "cooler" animation libraries, and agents build fastest in the most common stack.

## Decision

- **Astro** for the site. Pages are real static HTML (good for search engines and fast on phones). Astro uses Vite underneath.
- **React 19** for the game, mounted as an Astro island only on the play page, so the other pages ship almost no JavaScript.
- **Tailwind CSS v4** for styling, with the retro look defined as design tokens (CSS variables for the palette, fonts, glow and scanlines). One source of truth for colours shared with the renderers.
- **Motion** (the React animation library formerly called Framer Motion) for interface animation: cards, the tag, HUD counters, transitions. The network scene stays in the renderer packages (ADR-003).
- TypeScript strict everywhere.
- Deployed as static assets on Cloudflare with the API Worker beside it (ADR-004). Astro's Cloudflare adapter is used only if a page needs server rendering (for example dynamic share images, ADR-014).

## Alternatives considered

- Vite with Preact and plain CSS (the earlier decision): smallest bundle, but weak for search, and fewer ready-made libraries.
- Next.js: strong, but heavier and needs an extra adapter layer on Cloudflare.
- SvelteKit: good, but agents are less fluent in it than in React.
- A component kit such as shadcn/ui: built for business apps; the retro look is custom anyway. Individual pieces can still be borrowed.

## Consequences

- React adds weight to the play page only (estimate: about 45 KB compressed), small next to a WebGL renderer.
- The interface tasks (P1-10, P1-14) and the scaffold (P0-02) use this stack.

## Verify

- Astro's current Cloudflare support and React island hydration on a mid-range phone (task P1-17).
