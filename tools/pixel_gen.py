"""Pixel mascot and network generator for Hebbel. Pure Python, no dependencies.

mascot_inner(tier, cell) returns SVG rect markup for the mascot at a tier.
network_svg(tier, label) returns a small network plus mascot panel.
Tiers: hall, slop, baseline, fine, emergent, frontier.
"""
import random, math

PAL = {
    "hall":     dict(base="#ff4fd8", light="#ff9cec", dark="#b0129a"),
    "slop":     dict(base="#8c7e66", light="#8c7e66", dark="#6f634f"),
    "baseline": dict(base="#2f8f5b", light="#3fae72", dark="#226b44"),
    "fine":     dict(base="#3dff7a", light="#8dffb4", dark="#1fbf57"),
    "emergent": dict(base="#4de2ff", light="#a6f2ff", dark="#1fa8c4"),
    "frontier": dict(base="#ffe9a0", light="#ffffff", dark="#e6c35c"),
}
EYE = "#07100b"

# 9x9 body: rows 1..7, rounded corners
def body_cells():
    cells = []
    for r in range(1, 8):
        if r in (1, 7):
            cols = range(2, 7)
        else:
            cols = range(1, 8)
        for c in cols:
            cells.append((c, r))
    return cells

def rect(x, y, w, h, fill, extra=""):
    return f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" fill="{fill}"{extra}/>'

def mascot_inner(tier, cell, ox=0, oy=0, seed=1):
    """Return svg rect markup for the mascot at the given tier, cell size in px, offset ox, oy."""
    p = PAL[tier]
    out = []
    if tier == "slop":
        # coarse: 3x3 blocks, plus shape, no eyes
        blocks = [(1, 0), (0, 1), (1, 1), (2, 1), (1, 2)]
        for bx, by in blocks:
            fill = p["dark"] if by == 2 else p["base"]
            out.append(rect(ox + bx * 3 * cell, oy + by * 3 * cell, 3 * cell, 3 * cell, fill))
        return "".join(out)
    if tier == "hall":
        r = random.Random(seed)
        shift = {row: r.choice([-1, 0, 0, 1]) for row in range(1, 8)}
        for (c, row) in body_cells():
            if r.random() < 0.14:
                continue
            fill = p["light"] if row == 1 else (p["dark"] if row == 7 else p["base"])
            out.append(rect(ox + (c + shift[row]) * cell, oy + row * cell, cell, cell, fill))
        # glitch eyes: bright cells, offset
        out.append(rect(ox + 3 * cell, oy + 3 * cell, cell, cell, "#ffffff"))
        out.append(rect(ox + 5 * cell, oy + 4 * cell, cell, cell, "#07100b"))
        out.append(rect(ox + 5 * cell, oy + 3 * cell, cell, cell, "#4de2ff"))
        out.append(rect(ox + 0 * cell, oy + 5 * cell, cell, cell, "#4de2ff"))
        out.append(rect(ox + 8 * cell, oy + 2 * cell, cell, cell, "#ffffff"))
        return "".join(out)
    # regular tiers
    for (c, row) in body_cells():
        fill = p["light"] if row == 1 else (p["dark"] if row == 7 else p["base"])
        out.append(rect(ox + c * cell, oy + row * cell, cell, cell, fill))
    # eyes
    if tier == "baseline":
        out.append(rect(ox + 3 * cell, oy + 4 * cell, cell, cell, EYE))
        out.append(rect(ox + 5 * cell, oy + 4 * cell, cell, cell, EYE))
    else:
        out.append(rect(ox + 3 * cell, oy + 3 * cell, cell, 2 * cell, EYE))
        out.append(rect(ox + 5 * cell, oy + 3 * cell, cell, 2 * cell, EYE))
        if tier in ("emergent", "frontier"):
            hl = "#ffffff"
            out.append(rect(ox + 3.5 * cell, oy + 3 * cell, 0.5 * cell, 0.5 * cell, hl))
            out.append(rect(ox + 5.5 * cell, oy + 3 * cell, 0.5 * cell, 0.5 * cell, hl))
    # sparkles
    if tier == "emergent":
        for (c, row) in [(0, 2), (8, 5), (7, 0)]:
            out.append(rect(ox + c * cell, oy + row * cell, cell, cell, p["light"]))
    if tier == "frontier":
        for (c, row) in [(0, 1), (8, 3), (7, 0), (0, 6), (8, 7), (1, 8)]:
            out.append(rect(ox + c * cell, oy + row * cell, cell, cell, p["light"]))
    return "".join(out)

