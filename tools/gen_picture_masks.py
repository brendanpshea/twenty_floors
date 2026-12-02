#!/usr/bin/env python3
"""Build src/puzzles/pictureMasks.ts: Picture Lock silhouettes (and colour maps) of the game's painted images, at every board size.
Deterministic; run `python3 tools/gen_picture_masks.py` after adding or repainting an image. `--stats` prints the pool per size.

Sources (public/assets): item icons (key = icon name), monster portraits (monsters/<id>), hero portraits (portraits/...), floor
decals, chest art, spell icons, wall hangings and rugs. Each is turned into a square subject map S (0..1):
  - a cut-out (real transparency): S = alpha;
  - a full-bleed painting (spell icons, some rugs): the subject is whatever differs in colour (Lab) from the dominant border colour;
    kept only when the extracted shape is clean (one big blob, clear of the edges, neither tiny nor most of the frame).
For each board size a candidate mask is made from per-tile scores (coverage of S, plus darkness and edge strength so thin outlines
survive), best of several density cut-offs inside the 40-65 % window, then despeckled (isolated tiles removed, single holes
filled). A recognisability score (IoU of the mask, smoothly upscaled, against the subject silhouette, plus a shape-variety test)
decides whether the picture is kept at that size: an empty string in the table means rejected. Colour maps (2-3 colours, k-means in
Lab on the subject pixels, one 2-bit colour per tile) are made for the sizes the colour mode uses, with a looser silhouette check.

The generator at run time (src/puzzles/picturecross.ts) only nudges a stored mask until it is uniquely solvable."""
import json
import math
import os
import sys

import numpy as np
from PIL import Image

SIZES = [5, 6, 7, 8, 9, 10, 12, 13, 15]
COLOR_SIZES = [10, 12, 13, 15]
R = 128  # working resolution
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ASSETS = os.path.join(ROOT, 'public', 'assets')
OUT = os.path.join(ROOT, 'src', 'puzzles', 'pictureMasks.ts')
FLOORS = os.path.join(ROOT, 'tools', 'assets', 'monster-floors.json')

DENS_LO, DENS_HI = 0.40, 0.65
# IoU a mask needs against the silhouette to be recognisable, by size (looser for the colour mode, where colours help).
IOU_MIN = {5: 0.62, 6: 0.65, 7: 0.68, 8: 0.71, 9: 0.73, 10: 0.75, 12: 0.77, 13: 0.78, 15: 0.80}
GAIN_MIN = {5: 0.07, 6: 0.07, 7: 0.06, 8: 0.06, 9: 0.05, 10: 0.05, 12: 0.04, 13: 0.04, 15: 0.04}
COLOR_IOU_FACTOR = 0.9
RUNS_MIN = 1.25  # average runs per row/column: a solid blob has 1.0
BLOB_MIN = 1.2  # perimeter / (4 sqrt(area)): a square is 1.0


# ---------------------------------------------------------------------------
# Sources
# ---------------------------------------------------------------------------

def sources():
    out = []  # (key, group, path)
    def add(dirname, group, keyprefix, filt=lambda n: True):
        d = os.path.join(ASSETS, dirname)
        for f in sorted(os.listdir(d)):
            if not f.endswith('.webp') or 'atlas' in f:
                continue
            name = f[:-5]
            if filt(name):
                out.append((keyprefix + name, group, os.path.join(d, f)))
    add('icons', 'item', '')
    add('monsters', 'monster', 'monsters/')
    add('portraits', 'hero', 'portraits/')
    add('decals', 'decal', 'decals/')
    add('chests', 'chest', 'chests/', lambda n: n.endswith('_closed') or n.endswith('_open'))
    add('spells', 'spell', 'spells/')
    add('hangings', 'hanging', 'hangings/')
    add('rugs', 'rug', 'rugs/')
    add('silhouettes', 'sil', 'silhouettes/')
    return out


# ---------------------------------------------------------------------------
# Colour
# ---------------------------------------------------------------------------

