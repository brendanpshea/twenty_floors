"""Prepare score pages for Audiveris and run it: measure staff spacing, deskew, clean, binarise and rescale
each page so the staff interline is ~20 px (Audiveris's sweet spot), then OMR the pages in parallel.

usage (music venv python):
  python tools/music/omr_pre.py <audiveris.exe> <work dir> <jobs> <pdf>:<pages> [<pdf>:<pages> ...]
    pages: "all" or "3-5,9" (1-based)
Output per page: <work>/<pdf stem>/c<NN>.png (cleaned image) and <work>/<pdf stem>/out/c<NN>*.mxl.
Prints one line per page: measured interline, skew, scale, OMR result.
"""
import glob
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import pymupdf

TARGET_INTERLINE = 20.0
MAX_PX = 19_000_000
SPEC = re.compile(r"^(all|\d+(-\d+)?(,\d+(-\d+)?)*)$")


def pages_of(spec, n):
    if spec == "all":
        return list(range(1, n + 1))
    out = []
    for part in spec.split(","):
        a, _, b = part.partition("-")
        out += range(int(a), int(b or a) + 1)
    return [p for p in out if 1 <= p <= n]


def render(page):
    """Render at the scan's native resolution (or ~300 dpi for vector pages), greyscale."""
    imgs = page.get_images(full=True)
    native = imgs[0][2] if imgs else int(page.rect.width / 72 * 300)
    z = max(native, 1200) / page.rect.width
    pix = page.get_pixmap(matrix=pymupdf.Matrix(z, z), colorspace=pymupdf.csGRAY)
    return np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width).copy()


def binarise(g):
    g = cv2.medianBlur(g, 3)
    _, b = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return b  # ink = 255


def staff_metrics(ink):
    """Most common vertical black run (line thickness) and white run between lines -> interline."""
    h, w = ink.shape
    cols = ink[:, np.linspace(w * 0.1, w * 0.9, 120).astype(int)] > 0
    black, white = [], []
    for c in cols.T:
        d = np.diff(np.concatenate([[0], c.astype(np.int8), [0]]))
        starts, ends = np.where(d == 1)[0], np.where(d == -1)[0]
        if len(starts) < 2:
            continue
        black += list(ends - starts)
        white += list(starts[1:] - ends[:-1])
    if not black or not white:
        return 2, 20.0
    thick = np.bincount(np.clip(black, 0, 60)).argmax()
    wh = np.bincount(np.clip(white, 0, 200))
    wh[:3] = 0
    gap = wh.argmax()
    return max(int(thick), 1), float(gap + thick)


def skew_angle(ink):
    """Angle (deg) that maximises the sharpness of the horizontal projection (staff lines)."""
    small = cv2.resize(ink, (ink.shape[1] // 4, ink.shape[0] // 4), interpolation=cv2.INTER_AREA)
    best, best_a = -1, 0.0
    for a in np.arange(-2.0, 2.01, 0.1):
        m = cv2.getRotationMatrix2D((small.shape[1] / 2, small.shape[0] / 2), a, 1)
        r = cv2.warpAffine(small, m, (small.shape[1], small.shape[0]), flags=cv2.INTER_NEAREST)
        s = np.var(r.sum(axis=1).astype(np.float64))
        if s > best:
            best, best_a = s, a
    return float(best_a)


MODE = os.environ.get("OMR_MODE", "gray")  # gray: deskew+rescale only; bin: also adaptive binarise + despeckle


def clean_page(g):
    ink = binarise(g)
    thick, inter = staff_metrics(ink)
    ang = skew_angle(ink)
    if abs(ang) >= 0.1:
        m = cv2.getRotationMatrix2D((g.shape[1] / 2, g.shape[0] / 2), ang, 1)
        g = cv2.warpAffine(g, m, (g.shape[1], g.shape[0]), flags=cv2.INTER_CUBIC, borderValue=255)
    scale = TARGET_INTERLINE / max(inter, 4)
    h, w = g.shape
    if h * w * scale * scale > MAX_PX:
        scale = (MAX_PX / (h * w)) ** 0.5
    g = cv2.resize(g, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA)
    if MODE == "gray":
        return g, inter, ang, scale
    # adaptive threshold handles uneven paper tone and show-through
    block = int(TARGET_INTERLINE * 2) | 1
    b = cv2.adaptiveThreshold(cv2.GaussianBlur(g, (3, 3), 0), 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, block, 15)
    # remove specks smaller than a dot
    n, lab, stats, _ = cv2.connectedComponentsWithStats(255 - b, 8)
    min_area = max(4, int((thick * scale) ** 2))
    small = np.where(stats[:, cv2.CC_STAT_AREA] < min_area)[0]
    small = small[small != 0]
    if len(small):
        b[np.isin(lab, small)] = 255
    return b, inter, ang, scale


def main():
    exe, work, jobs = sys.argv[1], sys.argv[2], int(sys.argv[3])
    tasks = []
    for arg in sys.argv[4:]:
        bits = arg.split(":")
        pdf, spec = ":".join(bits[:-1]), bits[-1]
        if not SPEC.match(spec):
            pdf, spec = arg, "all"
        stem = os.path.splitext(os.path.basename(pdf))[0]
        d = os.path.join(work, stem)
        os.makedirs(os.path.join(d, "out"), exist_ok=True)
        doc = pymupdf.open(pdf)
        for p in pages_of(spec, len(doc)):
            png = os.path.join(d, f"{MODE[0]}{p:02d}.png")
            info = ""
            if not os.path.exists(png):
                b, inter, ang, scale = clean_page(render(doc[p - 1]))
                cv2.imwrite(png, b)
                info = f"interline {inter:.1f}px skew {ang:+.1f} scale x{scale:.2f}"
            tasks.append((stem, p, png, os.path.join(d, "out"), info))

    def run(t):
        stem, p, png, out, info = t
        stemp = os.path.splitext(os.path.basename(png))[0]
        done = lambda: glob.glob(os.path.join(out, f"{stemp}.mxl")) + glob.glob(os.path.join(out, f"{stemp}.mvt*.mxl"))
        if not done():
            subprocess.run([exe, "-batch", "-export", "-output", out, png], capture_output=True, text=True, timeout=900)
        return f"{stem} p{p}: {info} -> {'ok' if done() else 'FAILED'}"

    with ThreadPoolExecutor(jobs) as ex:
        for line in ex.map(run, tasks):
            print(line, flush=True)


if __name__ == "__main__":
    main()
