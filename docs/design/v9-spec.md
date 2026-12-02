# Hebbel v9 design spec for builders

Written for builders that cannot see images. Source of truth, in order: `ops/design-brief-v9.md` (copy), `docs/demo/hebbel-v9-design.html` (the "page": layout, sprites, sound, animation), decisions D-064, D-065 and D-066 in `ops/decisions.md`. Where this spec says "choice", the page gives no value and the planner chose one; builders may adjust it with a test that names the new value. Nothing here changes a contract or a game rule.

The one owner change to the page: **the system monospace everywhere**, including the HEBBEL title and every numeral. No wordmark image (the page's 48 by 9 PNG is not used), no pixel numerals. The font stack is the existing `--font-hb-mono` in `app/web/src/styles/theme.css`.

## 1. Design tokens

### Colours (page `:root`, already mostly in `theme.css`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#05080a` | page and world background |
| `--panel` | `#0d1511` | opaque panels |
| `--line` | `#1d2a22` | dividers |
| `--fg` | `#d8ffe6` | body text |
| `--muted` | `#9db8a6` | secondary text |
| `--green` | `#3dff7a` | accent, kicker, focus ring |
| `--cyan` | `#4de2ff` | timer, field border family, links on hover |
| `--hud-border` | `#29434a` | HUD and dock borders (square) |
| `--paper` | `#d5e7e4` | headings on the title and sections |
| `--phosphor` | `#8df7af` | brand, primary button fill, charge line |
| `--room` | `#0b151c` | recap frame |
| `--rail` | `#244449` | rules, menu keys, dialog dividers |
| send key | fill `#a12353`, border `#e6479a`, hover `#bf2e66`, text `#fff` | Send button only (magenta) |
| field border | `#2aa6c4` 2px, fill `#070d11` | answer field |
| warn | `#ffb347` | message line |

Tier colours (match `TIERS[*].color` in the contracts, which are frozen): hall `#e5484d`, slop `#a9825b`, baseline `#2fbf6a`, fine `#3b82f6`, emergent `#b57bff`, frontier `#f5c542`; signal lost `#859688`. Tier glow rgb on cards (`--rc`): hall `255,79,216`, slop `170,150,118`, baseline `47,191,106`, fine `61,255,122`, emergent `77,226,255`, frontier `255,233,160`, lost `157,184,166`.

### Spacing, borders, radii

- Square corners on the HUD, dock, prompt card, buttons, dialogs and result card (`border-radius:0`). Only the timer is round. The page's `.glass` radius of 10 px is overridden to 0 by the later rules.
- Border widths: panels 1 px, answer field 2 px, primary and plain buttons 1 px, dialog 1 px with a hard offset shadow `5px 5px 0 #09121a`, primary title button shadow `3px 3px 0 #2b684b`.
- Page padding: 16 px sides (14 px at 760 and below); section gap 26 px; dock bottom gap 12 px plus `env(safe-area-inset-bottom)`.
- Touch targets: at least 44 px (title actions 53 px on desktop, 44 px at 680 and below).

### Type scale (all monospace)

| Role | Desktop | Phone (max-width 760) |
|---|---|---|
| Title wordmark HEBBEL | choice: `clamp(40px, 8vw, 72px)`, weight 700, letter-spacing `.12em`, colour `--phosphor` | `clamp(34px, 12vw, 48px)` |
| Headline (h1) | `clamp(19px, 2.4vw, 30px)`, letter-spacing `-.035em`, `--paper` | same clamp |
| Opening line | `clamp(13px, 1.35vw, 16px)`, line-height 1.65, `#b0c6bf`, max 44ch | 15.5px, max 38ch |
| Game facts line | 11px, letter-spacing `.08em`, `#a8bfb7` | same |
| Section h2 | `clamp(21px, 2.6vw, 30px)`, letter-spacing `-.04em` | 19px |
| HUD value | 22px, `--cyan` | `clamp(18px, 5.6vw, 26px)` (18px at 760 and below) |
| HUD label | 10px uppercase, letter-spacing `.14em`, `--muted` | `clamp(10px, 2.8vw, 12px)` |
| Prompt text | `clamp(18px, 3.4vw, 26px)`, line-height 1.25 | `clamp(20px, 6.2vw, 28px)` |
| Kicker | 11px uppercase, letter-spacing `.2em`, `--green` | 12px |
| Answer field | 16px | 16px |
| Send | 13px, letter-spacing `.14em` | same |
| Card tier | `clamp(17px, 1.7vw + 4px, 24px)` uppercase, letter-spacing `.07em` | `clamp(19px, 6vw, 26px)` in the sheet |
| Card answer | 16px | `clamp(16px, 4.6vw, 19px)` |
| Card points | 11.5px | `clamp(13px, 3.7vw, 15px)` |
| Card line | 12px | 15px |
| Recap score | `clamp(46px, 8vw, 92px)`, weight 800, letter-spacing `-.06em` | same clamp |
| Body, FAQ answer | 13px | 13.5 to 15.5px |

Numerals use the same monospace; no `font-variant` tricks, no pixel font.

### Scanlines, glow, vignette

- Scanlines on the game surface: `repeating-linear-gradient(0deg, transparent 0 3px, #05080a52 3px 4px)` at opacity `.3` (title board uses `#03070e66` at full opacity). `pointer-events:none`.
- Vignette: radial, transparent to 50 percent, `rgba(0,0,0,.8)` at the edge, opacity `.35`.
- Glow: local only, where the signal lands. Card glow `box-shadow: 0 0 40px rgba(var(--rc), .18)` is dropped on the square cards (page sets `box-shadow:none`); the tier name keeps `text-shadow: 0 0 14px rgba(var(--rc), .5)` outside the phone sheet (none in the sheet). Title mascot: `filter: drop-shadow(0 0 14px #44f59160)`. Send and primary hover: flat colour change, no glow.
- Reduce effects (the setting or `prefers-reduced-motion`): no scanline animation (there is none), no blink, no card bob, no pulse, no shake, no countdown wait, no title fade (transition `none`).

## 2. Title screen

Layers inside the hero (position relative, height `100dvh`, min-height 510 px, 400 px in landscape under 560 px high), bottom to top:

1. `title-board`: absolute inset 0, background `#080f16`, fades in `opacity 0 to 1` over `.7s ease`; `.88` while starting. Contains `board-art` (the raster, `background-size:100% 100%`, `image-rendering:pixelated`), the pulse, the pixel station, and a scanline `::after`.
2. Site bar (brand left, nav right): width `min(1160px, 100% - 56px)`, min-height 65 px (55 px at 760 and below), bottom border `#39615e80`. Brand: monospace text "Hebbel" 17 px, weight 700, `--phosphor`, preceded by a 7 px green square with four 4 px arms (a plus). Nav: How to play, Hall of Fame, Menu key (38 px high, border `--rail`, fill `#0c1820`, text `--cyan`).
3. Intro block (`playIntro`): wordmark, h1, opening line, two actions, facts line.

### Desktop (above 680 wide)

- Intro block: left `max(28px, (100% - 1160px)/2)`, top 50 percent, `translateY(-45%)`, width `min(530px, 48%)`.
- Stack order: wordmark, headline "Think of a better answer.", body, actions (Begin training primary, Training Party plain), facts line "7 prompts / 25 seconds each".
- Pixel station: left 75.2 percent, top 58 percent, `translate(-50%, -100%)`; mascot box `clamp(65px, 7.1vw, 108px)` square in the page. **Override: the drawn head must be at least 56 CSS px (section 4), so the box is `max(that, 108px)` for a 5 cell head is not required; the rule is the drawn bounding box.** Under it the pad: `clamp(83px, 10vw, 132px)` by 12 px, fill `#111f25`, border 2 px `#6d4d59` (bottom `#412d3d`), shadow `0 4px 0 #241d29`.
- Pulse: 7 by 7 px square, fill `#f099ae`, glow `0 0 10px #ec638599`, starts left 62 percent, top 66.4 percent, animation `boardPulse 5s steps(14,end) infinite`.

### Phone (680 wide and below)

- Intro block: left 18 px, top 20 percent, width `100% - 36px`, no transform. Title and both buttons sit above the mascot and both play entries are in the first view.
- Wordmark width equivalent: 72 percent of the block, max 276 px.
- Opening line max 38ch, margin-bottom 13 px. Action gap 7 px; buttons 11 px text, padding 8 px 9 px, min-height 44 px.
- Pixel station: left 62.2 percent, top 74 percent. Pulse: left 43 percent, top 81 percent. Under 590 px high: intro top 100 px, station left 75 percent top 89 percent.
- Short desktop (under 590 px high, above 680 wide): intro top 50 percent, wordmark max 300 px.

### Menu dialog

Native `dialog`, width `min(520px, 100% - 26px)`, padding 25 px, border 1 px `#5d9398`, fill `#0d1822`, backdrop `#02060cd9`, close key 38 px square top right. Heading "Menu" 24 px `--phosphor`. Two-column grid of 8 px gap. Item order: Resume (only with an active run), Begin training (primary), Training Party (unavailable), How to play, Hall of Fame, Settings, FAQ, Back to title. Note under the grid, only while a round is live: "The round clock keeps running while the menu is open."

## 3. The circuit board

The page draws the board as two **raster PNGs** (data URLs on `.board-art`, lines 466 and 467 of the page). They are not generated by code, so the spec does not invent a generator.

| Asset | Pixel size (read from the PNG header) | Used |
|---|---|---|
| desktop board | 230 by 128, RGB 8 bit | above 680 wide |
| phone board | 90 by 142, RGB 8 bit | 680 wide and below |

Rules for the builder:

- Extract both data URLs verbatim into `app/web/public/` (names in task P1-74). Do not re-encode. A Vitest decodes the PNG header and asserts 230 by 128 and 90 by 142.
- Render with `background-size:100% 100%; image-rendering:pixelated`. The grid is therefore the image pixel grid; one board cell is one source pixel, scaled up crisp. On a 1440 by 900 screen the desktop board scales about 6.3 by 7.0 per source pixel (stretched, as the page does).
- Look, from the brief: near-black blue-green ground, a few square-cornered copper traces leading toward the mascot pad and ending in dark sockets, the rest of the board dark enough that the player can tell what is yet to light up. The wordmark and buttons sit in a quiet dark patch (left half on desktop, upper area on phone).
- Pulse: one 7 px pulse that gets almost all the way to the pad then fades: keyframes `0%,9% {opacity 0; translateX(0)} 22% {opacity 1} 62% {opacity 1} 81%,100% {opacity 0; translateX(7vw)}`, 5 s, 14 steps. It is a CSS animation on a DOM square, not part of the PNG.
- On Begin training: the title gets class `starting`; the pulse runs `titleStart .4s ease-out both` (from left 40 percent top 60 percent to left 75 percent top 56 percent, opacity 1); after 420 ms the run starts, the board fades (`.7s`) and the existing network shows behind it. With reduce effects the 420 ms wait and the pulse are skipped.
- The board is allowed on the title only (D-065 item 3). It is mounted only while no run is in progress. It lives under `app/web/`, never under `app/packages/renderers/canvas/` (the `no-circuit.test.ts` scan of that package must keep passing).
- Public path: assets are referenced through `import.meta.env.BASE_URL` so the static demo under `/fly-through-demo/` loads them.

## 4. Mascot sprites and faces

The sprite is a list of rectangles on a **9 by 9 cell grid** (`x, y, w, h, fill`; fractional values are sub-cell marks). Palette per mood:

| Mood | G (body) | L (top row) | D (bottom row) |
|---|---|---|---|
| default and most | `#3dff7a` | `#8dffb4` | `#1fbf57` |
| sleep, sad | `#2f8f5b` | `#3fae72` | `#226b44` |
| dim | `#3d5a4b` | `#4f6e5e` | `#2c4237` |
| joy (happy), excited, smug | `#7dffa6` | `#d2ffe0` | `#3dff7a` |

Constants: K (eyes, mouth) `#07100b`, GOLD `#ffe9a0`, TEAR `#4de2ff`, TONGUE `#ff7a9a`, WHITE `#eafff2`.

### Head per stage

Body cells are 1 by 1. The top row is L, the bottom row D, the rest G. Corner cells are skipped where noted.

| Page stage | Name | Body x range | Body y range | Skipped corners | Extra |
|---|---|---|---|---|---|
| 0 | init | single cell at (4,4) | | | **fails D-064** |
| 1 | tiny | 3 to 5 | 3 to 5 | none | eye bars only, no mouth: **fails D-064** |
| 2 | small | 2 to 6 | 2 to 6 | (2,2) (6,2) (2,6) (6,6) | none |
| 3 | large | 1 to 7 | 1 to 7 | (1,1) (7,1) (1,7) (7,7) | antenna: cell (4,0) in G |
| 4 | frontier | 1 to 7 | 1 to 7 | same as 3 | crown: cells (2,0) (4,0) (6,0) in GOLD |

D-064 item 1 requires, at every stage, a head of at least 5 by 5 cells, two separate eye cells and a mouth cell. Page stages 0 and 1 fail that, so **the real game maps its five stages like this (choice, replaces the P1-68 grids):**

| Real stage (from `stageFor`) | Grid used |
|---|---|
| 0, 1, 2 | page stage 2 (5 by 5 head, corners skipped) |
| 3 | page stage 3 |
| 4 | page stage 4 |

Stage growth is then read from the sprout and crown at stages 3 and 4, from the world, and from **pixel charge brightness**: the page draws the mascot with `filter: brightness(.74 + .44 * clamp(runScore / 700))` (0.74 at score 0, 1.18 at 700). Keep that. Mood palettes still apply on top.

### Features per mood (exact, from the page `mascotCells`)

Variables: stage 2 (small): `ey = 3`, `eh = 1`, `my = 4.9`, `tx = 6.5`. Stage 3 and 4 (big): `eh = 2`, `my = 5.3`, `tx = 7.4`. `lx = 3`, `rx = 5`. `K` fills unless said.

- eyesOpen(dy, dx): rects `(lx+dx, ey+dy, 1, eh)` and `(rx+dx, ey+dy, 1, eh)`.
- eyesShut: `(lx, ey+eh*.5, 1, .35)` and `(rx, ey+eh*.5, 1, .35)`.
- eyesHalf: `(lx, ey+eh*.45, 1, eh*.55)` and `(rx, ey+eh*.45, 1, eh*.55)`.
- eyesHappy, for x in lx, rx: `(x-.2, ey+.5, .4, .4)`, `(x+.2, ey+.1, .6, .4)`, `(x+.8, ey+.5, .4, .4)`.
- eyesSpiral, for x in lx, rx: `(x-.15, ey-.15, 1.3, 1.3)` K, `(x+.1, ey+.1, .8, .8)` G, `(x+.3, ey+.3, .4, .4)` K.
- sparkle(x, y, c): `(x+.3, y, .3, 1, c)` and `(x, y+.35, 1, .3, c)`.

| Mood (page name) | Contract mood | Cells after the head |
|---|---|---|
| awake (default) | `awake` | eyesOpen; mouth `(3,my,1,.3)`, `(4,my+.3,1,.3)`, `(5,my,1,.3)` |
| listen | `listen` | eyesOpen(-.25, 0); mouth `(4, my-.1, 1, .8)` |
| think | `think` | eyesOpen(-.4, .3); mouth `(4.2, my+.2, 1.5, .3)`; thought dots L `(tx, 1.1, .5, .5)` and `(tx+.8, .4, .4, .4)` |
| joy | `happy` | eyesHappy; mouth `(3, my-.3, 3, 1.3)`; tongue `(3.5, my+.4, 2, .6)` TONGUE |
| excited | `happy` with `strong` | joy cells plus `sparkle(.1, 1.2, WHITE)` and `sparkle(tx+.2, 2.2, GOLD)` |
| smug | `smug` | eyesHalf; mouth `(3.5, my+.2, 2, .3)` and `(5.4, my-.1, .6, .3)`; `sparkle(tx, .7, GOLD)` |
| meh | `meh` | eyesHalf; mouth `(3, my+.2, 3, .3)` |
| dizzy | `dizzy` | eyesSpiral; zigzag mouth `(3,my+.2,.75,.3)` `(3.75,my+.5,.75,.3)` `(4.5,my+.2,.75,.3)` `(5.25,my+.5,.75,.3)`; tear `(tx-.2, 2.2, .45, .8)` TEAR |
| sad | `sad` | eyesOpen; mouth `(3,my+.45,1,.3)` `(4,my+.15,1,.3)` `(5,my+.45,1,.3)`; tear `(lx-.65, ey+eh, .5, .8)` TEAR |
| dim | `dim` | eyesShut; mouth `(3.5, my+.3, 2, .3)` |
| sleep | `sleep` | eyesShut only |

The real contracts name the moods `awake, listen, think, happy, smug, meh, dizzy, sad, dim, sleep`. Keep them (do not add `joy` or `excited`; use `happy` plus `strong`). The renderer's `mascot.ts` also has bigger sparkles for the strong face (sizes 1.4); that keeps the pairwise-difference test passing and is allowed to stay.

Mood per tier (result card and tunnel): hall dizzy, slop meh, baseline meh, fine happy, emergent happy strong (excited), frontier smug, signal lost sad (card; the page uses dim for lost, the P1-68 decision keeps sad: choice, either is allowed if both differ from every other mood).

Blink: eyes half for 45 ms, shut until 125 ms, half until 170 ms; sometimes a second blink 260 to 420 ms (halves at 260 to 300 and 380 to 420, shut between). Interval `1800 + random * 3200` ms after the last blink ends, 20 percent double. No blink for joy, excited, dizzy, sleep, dim, and none with reduce effects. The title mascot blinks by swapping the sprite for 135 ms every 4100 ms.

### Size rule (the D-064 fix)

- `MIN_HEAD_PX = 56`. The drawn bounding box of the lit cells must be at least 56 CSS px wide and tall, at every stage, on every surface.
- Head width in cells: 5 for the stage 2 grid, 7 for stages 3 and 4. So the cell size is at least `56 / 5 = 11.2` px (use 12) for stages 0 to 2 and `56 / 7 = 8` px for stages 3 and 4.
- Size by the drawn cells, never by the SVG viewBox. The page's own sizes (card SVG 60 px, title 90 px, phone `clamp(58px, 18vw, 82px)`) draw a 5 cell head at 33 to 50 px and do **not** meet the rule: override them. Minimum SVG box for the 9 cell viewBox with a 5 cell head: `9 * 12 = 108` px, or crop the viewBox to the head bounding box.
- Surfaces: overview (renderer `layout.ts` cell size and boost), tunnel arrival (`TRAVELLER_SPAN`, `face-texture.ts`), result card (`Mascot.tsx`, default size 72 today), title pad.
- Two copies of `mascotCells` exist (renderer `mascot.ts` and web `Mascot.tsx`). A parity test requires identical grids for every stage, mood, blink and strong value.

## 5. Sound design

Already ported: `app/web/src/audio/palettes.ts` matches the page. The page's engine:

- Chain: voice, stereo pan (clamped to plus or minus .85), bus, high-pass 280 Hz Q .7, low-pass per palette Q .5, compressor (threshold -12 dB, knee 4, ratio 12, attack .002, release .12), master gain .85, destination. Reverb send per palette into a convolver (seeded noise impulse, 2 channels) back into the high-pass.
- Phone speakers: every cue lives between about 400 Hz and 4 kHz.
- Palettes (lp Hz, reverb seconds, reverb decay, wet, note level, note decay seconds): glass bell 7000, 1.5, 3, .2, .25, .30; kalimba pluck 4800, 1.1, 3.2, .15, .26, .26; retro chip 5600, .5, 4.5, .07, .22, .16.
- Notes: C5 = 523.25 Hz; ladder in semitones `[0,2,4,7,9,12,14,16,19,21,24]` (major pentatonic, climbing along the path); dead end steps down `[7,4,2,0,-3,-5]`. At least 70 ms between connection notes.

| Event | Notes, level, duration |
|---|---|
| neuron (each connection) | ladder note `i`, level `note` (hall x .85), decay `decay` (hall x .7), pan from the neuron; hall notes through a 1100 Hz low-pass |
| chord on result | slop `[7]`, baseline `[0,7]`, fine `[0,4,7]`, emergent `[0,4,7,12]`, frontier `[0,7,12,16,19]`; level `note * .95 / sqrt(n)`; stagger .06 s kalimba (.07 frontier), .035 other palettes (.045 frontier); decay x `{slop 1.5, baseline 2.5, fine 3, emergent 3.2, frontier 4}` |
| deadend | notes 392 Hz at `note*.9`, decay .2, then 311 Hz at `note*.8`, .12 s later, decay .26, muffled |
| lost | 659, 523, 440 Hz, .15 s apart, level `note*.6`, decay `decay*1.4`, muffled |
| whoosh | band-pass noise, 600 Hz rising to 2400 Hz over 85 percent of `max(.6 s, flight ms)`, gain .0001 to .03 at 35 percent, then back to .0001; Q 1.2 |
| boing (mascot hop) | sine 300 to 700 Hz in .06 s, then to 400 Hz by .26 s; gain .5 * note * 1.05 over .28 s |

Mascot voices (`[f0, f1, duration s, level, delay s, vibrato Hz, vibrato depth Hz]`):

| Voice | Tones |
|---|---|
| listen | `[600,900,.12,.5,0]` |
| think | `[523,587,.1,.32,0]` |
| joy | `[784,880,.08,.5,0,16,10]`, `[988,1109,.11,.5,.09,16,12]` |
| excited | `[880,920,.07,.45,0]`, `[1109,1150,.07,.45,.065]`, `[1319,1370,.08,.45,.13]`, `[1760,1740,.12,.2,.2]` |
| smug | `[494,466,.13,.5,0]`, `[392,415,.2,.5,.15]` |
| meh | `[392,384,.17,.45,0]` |
| dizzy | `[880,440,1.0,.42,0,8,30]` |
| sad | `[660,440,.45,.42,0,6,8]` |
| dim | `[523,330,.5,.32,0,5,6]` |

Voice rules: one voice per 400 ms (paired boing and mood voice excepted, mood delayed .3 s); skipped while the tunnel whoosh is above half speed; gain .35 instead of 1 within 1500 ms of a result chord; low-pass 2600 Hz on every voice. Sound starts only after a user gesture (a silent one-sample buffer unlocks iOS).

**Defaults:** the real game keeps Kalimba and its own sound default (P1-62). The page falls back to Retro with sound off; do not copy that. Cue order is unchanged from P1-58 and P1-59.

## 6. Animations

| Name | Timing and easing |
|---|---|
| title fade | `opacity .7s ease` |
| title start pulse | `.4s ease-out both`, then start at 420 ms |
| title pulse loop | `5s steps(14,end) infinite` |
| card in (desktop) | `cardIn .45s ease-out both`: from `opacity 0, translate(-50%,-46%)` |
| sheet in (phones, short screens) | `sheetIn .32s cubic-bezier(.2,.8,.2,1) both`: from `opacity 0, translateY(18px)`; landscape variant `sheetInX` from `translate(-50%,24px)` |
| toast in | `.5s ease-out both`, from `translate(-50%,-8px)` |
| card icon bob | `3.4s ease-in-out infinite`, `translateY(0 to -2px)`; hallucination sways `2.6s` plus or minus 4 degrees; none in the sheet |
| hallucination glitch | `.9s steps(2,end) infinite` on the tier name, with 2 px cyan and magenta text-shadow split |
| answer shake | `.4s`: 0, -5, 5, -3, 3, 0 px |
| hot button pulse | `1.4s ease-in-out infinite`, green shadow up to `0 0 14px .45` |
| blink cursor | `1s steps(2,start) infinite` |
| dock fades while the tunnel runs | `opacity .45s ease`, `translateY(10px)` |
| mascot arrival | squash .14 s, hop to .52 s (rise 1.7 cells, `sin`), landing spring `settle(k-.52, .2, 19, 5.5)`; total 1.2 s; scale on feed pop `.6 to 1.25 to 1` over 600 ms |
| mood accents | each mood enters with a `settle` spring then a slow loop; joy and excited bounce, smug tilts, dizzy sways (amplitude decays `exp(-.9 m)`), meh sags, think nods, listen perks; none with reduce effects |
| smooth scroll | `scroll-behavior: smooth`; none with reduced motion |

Tunnel timing and the network renderer stay as built (P1-41, P1-42, P1-70, P1-71). The page's per-tier flight values (`FX` table) are reference only.

## 7. Screens and states mapped to components

| Screen or state | Component today | Task |
|---|---|---|
| Title, menu | new `TitleScreen.tsx` (replaces the intro `Panel` in `PlayView.tsx`) | P1-74 |
| Readying countdown "Training starts in {seconds}" | `PlayView.tsx` (new state between intro and first prompt) | P1-76 |
| Loading "Booting…", error and retry | `PlayView.tsx` `Center` | P1-76 |
| HUD: round, score, pixel charge, strip | `Hud.tsx`, `hudData` in `PlayView.tsx` | P1-76 |
| Prompt card, first-round hint | `PromptCard.tsx` | P1-76 |
| Answer field, Send, timer, holds | `InputBar.tsx`, `PromptDock` in `PlayView.tsx` | P1-76 |
| Result card (sheet), announcer | `ResultCard.tsx`, `tiers.ts` | P1-78 |
| Mascot (card, overview, tunnel, title) | `Mascot.tsx`, renderer `mascot.ts`, `layout.ts`, `tunnel/` | P1-73 |
| Settings drawer, confirmations | `Controls.tsx` | P1-77 |
| Run recap, copy result, challenge, recipient screen | `epoch_end` panel in `PlayView.tsx`, `ShareSection.tsx`, `share-text.ts`, `ShareCard.tsx`, `challenge.ts` | P1-79 |
| How to play, FAQ page and JSON-LD | `how-to-play.astro`, `site.ts` | P1-75 |
| Landing sections | `Landing.tsx`, `LandingRecap.tsx`, `index.astro` | P1-80 |
| Hall of Fame, personal best | `HallOfFame.tsx`, `personal-best.ts` | P1-81 |
| Sound and voices | `audio/`, `play/audio-cues.ts` | P1-82 |
| Static demo build | `game/api/`, `astro.config.mjs`, `Base.astro` | P1-83 |
| Wiring audit | tests only | P1-84 |
| Watch the fly-through (sample run) | new in-island driver | P1-85 |
| Training Party | unavailable entry only (title, menu); no lobby | P1-74 |

HUD at 760 and below: two small boxes (Score left, Pixel charge right) around the strip and the "Round n / 7" counter; at 360 wide nothing overlaps the prompt card. Round and strip stay in play order.

## 8. Copy mapping and deviations

All copy comes from the tables in `ops/design-brief-v9.md`. Sentence case, no spaces around dashes and slashes. Deviations, each forced by the real game (all flagged to the owner, none changes a contract or a rule):

| Brief | Real game | Why |
|---|---|---|
| Points 5, 20, 45, 70, 100, maximum 700, charge as percent | Same. `TIERS.points` already hold these values | Display only: drop "B", weight and loss from the card and HUD; charge is `round(run score * 100 / 700)` |
| "Answer missing from the list: That answer isn't on this round's list. Try another." | Keep the locked "no signal. try again" (CLAUDE.md rule, `NO_SIGNAL_MESSAGE`) | The judge never says an unfair zero; the brief line describes the demo's local list |
| "Did you mean {suggestion}?" | Dormant | The game offers no suggestion |
| Train again, Restart run | Omitted in live play | One run per day: a finished day reopens at the recap and the server locks results |
| "Leave this run? Your current run will be lost." | Not shown | Progress saves per prompt and resumes. Back to title is allowed; the title shows Resume |
| "{player} scored {score}" | "A friend scored {score}" | The challenge payload has no name; adding one changes a frozen contract |
| "Same seven prompts" | Only when the challenge day equals the player's day (`compareRuns().sameDay`) | The controller loads today's day |
| `?beat=` link | Keep the P1-46 `#c=` fragment link | Fragment is never sent to a server; points are recomputed from tiers |
| Personal best "on this set" | Best finished day on this device, derived from `history` | No stored shape change; per-set comparability needs a contract change |
| Training Party, public Hall of Fame | Shown unavailable | Backend and privacy work (D-065 item 6) |

## 9. Static demo (v1 tonight)

A build with `PUBLIC_STATIC_DEMO=1` replaces the network calls with an in-browser stand-in using only the fixture day (`content/fixtures/`) and the dev stub rules. A visible line says it is a demo with sample prompts. Base path is configurable (`/fly-through-demo/`). The accepted answers of the fixture day ship in the browser **in this build only**; a test must prove the normal build contains none of it and that the flag cannot be combined with an indexable or production build. Details in task P1-83.

## 10. Open questions for the owner

1. A repeat run on the same day (Train again, Restart run) needs controller and server-lock changes. Wanted, as a practice mode?
2. Named challengers need a contract change (`ChallengePayloadSchema`). Wanted?
3. Hall of Fame comparability by prompt set and scoring version needs a player-state contract change. Wanted?
4. The mascot floor: real stages 0 to 2 share the page's stage 2 head. Growth reads from brightness, sprout and crown. Acceptable?