def srgb_to_lab(rgb):
    c = rgb.astype(np.float64) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ m.T
    xyz /= np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def lab_to_srgb(lab):
    fy = (lab[..., 0] + 16) / 116
    fx = fy + lab[..., 1] / 500
    fz = fy - lab[..., 2] / 200
    def finv(t):
        return np.where(t ** 3 > 0.008856, t ** 3, (t - 16 / 116) / 7.787)
    xyz = np.stack([finv(fx) * 0.95047, finv(fy), finv(fz) * 1.08883], axis=-1)
    m = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560], [0.0556434, -0.2040259, 1.0572252]])
    c = xyz @ m.T
    c = np.clip(c, 0, 1)
    c = np.where(c > 0.0031308, 1.055 * c ** (1 / 2.4) - 0.055, 12.92 * c)
    return np.clip(np.round(c * 255), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------
# Subject extraction
# ---------------------------------------------------------------------------

def load_square(path):
    img = Image.open(path).convert('RGBA')
    w, h = img.size
    s = max(w, h)
    sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(img, ((s - w) // 2, (s - h) // 2))
    return sq.resize((R, R), Image.LANCZOS)


def components(mask):
    """4-connected components of a boolean array: (labels, sizes)."""
    h, w = mask.shape
    lab = np.zeros((h, w), dtype=np.int32)
    sizes = [0]
    n = 0
    for y in range(h):
        for x in range(w):
            if mask[y, x] and lab[y, x] == 0:
                n += 1
                stack = [(y, x)]
                lab[y, x] = n
                cnt = 0
                while stack:
                    cy, cx = stack.pop()
                    cnt += 1
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and lab[ny, nx] == 0:
                            lab[ny, nx] = n
                            stack.append((ny, nx))
                sizes.append(cnt)
    return lab, sizes


def box_blur(a, r):
    k = 2 * r + 1
    p = np.pad(a, r, mode='edge')
    c = np.cumsum(np.cumsum(p, axis=0), axis=1)
    c = np.pad(c, ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def subject(path):
    """(S, rgb, info) or None when no clean subject can be found. S in 0..1 at R x R, rgb uint8 R x R x 3."""
    im = load_square(path)
    arr = np.array(im)
    rgb = arr[..., :3]
    alpha = arr[..., 3] / 255.0
    transparent = float((alpha < 0.1).mean())
    info = {'mode': 'alpha'}
    if transparent > 0.08:
        s = alpha
        # A cut-out that is almost the whole frame says little: allow it (portraits), the score decides.
        return s, rgb, info
    lab = srgb_to_lab(rgb)
    ring = np.zeros((R, R), dtype=bool)
    ring[:5, :] = ring[-5:, :] = ring[:, :5] = ring[:, -5:] = True
    border = lab[ring]
    bg = np.median(border, axis=0)
    spread = float(np.mean(np.linalg.norm(border - bg, axis=1)))
    de = np.linalg.norm(lab - bg, axis=-1)
    s = np.clip((de - 16) / 18.0, 0, 1)
    s = np.clip(box_blur(s, 1) * 1.15 - 0.05, 0, 1)
    t = s >= 0.5
    info = {'mode': 'contrast', 'spread': spread}
    frac = float(t.mean())
    if spread > 14 or frac < 0.07 or frac > 0.72:
        return None
    lab_c, sizes = components(t)
    if len(sizes) < 2:
        return None
    big = int(np.argmax(sizes[1:])) + 1
    if sizes[big] < 0.8 * t.sum():
        # keep only the big blob when the rest is dust
        if sizes[big] < 0.6 * t.sum():
            return None
    keep = lab_c == big
    # near-complete border contact means the "subject" is really another background
    edge_frac = float(keep[:3, :].mean() + keep[-3:, :].mean() + keep[:, :3].mean() + keep[:, -3:].mean()) / 4
    if edge_frac > 0.25:
        return None
    s = np.where(box_blur(keep.astype(np.float64), 1) > 0.3, s, 0.0)
    return s, rgb, info


# ---------------------------------------------------------------------------
# Masks
# ---------------------------------------------------------------------------

def cells_of(field, n):
    im = Image.fromarray(field.astype(np.float32), mode='F').resize((n, n), Image.BOX)
    return np.array(im, dtype=np.float64)


def sobel_mag(l):
    p = np.pad(l, 1, mode='edge')
    gx = (p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[1:-1, :-2] + p[2:, :-2])
    gy = (p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:])
    return np.hypot(gx, gy)


def despeckle(m):
    n = m.shape[0]
    for _ in range(2):
        p = np.pad(m, 1)
        nb = p[:-2, 1:-1].astype(int) + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]
        iso = m & (nb == 0)
        hole = (~m) & (nb == 4)
        # holes on the border (padding counts as off) are not filled: nb==4 needs all four inside and on
        if not iso.any() and not hole.any():
            break
        m = (m & ~iso) | hole
    return m


def runs_per_line(m):
    n = m.shape[0]
    tot = 0
    for line in list(m) + list(m.T):
        runs = 0
        prev = False
        for v in line:
            if v and not prev:
                runs += 1
            prev = v
        tot += runs
    return tot / (2 * n)


def blobiness(m):
    area = int(m.sum())
    if area == 0:
        return 0.0
    p = np.pad(m, 1)
    per = int((p[1:-1, 1:-1] & ~p[:-2, 1:-1]).sum() + (p[1:-1, 1:-1] & ~p[2:, 1:-1]).sum() + (p[1:-1, 1:-1] & ~p[1:-1, :-2]).sum() + (p[1:-1, 1:-1] & ~p[1:-1, 2:]).sum())
    return per / (4 * math.sqrt(area))


def upscale_mask(m, size=64):
    im = Image.fromarray((m * 255).astype(np.uint8), mode='L').resize((size, size), Image.BILINEAR)
    return np.array(im) >= 128


def iou(a, b):
    u = (a | b).sum()
    return float((a & b).sum() / u) if u else 0.0


def shape_ok(n, runs, blob):
    """Not a plain blob: some perimeter variety (or a bolder outline at small sizes)."""
    if n <= 6:
        return blob >= 1.2
    return blob >= BLOB_MIN or runs >= RUNS_MIN


def best_mask(S, feats, n):
    """The best-scoring mask among a few score recipes and density cut-offs. (mask, iou, runs, blob) or None."""
    tgt = np.array(Image.fromarray(S.astype(np.float32), mode='F').resize((64, 64), Image.BOX)) >= 0.5
    cov = cells_of(S, n)
    dark = cells_of(feats[0], n)
    edge = cells_of(feats[1], n)
    total = n * n
    lo, hi = math.ceil(total * DENS_LO), math.floor(total * DENS_HI)
    best = None
    for w in (0.0, 0.3, 0.6):
        score = cov + w * (0.5 * dark + 0.5 * edge)
        order = np.argsort(-score.ravel(), kind='stable')
        for k in range(lo, hi + 1):
            m = np.zeros(total, dtype=bool)
            m[order[:k]] = True
            m = despeckle(m.reshape(n, n))
            c = int(m.sum())
            if c < lo or c > hi:
                continue
            v = iou(upscale_mask(m), tgt)
            if best is None or v > best[1]:
                best = (m, v)
    if best is None:
        return None
    m, v = best
    return m, v, runs_per_line(m), blobiness(m)


def features(S, rgb):
    lab = srgb_to_lab(rgb)
    l = lab[..., 0]
    dark = S * (1 - np.clip(l / 100.0, 0, 1))
    e = sobel_mag(l)
    e = S * np.clip(e / (np.percentile(e, 99) + 1e-6), 0, 1)
    return dark, e


def pack_bits(m):
    bits = ''.join('1' if v else '0' for v in m.ravel())
    bits += '0' * (-len(bits) % 4)
    return ''.join('%x' % int(bits[i:i + 4], 2) for i in range(0, len(bits), 4))


# ---------------------------------------------------------------------------
# Colour maps
# ---------------------------------------------------------------------------

def kmeans(pts, k, seed=1, iters=25):
    rng = np.random.RandomState(seed)
    c = [pts[rng.randint(len(pts))]]
    for _ in range(1, k):
        d = np.min([np.sum((pts - x) ** 2, axis=1) for x in c], axis=0)
        p = d / d.sum() if d.sum() > 0 else None
        c.append(pts[rng.choice(len(pts), p=p)])
    c = np.array(c)
    for _ in range(iters):
        d = np.stack([np.sum((pts - x) ** 2, axis=1) for x in c])
        lab = d.argmin(axis=0)
        nc = np.array([pts[lab == i].mean(axis=0) if (lab == i).any() else c[i] for i in range(k)])
        if np.allclose(nc, c):
            break
        c = nc
    return c, lab


def readable(lab):
    """A display colour for a Lab centre: lightness kept in a band that reads on the board, chroma a touch lifted."""
    l, a, b = lab
    l = min(88.0, max(40.0, l))
    ch = math.hypot(a, b)
    if ch > 4:
        f = min(1.25, 1 + 12 / ch) if ch < 40 else 1.0
        a, b = a * f, b * f
    return np.array([l, a, b])


def display_palette(cen):
    """Colours to show for the cluster centres: lightness spread apart (and kept in a band that reads on the board), chroma lifted,
    so the colours of a muted painting stay easy to tell apart. The tiles are still assigned by the true centres."""
    out = np.array([readable(c) for c in cen])
    ls = out[:, 0]
    if ls.max() - ls.min() >= 8:
        out[:, 0] = 42 + (ls - ls.min()) / (ls.max() - ls.min()) * 42
    for o in out:
        ch = math.hypot(o[1], o[2])
        if 3 < ch < 50:
            f = min(1.6, 50 / ch) if ch < 30 else 1.15
            o[1] *= f
            o[2] *= f
    return out


def color_map(S, rgb, mask, n, info):
    """(palette hex list, colour index array 0..k per tile (0 empty)) or None."""
    t = S >= 0.5
    if t.sum() < 400:
        return None
    lab = srgb_to_lab(rgb)
    pts = lab[t]
    if len(pts) > 6000:
        pts = pts[np.linspace(0, len(pts) - 1, 6000).astype(int)]
    best = None
    for k in (3, 2):
        cen, _ = kmeans(pts, k)
        dmin = min(np.linalg.norm(cen[i] - cen[j]) for i in range(k) for j in range(i + 1, k))
        if dmin >= 24:
            best = cen
            break
    if best is None:
        return None
    cen = best
    k = len(cen)
    # label every subject pixel with the nearest colour (the readable centres, so the tiles match the palette)
    d = np.stack([np.linalg.norm(lab - c, axis=-1) for c in cen])
    pix = d.argmin(axis=0)
    cells = []
    for c in range(k):
        cells.append(cells_of(((pix == c) & t).astype(np.float64), n))
    cells = np.stack(cells)
    idx = cells.argmax(axis=0) + 1
    idx = np.where(mask, idx, 0)
    # one pass: a tile whose colour no neighbour shares takes the colour most of its neighbours have
    p = np.pad(idx, 1)
    out = idx.copy()
    for y in range(n):
        for x in range(n):
            if idx[y, x] == 0:
                continue
            nb = [p[y, x + 1], p[y + 2, x + 1], p[y + 1, x], p[y + 1, x + 2]]
            nb = [v for v in nb if v > 0]
            if nb and idx[y, x] not in nb:
                out[y, x] = max(set(nb), key=nb.count)
    idx = out
    counts = [int((idx == c).sum()) for c in range(1, k + 1)]
    tot = sum(counts)
    keep = [c for c in range(k) if counts[c] >= max(4, 0.12 * tot)]
    if len(keep) < 2:
        return None
    if len(keep) < k:
        # drop the thin colours: their tiles take the nearest kept colour
        remap = {}
        for c in range(k):
            if c in keep:
                remap[c + 1] = keep.index(c) + 1
            else:
                j = min(keep, key=lambda q: np.linalg.norm(cen[c] - cen[q]))
                remap[c + 1] = keep.index(j) + 1
        idx = np.vectorize(lambda v: remap.get(v, 0))(idx)
        cen = cen[keep]
        k = len(keep)
    order = sorted(range(k), key=lambda c: -int((idx == c + 1).sum()))
    remap = {c + 1: i + 1 for i, c in enumerate(order)}
    idx = np.vectorize(lambda v: remap.get(v, 0))(idx)
    cen = cen[order]
    hexes = ['%02x%02x%02x' % tuple(lab_to_srgb(c)) for c in display_palette(cen)]
    return hexes, idx


def pack_colors(idx):
    flat = idx.ravel().tolist()
    if len(flat) % 2:
        flat.append(0)
    return ''.join('%x' % (flat[i] * 4 + flat[i + 1]) for i in range(0, len(flat), 2))


# ---------------------------------------------------------------------------
# Driver
# ---------------------------------------------------------------------------

def process(src):
    key, group, path = src
    sub = subject(path)
    res = {'key': key, 'group': group, 'ok': sub is not None, 'sizes': {}, 'colors': {}}
    if sub is None:
        return res
    S, rgb, info = sub
    t64 = np.array(Image.fromarray(S.astype(np.float32), mode='F').resize((64, 64), Image.BOX)) >= 0.5
    ys, xs = np.where(t64)
    fill = float(t64.mean())
    rect = float(t64.sum() / ((ys.max() - ys.min() + 1) * (xs.max() - xs.min() + 1))) if len(ys) else 1.0
    # a silhouette that is (nearly) a rectangle, or most of the frame, tells nothing: such a picture is only for the colour mode
    edge = float((t64[0, :].mean() + t64[-1, :].mean() + t64[:, 0].mean() + t64[:, -1].mean()) / 4)
    informative = fill <= 0.72 and rect <= 0.85 and edge <= 0.18  # a bust cut off by the frame is no silhouette
    res['edge'] = edge
    # the best generic shape (ellipse, rectangle, diamond over the silhouette's box): a mask must beat it clearly
    generic = 0.0
    if len(ys):
        yy, xx = np.mgrid[0:64, 0:64]
        cy, cx = (ys.max() + ys.min()) / 2.0, (xs.max() + xs.min()) / 2.0
        ry, rx = (ys.max() - ys.min() + 1) / 2.0, (xs.max() - xs.min() + 1) / 2.0
        u, v = np.abs(yy + 0.5 - cy - 0.5) / ry, np.abs(xx + 0.5 - cx - 0.5) / rx
        for gm in (u * u + v * v <= 1, (u <= 1) & (v <= 1), u + v <= 1, (u * u + v * v <= 1) | ((u <= 0.8) & (v <= 0.8))):
            generic = max(generic, iou(gm, t64))
    res['generic'] = generic
    res['fill'] = fill
    res['rect'] = rect
    feats = features(S, rgb)
    for n in SIZES:
        r = best_mask(S, feats, n)
        if r is None:
            continue
        m, v, runs, blob = r
        gain = v - generic
        accepted = informative and v >= IOU_MIN[n] and gain >= GAIN_MIN[n] and shape_ok(n, runs, blob)
        if group == 'sil':
            # curated bold silhouettes made for small boards: only the silhouette match counts
            accepted = v >= (0.55 if n <= 8 else 0.62)
        res['sizes'][n] = {'mask': m, 'iou': v, 'gain': gain, 'runs': runs, 'blob': blob, 'accepted': accepted}
        if n in COLOR_SIZES:
            ok = v >= IOU_MIN[n] * COLOR_IOU_FACTOR and blob >= 1.05
            if ok:
                cm = color_map(S, rgb, m, n, info)
                if cm is not None:
                    res['colors'][n] = cm
    return res


def build(verbose=True):
    srcs = sources()
    results = [process(s) for s in srcs]
    return results


def main():
    results = build()
    floors = json.load(open(FLOORS))['floors']
    stats = {}
    mono_rows = []
    color_rows = []
    floor_rows = []
    groups = ['item', 'monster', 'hero', 'decal', 'chest', 'spell', 'hanging', 'rug', 'sil']
    for g in groups:
        stats[g] = {'total': 0, 'mono': {n: 0 for n in SIZES}, 'color': {n: 0 for n in COLOR_SIZES}, 'extract': 0}
    for r in results:
        g = stats[r['group']]
        g['total'] += 1
        if r['ok']:
            g['extract'] += 1
        row = []
        any_ok = False
        for n in SIZES:
            e = r['sizes'].get(n)
            if e and e['accepted']:
                row.append(pack_bits(e['mask']))
                g['mono'][n] += 1
                any_ok = True
            else:
                row.append('')
        if any_ok:
            mono_rows.append((r['key'], row))
        if r['colors']:
            pal = None
            maps = []
            # one palette per picture: the first size's; the later sizes are re-labelled onto it by nearest colour below
            sizes = sorted(r['colors'])
            base = r['colors'][sizes[0]][0]
            for n in COLOR_SIZES:
                if n in r['colors']:
                    hexes, idx = r['colors'][n]
                    if hexes != base:
                        # remap this size's colours onto the base palette by nearest colour (same picture: same colours)
                        bl = srgb_to_lab(np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in base], dtype=np.uint8))
                        hl = srgb_to_lab(np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in hexes], dtype=np.uint8))
                        mp = {i + 1: int(np.argmin([np.linalg.norm(hl[i] - b) for b in bl])) + 1 for i in range(len(hexes))}
                        idx = np.vectorize(lambda v: mp.get(v, 0))(idx)
                        if len(set(mp.values())) < 2:
                            maps.append('')
                            continue
                    maps.append(pack_colors(idx))
                    g['color'][n] += 1
                else:
                    maps.append('')
            if any(maps):
                color_rows.append((r['key'], base, maps))
        if r['group'] == 'monster':
            name = r['key'].split('/')[1]
            mid = name[:-2] if name.endswith('_2') else name
            fl = floors.get(mid, [])
            bits = 0
            for d in fl:
                bits |= 1 << (d - 1)
            if bits:
                floor_rows.append((r['key'], bits))
    if '--stats' in sys.argv:
        print('group   total extract | mono accepted at ' + ' '.join('%3d' % n for n in SIZES) + ' | colour at ' + ' '.join('%3d' % n for n in COLOR_SIZES))
        before = {n: 0 for n in SIZES}
        for g in groups:
            s = stats[g]
            print('%-8s %4d %4d    | %s | %s' % (g, s['total'], s['extract'], '                 ' + ' '.join('%3d' % s['mono'][n] for n in SIZES), ' '.join('%3d' % s['color'][n] for n in COLOR_SIZES)))
        print('before filtering (every extracted source has a mask): %d' % sum(s['extract'] for s in stats.values()))
    lines = [
        '/**',
        ' * GENERATED by tools/gen_picture_masks.py: do not edit. Picture Lock silhouettes of the painted images (item icons by name,',
        ' * the rest as "monsters/<id>", "decals/<id>", ...), one hex-packed mask per board size in PICTURE_SIZES order (row-major, most',
        ' * significant bit first, padded to a whole nibble); an empty string means the picture is not recognisable at that size.',
        ' * PICTURE_COLORS: the colour mode\'s maps (2 bits a tile, 0 empty, 1-3 palette colour) for PICTURE_COLOR_SIZES.',
        ' * PICTURE_FLOORS: monsters only, a bit per floor (bit d-1) the monster can appear on.',
        ' */',
        '',
        'export const PICTURE_SIZES = %s as const;' % SIZES,
        'export const PICTURE_COLOR_SIZES = %s as const;' % COLOR_SIZES,
        '',
        'export const PICTURE_MASKS: Record<string, readonly string[]> = {',
    ]
    for key, row in mono_rows:
        lines.append("  '%s': [%s]," % (key, ','.join("'" + x + "'" for x in row)))
    lines.append('};')
    lines.append('')
    lines.append('export const PICTURE_COLORS: Record<string, { palette: readonly string[]; maps: readonly string[] }> = {')
    for key, base, maps in color_rows:
        lines.append("  '%s': { palette: [%s], maps: [%s] }," % (key, ','.join("'" + h + "'" for h in base), ','.join("'" + x + "'" for x in maps)))
    lines.append('};')
    lines.append('')
    lines.append('export const PICTURE_FLOORS: Record<string, number> = {')
    for key, bits in floor_rows:
        lines.append("  '%s': %d," % (key, bits))
    lines.append('};')
    lines.append('')
    with open(OUT, 'w') as f:
        f.write('\n'.join(lines))
    print('wrote', OUT, len(mono_rows), 'pictures,', len(color_rows), 'colour pictures,', os.path.getsize(OUT), 'bytes', file=sys.stderr)


if __name__ == '__main__':
    main()