GLOW = {
    "hall": "drop-shadow(0 0 4px #ff4fd8)",
    "slop": "none",
    "baseline": "none",
    "fine": "drop-shadow(0 0 6px rgba(61,255,122,0.55))",
    "emergent": "drop-shadow(0 0 8px rgba(77,226,255,0.7))",
    "frontier": "drop-shadow(0 0 10px rgba(255,233,160,0.9))",
}

def mascot_svg(tier, cell, label, seed=1, glow=True, extra_style=""):
    size = 9 * cell
    g = GLOW[tier] if glow else "none"
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}" '
            f'shape-rendering="crispEdges" role="img" aria-label="{label}" '
            f'style="display:block;filter:{g};{extra_style}">{mascot_inner(tier, cell, seed=seed)}</svg>')

# network panel -------------------------------------------------------------
NET = {
    #         nodes, node px, edge width, edge opacity
    "hall":     (4, 6, 0.8, 0.45),
    "slop":     (2, 10, 0.6, 0.3),
    "baseline": (3, 8, 0.7, 0.4),
    "fine":     (4, 6, 0.8, 0.5),
    "emergent": (5, 5, 1.0, 0.6),
    "frontier": (6, 4, 1.0, 0.7),
}
LAYER_X = [14, 46, 78, 110]

def network_svg(tier, label, seed=7):
    n, npx, ew, eo = NET[tier]
    p = PAL[tier]
    r = random.Random(seed)
    W = H = 176
    layers = []
    for lx in LAYER_X:
        ys = [24 + i * (128 / max(n - 1, 1)) for i in range(n)] if n > 1 else [88]
        pts = []
        for y in ys:
            if tier == "hall":
                if r.random() < 0.3:
                    continue
                pts.append((lx + r.randint(-4, 4), y + r.randint(-5, 5)))
            else:
                pts.append((lx, y))
        layers.append(pts)
    mcell = 4
    mx, my = 128, 88 - (9 * mcell) / 2
    target = (mx + 3 * mcell, 88)
    out = []
    edge_col = p["base"]
    dash = ' stroke-dasharray="3 3"' if tier == "hall" else ""
    lines = []
    for a, b in zip(layers, layers[1:]):
        for (x1, y1) in a:
            for (x2, y2) in b:
                lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}"/>')
    for (x1, y1) in layers[-1]:
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{target[0]:.1f}" y2="{target[1]:.1f}"/>')
    out.append(f'<g stroke="{edge_col}" stroke-width="{ew}" stroke-opacity="{eo}"{dash} fill="none">{"".join(lines)}</g>')
    glow = GLOW[tier] if tier in ("emergent", "frontier", "hall", "fine") else "none"
    nodes = []
    for pts in layers:
        for (x, y) in pts:
            nodes.append(rect(x - npx / 2, y - npx / 2, npx, npx, p["base"]))
    out.append(f'<g style="filter:{glow}">{"".join(nodes)}</g>')
    if tier == "hall":
        for _ in range(4):
            y = r.randint(10, 160)
            x = r.randint(0, 90)
            w = r.randint(30, 80)
            col = r.choice(["#ff4fd8", "#4de2ff"])
            out.append(rect(x, y, w, 2, col, ' fill-opacity="0.55"'))
    out.append(f'<g style="filter:{GLOW[tier]}">{mascot_inner(tier, mcell, ox=mx, oy=my, seed=seed)}</g>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
            f'shape-rendering="crispEdges" role="img" aria-label="{label}" style="display:block">{"".join(out)}</svg>')
