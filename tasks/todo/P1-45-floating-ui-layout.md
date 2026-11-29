---
id: P1-45
title: Floating interface layout (v8 look, phone first)
phase: 1
workstream: ui
model: sonnet
risk: medium
autonomy: L1
depends_on: [P1-10, P1-37]
turn_budget: 90
---

Agent: `builder-ui`. From D-036, D-037, D-038 and D-039. Restyles the P1-10 components. P1-10's own allowed files no longer restrict this task.

## Goal

Make the interface components float over a full-bleed scene, the way the v8 prototype does, and make them work with a real phone keyboard and touch. No wiring to game logic, the API or the renderer.

## Read first

- `ops/decisions.md` (D-036, D-037, D-038, D-039)
- `docs/demo/hebbel-v8-fly-through.html` (the CSS block and the markup of `.hudTop`, `.dock`, `.promptCard`, `.inputBar`, `.reveal`, `.capBar` and `details.ctl`; the `mascotCells` faces)
- `docs/10-locked-theme.md` (platform rules)
- `app/web/src/components/` (every component and test), `app/web/src/styles/`

## Allowed files

- `app/web/src/components/**` (including `components/dev/**`, only to keep the old preview compiling until P1-47 deletes it)
- `app/web/src/styles/**`

## Acceptance criteria

- Layout at 390 wide: a status bar docked to the top (model size, strip and epoch count, loss), the prompt card and the input bar docked to the bottom, the result card centred, controls in a collapsed drawer, and the middle of the screen left free for the scene. Panels are compact, translucent glass over the scene, with opaque or frosted result cards so the network never shows through text (D-037). At 1440 wide the same pieces keep their places with sensible maximum widths.
- Safe areas: padding uses `env(safe-area-inset-*)`. Panels never overlap each other or get clipped at 1440, 1024 and 390, and the status bar is never clipped.
- The components publish their measured top and bottom heights as `--hb-inset-top` and `--hb-inset-bottom` on a given host element (a small hook with a `ResizeObserver`), which is how the renderer keeps the network clear of them (P1-40).
- The input is a real `<input>`, not a styled span: font size at least 16 px (so iOS does not zoom), `inputmode="text"`, `autocapitalize="off"`, `autocorrect="off"`, `spellcheck="false"`, `autocomplete="off"`, `enterkeyhint="send"`, a visible label for screen readers, 60 character limit, Enter sends. With the on-screen keyboard open the field and the Send button stay visible (the page uses `interactive-widget=resizes-content` in its viewport meta, which the layout documents for P1-14).
- Touch targets are at least 44 by 44 pixels. No horizontal scroll at 390. Vertical page scroll works over the scene area (panels use `pointer-events` so only the panels catch touches).
- Result cards (D-037): one-line titles that never overflow or wrap, one clear hierarchy (tier, answer, points and weight, loss change, one dry line, estimated rarity, Continue), a dashed glitch card for a hallucination, a dotted dim card for signal lost. No text is clipped at 390.
- The card mascot (its own `MascotMood` type in `Mascot.tsx`, separate from the renderer contract) shows the v8 faces: idle, listening, thinking, happy, smug, meh, dizzy, sad, dim, with small animations (D-038).
- "no signal. try again" shows above the input with a shake, in the exact lower-case wording.
- Reduce effects and `prefers-reduced-motion` switch off the card animation, glitch, pulse and shake. Existing tests keep passing and every new behaviour has one, including a failure path (overlong text, empty text).
- The old `components/dev/**` preview still builds and its tests pass (P1-47 deletes it later).

## Checks

- `cd app && npm run ci`
- Manual step for the owner's Mac session (not run by the queue): screenshots of the status bar, prompt, input with the keyboard simulated, each card type and the controls drawer at 390 by 844 and 1440 by 900 (D-009, D-019).

## Out of scope

- The renderer, the API, game logic and state (P1-14).
- The page layout for sections below the first screen (P1-19).


## Owner feedback from a real phone (2026-11-30, D-040)

The owner played the demo on a vivo X300 Pro (tall, about 20:9 portrait, about 410 to 450 CSS px wide, device pixel ratio about 3). The network diagram looked small and did not fill the space, and the cards and info text looked small. Size everything from the visual viewport (width and height), use the full free area between the status bar and the bottom panels, scale nodes, lines and glow with it, use the full width for cards with at least 15 px body text, and check at 360x640, 390x844, 412x915 and 430x932 in portrait, with and without the keyboard.
