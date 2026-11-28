"""Regenerate the mascot SVG and PNG assets. Needs Python 3 and Pillow (pip install pillow).

Run from anywhere:  python3 tools/make_assets.py
Writes into assets/mascot and assets/network.
"""
import re
from pathlib import Path
from PIL import Image, ImageDraw
from pixel_gen import PAL, mascot_inner, network_svg

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "assets"
TIERS = ["hall", "slop", "baseline", "fine", "emergent", "frontier"]
NAMES = {"hall": "Hallucination", "slop": "Slop", "baseline": "Baseline",
         "fine": "Fine-tuned", "emergent": "Emergent", "frontier": "Frontier"}
RECT = re.compile(r'<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[0-9a-fA-F]+)"')


def mascot_svg(tier, cell=16):
    size = 9 * cell
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}" '
            f'shape-rendering="crispEdges" role="img" aria-label="Hebbel mascot, {NAMES[tier]} tier">'
            f'{mascot_inner(tier, cell, seed=1)}</svg>\n')


def mascot_png(tier, cell):
    size = 9 * cell
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for x, y, w, h, fill in RECT.findall(mascot_inner(tier, cell, seed=1)):
        x, y, w, h = float(x), float(y), float(w), float(h)
        d.rectangle([round(x), round(y), max(round(x + w) - 1, round(y)), max(round(y + h) - 1, round(y))], fill=fill)
    return img


def centered(img, size, bg=(0, 0, 0, 0)):
    canvas = Image.new("RGBA", (size, size), bg)
    canvas.paste(img, ((size - img.width) // 2, (size - img.height) // 2), img)
    return canvas


def main():
    (OUT / "mascot/svg").mkdir(parents=True, exist_ok=True)
    (OUT / "mascot/png").mkdir(parents=True, exist_ok=True)
    (OUT / "network").mkdir(parents=True, exist_ok=True)

    for t in TIERS:
        (OUT / f"mascot/svg/hebbel-{t}.svg").write_text(mascot_svg(t))
        mascot_png(t, 14).save(OUT / f"mascot/png/hebbel-tier-{t}-126.png")

    for i, t in enumerate(TIERS):
        svg = network_svg(t, f"{NAMES[t]} tier: network and mascot", seed=11 + i)
        svg = svg.replace('style="display:block">', 'style="display:block"><rect width="176" height="176" fill="#0d1511"/>', 1)
        (OUT / f"network/stage-{t}.svg").write_text(svg + "\n")

    for cell in (1, 2, 4, 8, 14, 28, 56):
        mascot_png("fine", cell).save(OUT / f"mascot/png/hebbel-mascot-{9 * cell}.png")

    centered(mascot_png("fine", 1), 16).save(OUT / "mascot/png/favicon-16.png")
    centered(mascot_png("fine", 3), 32).save(OUT / "mascot/png/favicon-32.png")

    big = 2048
    av = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(av)
    d.ellipse([0, 0, big - 1, big - 1], fill="#3dff7a")
    d.ellipse([32, 32, big - 33, big - 33], fill="#0a0f0c")
    av = av.resize((512, 512), Image.LANCZOS)
    m36 = mascot_png("fine", 36)
    av.paste(m36, ((512 - 324) // 2, (512 - 324) // 2), m36)
    av.save(OUT / "mascot/png/avatar-round-512.png")

    ic = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(ic)
    d.rounded_rectangle([0, 0, big - 1, big - 1], radius=448, fill="#1d2a22")
    d.rounded_rectangle([8, 8, big - 9, big - 9], radius=440, fill="#0a0f0c")
    ic = ic.resize((512, 512), Image.LANCZOS)
    ic.paste(m36, ((512 - 324) // 2, (512 - 324) // 2), m36)
    ic.save(OUT / "mascot/png/app-icon-512.png")
    print("assets written to", OUT)


if __name__ == "__main__":
    main()
