#!/usr/bin/env python3
"""Render the scenes (dumped by tools/checkScenes.sh with SCENES_JSON=...) as solved boards: contact sheets with names.

Usage: tools/renderScenes.py scenes.json out_dir [id-filter]
Writes out_dir/scenes_bw_<n>.png, scenes_colour_<n>.png (contact sheets) and, with a filter, out_dir/<id>.png at a large scale.
"""
import json
import sys
import textwrap
from PIL import Image, ImageDraw, ImageFont

FONT_PATHS = ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf"]


def font(size):
    for p in FONT_PATHS:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            pass
    return ImageFont.load_default()


PAPER = (236, 224, 196)
INK = (40, 34, 30)


def board(scene, px):
    n = scene["side"]
    img = Image.new("RGB", (n * px, n * px), PAPER)
    d = ImageDraw.Draw(img)
    pal = scene["palette"]
    for r, row in enumerate(scene["rows"]):
        for c, ch in enumerate(row):
            if ch == ".":
                continue
            if pal:
                col = tuple(int(pal[int(ch) - 1].lstrip('#')[i : i + 2], 16) for i in (0, 2, 4))
            else:
                col = INK
            d.rectangle([c * px, r * px, (c + 1) * px - 1, (r + 1) * px - 1], fill=col)
    return img


def sheet(scenes, path, cols=4, cell=300, label_h=58):
    rows = (len(scenes) + cols - 1) // cols
    img = Image.new("RGB", (cols * cell, rows * (cell + label_h)), (250, 247, 240))
    d = ImageDraw.Draw(img)
    f = font(15)
    for i, s in enumerate(scenes):
        x = (i % cols) * cell
        y = (i // cols) * (cell + label_h)
        px = (cell - 40) // s["side"]
        b = board(s, px)
        img.paste(b, (x + (cell - b.width) // 2, y + 12))
        d.rectangle([x + (cell - b.width) // 2 - 1, y + 11, x + (cell - b.width) // 2 + b.width, y + 12 + b.height], outline=(150, 140, 120))
        art = 'An' if s['name'][0] in 'aeiou' else 'A'
        cap = f"{s['side']}x{s['side']}  {art} {s['name']}."
        for j, line in enumerate(textwrap.wrap(cap, 38)[:2]):
            d.text((x + 14, y + 12 + b.height + 8 + j * 18), line, fill=(40, 40, 40), font=f)
    img.save(path)


def main():
    scenes = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    flt = sys.argv[3] if len(sys.argv) > 3 else ""
    if flt:
        for s in scenes:
            if flt in s["key"]:
                board(s, 40).save(f"{out}/{s['key'].split('/')[1]}.png")
        return
    for label, group in (
        ("bw", [s for s in scenes if not s["palette"] and s["key"].startswith("sc/")]),
        ("colour", [s for s in scenes if s["palette"]]),
        ("objects", [s for s in scenes if s["key"].startswith("ic/")]),
    ):
        group.sort(key=lambda s: (s["side"], s["key"]))
        per = 12
        for k in range(0, len(group), per):
            sheet(group[k : k + per], f"{out}/scenes_{label}_{k // per + 1}.png")


main()
