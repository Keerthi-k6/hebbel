---
id: P1-110
title: The recap card opaque and fitted; the result sheet's fit rule for every line
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-109, P1-79]
turn_budget: 60
---

From decision D-093 (the corp session's first full manual run at 412 wide: it works end to end, with two layout bugs; screenshots run1-r1-result-412x915.jpeg, run1-r7-frontier-412x915.jpeg, run1-recap-412x915.jpeg). One task for both fixes, per the decision (the files overlap).

## Goal

The recap card is opaque with the scene dimmed or hidden behind it, its text never collides with the network icons, it fits the viewport with the actions visible without scrolling, and the share image preview is sized to the card width. The result sheet applies its fit rule to every line, so long cards never cut their last line.

## Read first

- `ops/decisions.md` (D-093 — the measured bugs), the screenshots named above
- `docs/demo/hebbel-v9-design.html` (the recap panel: opaque background, the layout, the share image sizing)
- `app/web/src/play/ShareSection.tsx` (the recap view: the card, the strip, the share image preview, the actions), `share.test.tsx`
- `app/web/src/play/PlayView.tsx` (the recap panel mount, the scene behind it), `PlayView.test.tsx`
- `app/web/src/components/ResultCard.tsx` (the sheet body's lines), `components.test.tsx`, `game-css.test.ts`
- `app/web/src/play/play.css`, `app/web/src/styles/game.css` (the recap card and sheet rules; the P1-107 cap and the P1-67 structure)

## Allowed files

- `app/web/src/play/ShareSection.tsx`, `app/web/src/play/share.test.tsx`
- `app/web/src/play/PlayView.tsx`, `app/web/src/play/PlayView.test.tsx`
- `app/web/src/components/ResultCard.tsx`
- `app/web/src/components/components.test.tsx`
- `app/web/src/components/game-css.test.ts`
- `app/web/src/play/play.css`
- `app/web/src/styles/game.css`
- `app/web/src/play/PlayIsland.tsx` (the dev geometry handle's recap boxes only, if the no-overlap check needs them)

## Acceptance criteria

The recap card (D-093 bug 1):
- Opaque (or the scene dimmed/hidden behind it, as the design page's recap panel): no network icon or the scene mascot shows through or peeks below the card; a test asserts the card's background alpha and the scene-hidden-or-dimmed rule while the recap is up.
- The card fits the viewport with the primary actions (Copy result, Challenge a friend, View answers) visible without scrolling at 360x640 and 412x915; the card no longer scrolls inside itself cutting its content at the bottom edge.
- The share image preview is sized to the card width.
- A geometry test at 360, 412 and 1440 wide: no overlap between the card's text and any drawn icon, and all actions inside the first screen (the dev handle's boxes where the environment allows, plus the CSS structure rules), with a planted-overlap failure path.

The result sheet (D-093 bug 2):
- The fit rule applies to every line: a long card (round 1's rarity line, "about 0.4 percent gave this answer · top: Python 41 percent, JavaScript 22 percent, Java 11 percent") shows its last line fully above Next round, at every width; the P1-107 cap and content model extend to the worst case (the longest fixture rarity line), with a failure path that plants the cut and fails.
- The P1-67 body/Continue structure, the P1-78 copy and the hallucination/signal-lost looks are unchanged.

Both: `npm run ci` passes, and the rest of the wiring audit's tests keep passing.

## Checks

- `cd app && npm run test -- web/src/components web/src/play`
- `cd app && npm run ci`

## The back navigation (D-094, folded in per the decision)

- Begin training pushes a history entry (history.pushState with a state marker, a URL hash such as #play); popstate during a round shows the leave confirmation (P1-77's copy: "Leave this round? The clock keeps running." with Keep playing and Leave round), Keep playing pushes the entry again, Leave returns to the hero scrolled to the top with the run kept for Resume.
- On the recap and result screens, popstate returns to the hero directly; on the hero a normal back leaves the site as usual.
- The guide, about, privacy and archive pages show a visible Back to title link at the top, and the browser back returns to the home page at its scroll position.
- The Menu dialog closes on back (popstate closes an open dialog first).
- Tests: pushState on begin; popstate during a round shows the confirmation; popstate on the recap returns to the hero; popstate with the menu open closes the menu; a deep link to #play without a run shows the hero.

## Additional allowed files (per D-094)

- `app/web/src/pages/how-to-play.astro`, `app/web/src/pages/about.astro`, `app/web/src/pages/privacy.astro`, `app/web/src/pages/archive/index.astro` (the Back to title link only)
- `app/web/src/layouts/site.ts`, `app/web/src/layouts/site.test.ts` (the link helper only, if shared)
- `app/web/src/components/TitleScreen.tsx`, `app/web/src/components/TitleScreen.test.tsx` (the menu close on back only)

## Out of scope

- Sound (accepted as good by the owner, the sound tasks closed), the timeout round and the Signal lost card (the corp session's next run checks them), the Hall of Fame, the challenge link, the laptop layout.
