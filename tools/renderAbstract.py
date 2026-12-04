#!/usr/bin/env python3
"""Render abstract pictures (dumped by tools/curateAbstract.sh with ABSTRACT_JSON=...) as contact sheets.

Usage: tools/renderAbstract.py boards.json out_dir [cols] [max_per_sheet]
Writes out_dir/<style>_<side>_<bw|colour>.png, one sheet per style, size and mode, each board with its title.
"""
import json
import os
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


def board(b, px):
    n = b["side"]
    img = Image.new("RGB", (n * px, n * px), PAPER)
    d = ImageDraw.Draw(img)
    pal = b["palette"]
    for r, row in enumerate(b["rows"]):
        for c, ch in enumerate(row):
            if ch == ".":
                continue
            col = INK
            if pal:
                h = pal[int(ch) - 1].lstrip("#")
                col = tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))
            d.rectangle([c * px, r * px, (c + 1) * px - 1, (r + 1) * px - 1], fill=col)
    return img


def sheet(boards, path, cols, cell, label_h=44):
    rows = (len(boards) + cols - 1) // cols
    img = Image.new("RGB", (cols * cell, rows * (cell + label_h)), (250, 247, 240))
    d = ImageDraw.Draw(img)
    f = font(13)
    for i, b in enumerate(boards):
        x = (i % cols) * cell
        y = (i // cols) * (cell + label_h)
        px = max(2, (cell - 30) // b["side"])
        im = board(b, px)
        ox = x + (cell - im.width) // 2
        img.paste(im, (ox, y + 10))
        d.rectangle([ox - 1, y + 9, ox + im.width, y + 10 + im.height], outline=(150, 140, 120))
        cap = f"#{b['seed']} L{b['level']} {b['title']}"
        for j, line in enumerate(textwrap.wrap(cap, max(20, cell // 8))[:2]):
            d.text((x + 10, y + 14 + im.height + j * 15), line, fill=(40, 40, 40), font=f)
    img.save(path)


def main():
    boards = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    cols = int(sys.argv[3]) if len(sys.argv) > 3 else 6
    per = int(sys.argv[4]) if len(sys.argv) > 4 else 24
    os.makedirs(out, exist_ok=True)
    groups = {}
    for b in boards:
        groups.setdefault((b["style"], b["side"], "colour" if b["colour"] else "bw"), []).append(b)
    for (style, side, mode), bs in groups.items():
        cell = 150 if side <= 8 else 190 if side <= 13 else 230
        for part in range(0, len(bs), per):
            name = f"{style}_{side:02d}_{mode}" + (f"_{part // per + 1}" if len(bs) > per else "") + ".png"
            sheet(bs[part : part + per], os.path.join(out, name), cols, cell)


main()
