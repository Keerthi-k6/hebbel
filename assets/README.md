# Hebbel assets

Everything here was generated from `../tools/pixel_gen.py`. To regenerate the SVGs and PNGs, install Pillow (`pip install pillow`) and run `python3 tools/make_assets.py`.

## The mascot

A single pixel character: a nine-cell wide rounded square with two pixel eyes. In the game it sits at the output of the model, so you see the network feeding it. Always scale it by whole pixels per cell so the edges stay sharp.

| Tier | Look | Base color |
|---|---|---|
| Hallucination | Glitching, broken cells, magenta and cyan noise | `#ff4fd8` |
| Slop | Coarse 3x3 blocks, no eyes, grey-brown | `#8c7e66` |
| Baseline | Full sprite, half-open eyes, dim green | `#2f8f5b` |
| Fine-tuned | Full sprite, open eyes, bright green | `#3dff7a` |
| Emergent | Cyan, eye highlights, a few sparkles | `#4de2ff` |
| Frontier | Gold and white, more sparkles, strongest glow | `#ffe9a0` |

The default brand mascot is the Fine-tuned version.

## Folders

- `mascot/svg`: one SVG per tier, transparent background.
- `mascot/png`: the brand mascot at 9, 18, 36, 72, 126, 252 and 504 px (1, 2, 4, 8, 14, 28 and 56 px per cell), favicons at 16 and 32 px, a 512 px round avatar, a 512 px app icon, one PNG per tier, and `tiers-overview.png`.
- `network`: one SVG per tier showing the small network feeding the mascot.
- `sheets/mascot-sheet.html`: the three canvas artboards as one static page. Open it in a browser.
- `tokens.json`: colors, tier values and fonts in one place.

## Notes

- The 16 px favicon is the mascot at one pixel per cell, centered. Check it in a real browser tab and adjust if it looks too small.
- The glow effects on the web demo come from CSS and are not baked into the SVG or PNG files.
- Fonts (Press Start 2P, VT323, JetBrains Mono) load from Google Fonts. Check their licenses before shipping.
