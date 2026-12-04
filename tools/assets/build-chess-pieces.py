#!/usr/bin/env python3
"""Cut the owner's chess piece sheet (assets-src/chess-pieces.jpg, 6x6 on magenta) into transparent webp sprites.

Rows: sets (sea, forest, crystal, lava, clockwork, undead). Columns: pawn, rook, knight, bishop, queen, king.
Output: public/assets/chess/<set>_<piece>.webp, each on a SIZE x SIZE canvas, one scale for all so a pawn stays smaller than a king,
bottom-centred. The magenta is keyed out with a soft matte and its spill removed from the edge pixels.
Run: python3 tools/assets/build-chess-pieces.py   (needs Pillow, numpy, scipy)
"""
import os
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC = 'assets-src/chess-pieces.jpg'
OUT = 'public/assets/chess'
SETS = ['sea', 'forest', 'crystal', 'lava', 'clockwork', 'undead']
PIECES = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']
SIZE = 144
MARGIN = 4  # px of canvas kept clear around the biggest piece


def key(cell: np.ndarray, band_px: float = 7, spill_extra: int = 25):
    """RGBA float arrays for one cell. Alpha from how magenta a pixel is, colour de-spilled against the nearest background pixel."""
    c = cell.astype(np.float32)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mag = np.minimum(r, b) - g  # about 220..254 on the background, small on art
    is_bg = (mag > 150) & (np.minimum(r, b) > 150)
    # Background that touches the cell edge (a hole inside a piece stays art unless it is also pure magenta).
    lab, n = ndi.label(is_bg)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(edge)) if edge else np.zeros_like(is_bg)
    # Enclosed pure-magenta holes (between arms, say) are background too.
    bg |= is_bg & (mag > 200)
    dist, idx = ndi.distance_transform_edt(~bg, return_indices=True)
    near = c[idx[0], idx[1]]  # for every pixel, the colour of its nearest background pixel
    nm = np.minimum(near[..., 0], near[..., 2]) - near[..., 1]
    band = dist < band_px  # only the fringe is matted; the art further in is left alone
    fg_mag = 18.0  # magenta-ness a real piece pixel can have by chance
    a = np.clip(1.0 - (mag - fg_mag) / np.maximum(nm - fg_mag, 1.0), 0.0, 1.0)
    a = np.where(bg, 0.0, np.where(band, a, 1.0))
    # Opaque enough to be art: sharpen the matte so a thin fringe does not survive as a pink halo.
    a = np.clip((a - 0.15) / 0.7, 0.0, 1.0)
    # Un-mix the background from the colour, then clamp the left-over magenta (r and b above g) in the fringe.
    safe = np.maximum(a, 0.08)[..., None]
    fg = (c - (1.0 - a)[..., None] * near) / safe
    fg = np.clip(fg, 0, 255)
    spill = band & (np.minimum(fg[..., 0], fg[..., 2]) > fg[..., 1] + 25) & ((a < 0.999) | (band_px > 7))
    cap = fg[..., 1] + spill_extra
    for ch in (0, 2):
        fg[..., ch] = np.where(spill, np.minimum(fg[..., ch], cap), fg[..., ch])
    # Pull the edge a little darker/inward: erode alpha one pixel along the fringe.
    a = np.where(band, ndi.grey_erosion(a, size=(2, 2)), a)
    return fg, a


def main() -> None:
    sheet = np.array(Image.open(SRC).convert('RGB'))
    h, w, _ = sheet.shape
    ch, cw = h // 6, w // 6
    cut = {}
    for ri, s in enumerate(SETS):
        for ci, p in enumerate(PIECES):
            cell = sheet[ri * ch:(ri + 1) * ch, ci * cw:(ci + 1) * cw]
            # Ghostly and smoky pieces have semi-transparent wisps that carry the most spill: a wider matte for them.
            wide = (s == 'undead' and p != 'pawn' and p != 'rook') or (s == 'clockwork' and p in ('rook', 'king')) or (s == 'sea' and p in ('queen', 'bishop'))
            fg, a = key(cell, 40 if wide else 7, 12 if wide else 25)
            # Keep the main body and anything big near it; drop specks.
            lab, n = ndi.label(a > 0.3)
            if n > 1:
                sizes = ndi.sum(np.ones_like(a), lab, range(1, n + 1))
                keep = [i + 1 for i, sz in enumerate(sizes) if sz >= 0.004 * a.size]
                a = np.where(np.isin(lab, keep) | (a > 0.3) & False, a, 0.0)
            ys, xs = np.where(a > 0.05)
            if len(ys) == 0:
                sys.exit(f'empty cell {s} {p}')
            box = (ys.min(), ys.max() + 1, xs.min(), xs.max() + 1)
            rgba = np.dstack([fg, a * 255.0]).astype(np.uint8)[box[0]:box[1], box[2]:box[3]]
            cut[(s, p)] = rgba
    biggest = max(max(v.shape[0], v.shape[1]) for v in cut.values())
    scale = (SIZE - 2 * MARGIN) / biggest
    os.makedirs(OUT, exist_ok=True)
    for (s, p), rgba in cut.items():
        im = Image.fromarray(rgba, 'RGBA')
        nw, nh = max(1, round(im.width * scale)), max(1, round(im.height * scale))
        # Premultiplied resize so no magenta leaks through the filter.
        arr = np.array(im).astype(np.float32)
        arr[..., :3] *= arr[..., 3:4] / 255.0
        pre = Image.fromarray(arr.astype(np.uint8), 'RGBA').resize((nw, nh), Image.LANCZOS)
        pa = np.array(pre).astype(np.float32)
        al = pa[..., 3:4]
        pa[..., :3] = np.where(al > 0, pa[..., :3] * 255.0 / np.maximum(al, 1.0), 0)
        out = Image.fromarray(np.clip(pa, 0, 255).astype(np.uint8), 'RGBA')
        canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
        canvas.paste(out, ((SIZE - nw) // 2, SIZE - MARGIN - nh), out)
        canvas.save(f'{OUT}/{s}_{p}.webp', 'WEBP', quality=88, method=6)
    print(f'{len(cut)} sprites, scale {scale:.3f}, biggest source {biggest}px')


if __name__ == '__main__':
    main()
