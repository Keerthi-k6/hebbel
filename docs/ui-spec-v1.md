# UI spec v1: one system for every screen

Status: approved by the owner on 2026-12-03 (all three open questions answered yes; the fly-through is removed). Build in the stages below.

The theme stays as locked in `docs/10-locked-theme.md` (deep space, the network, the pixel mascot, dark, green and cyan, mono type). This spec changes the system underneath: spacing, type, buttons, layout, flow. Why: the first phone tests found a dead-end flow, clipped text, misaligned buttons and a page that only half fits a phone.

## What the owner likes about Krillion (flow, not look)

Studied on 2026-12-03 from the public site on a 390 px phone. We borrow how it moves, never its art, wording or name (the theme file says why we stay different).

- The game is one full-screen scene. The home screen holds the scene, the title and one action. Long reading (rules, FAQ, guides) lives on other pages.
- One dominant action, docked low where the thumb is. Other actions are small and sit under it. Utilities (menu, sound, settings) are small icon buttons in the corners.
- The top bar looks the same in every state: a stat on the left, round progress in the centre, a stat on the right.
- The verdict is part of the scene, not a card with a button: a big tier word, the answer, the points, one dry line. The next prompt follows on its own after a beat.
- The answer box sits at the bottom with the timer on its left and the send button on its right.
- Other modes and past days are small buttons on the home screen, not a scroll.

## Principles

1. One screen, one job, one primary action. Everything else is smaller.
2. The scene fills the screen. Reading content never competes with it.
3. Every screen has a visible way home. No dead ends. Browser back moves one step.
4. Nothing clips, overlaps or hides behind a bar. If it does not fit, it scrolls inside its own panel, never the page behind it.
5. Same thing, same look, same place, on every screen.
6. Dry, short copy in sentence case. One verb per button.

## Tokens

Colours are the existing theme tokens (`theme.css`); no new colours.

| Role | Token | Value |
|---|---|---|
| Background | `--color-hb-bg` | #05080a |
| Panel | `--color-hb-panel` | #0d1511 |
| Line | `--color-hb-line` | #1d2a22 |
| Text | `--color-hb-fg` | #d8ffe6 |
| Muted text | `--color-hb-muted` | #9db8a6 |
| Primary | `--color-hb-green` / `--color-hb-phosphor` | #3dff7a / #8df7af |
| Secondary | `--color-hb-cyan` | #4de2ff |
| Send | `--color-hb-send` | #b0285f |
| Tiers | `--color-hb-tier-*` | hall, slop, baseline, fine, emergent, frontier |

Spacing (px, one scale only): 4, 8, 12, 16, 24, 32, 48. Page gutter 16 on phones, 24 from 768 up. No other numbers in margins or padding.

Type (mono, one family): 12 small, 14 body, 16 control, 20 verdict line, 28 verdict tier, 40 title. Line height 1.4 for body, 1.2 for large. Line length under 60 characters; the answer box and verdict never truncate with an ellipsis.

Radius: 8 for panels and buttons, 999 for pills. Tap target: at least 48 x 48 (up from 44).

Layout: a phone is one column. From 768 up the scene stays full width and the panels (verdict, recap, home actions) sit in a centred column no wider than 480. Use `100dvh` and the safe-area insets so the bottom bar never sits under a browser bar or home indicator.

## Buttons

| Kind | Look | Use |
|---|---|---|
| Primary | filled green, 56 high, full width in its panel | the one next action on a screen |
| Secondary | outlined cyan, 48 high | other real actions (View recap, Challenge a friend) |
| Quiet | text only with an underline on focus, 48 high hit area | links like How to play, Hall of Fame |
| Icon | 48 square, outlined | menu, sound, back |

Rules: one primary per screen. A disabled thing is never styled as primary; it is a plain note. Buttons in a row are the same height and align on the same baseline. Visible focus ring on every control.

## Flow map

```
Home --Begin training--> Play (7 rounds: prompt, answer, verdict)
  ^                         |
  |                         v
  +-----Home-------- Result (score, tier strip)
  |                    |  View recap
  +-----Home-------- Recap (answers, share) --Back to result--> Result

Reload anywhere: Home. A run in progress shows Resume. A finished day shows View result.
Browser back: Recap -> Result -> Home.
Menu (every screen): Home, How to play, Hall of Fame, Archive, About, Privacy, Sound.
```

## Screens

Home (phone):
```
 [menu]                    [sound]
                                
            HEBBEL
     think of a better answer
        (the mascot and net)
                                
 7 prompts - 25 seconds - one a day
 +------------------------------+
 |        Begin training        |   primary
 +------------------------------+
 [ View archive ] [ How to play ]    quiet row
 (Training party lives under Menu)
```
Rules, FAQ and the signal-tier guide move to their own pages (How to play). No scrolling on home.

Play, answering:
```
 Score 120      o o o . . . .      Charge 18%
                                   
         (the network, the mascot)
 +------------------------------+
 | Round 3 of 7                  |
 | Name a package registry       |
 +------------------------------+
 (24) [ type one answer     ] [Send]
```

Play, verdict (replaces the card; auto-advances after about 3 seconds, tap to skip):
```
         FINE-TUNED   +45
           "Qdrant"
   about 6% gave this answer
   Nice pick. The network takes notice.
                          [ Next ]
```
The explanation line is always shown in full, wrapped. The last round ends with "See result".

Result: score, the seven-tier strip, one primary "View recap", a secondary "Home".
Recap: back arrow top left, answers list open by default, share picture with the mascot fully visible for every tier, "Copy result" and "Challenge a friend", "Home".

## Build stages

1. Foundation: spacing and type tokens, the four button kinds, the page shell (top bar, bottom bar, safe areas, `100dvh`), a layout test at 360, 390, 430, 768, 1280 and 1440 px that fails on clipped or overlapping elements.
2. Home and the menu; rules, FAQ and tier guide move to How to play.
3. Play: answering and the new verdict with the auto-advance.
4. Result and recap, including the share picture fix (B-20).
5. The other pages and the passphrase gate page (B-25).

After each stage the assistant plays the live site end to end on a phone and a laptop size (`ops/qa-play-protocol.md`) and logs what is left in `ops/bugs-*.md`.

## Decisions (owner, 2026-12-03)

- Rules, signal tiers and FAQ move off the home page to the How to play page. Yes.
- After a verdict the next prompt follows after about 3 seconds; a tap skips the wait. Yes.
- "Training party" moves under Menu until it works, so home has one action. Yes.
- "Watch the fly-through" is removed from the game entirely: the button, its code path and its copy (How to play, FAQ, tests). The owner does not want it.
- Menu placement (decided by the assistant, 2026-12-03, stage 1 question): on every screen except play, Menu and sound sit in the top bar. During play the HUD owns the top, so Menu and Controls stay in the bottom dock where the thumb is.
