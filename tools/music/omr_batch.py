"""Batch OMR: render chosen PDF pages to greyscale PNG at the scan's native size (capped below
Audiveris's 20-megapixel limit) and run Audiveris on each page, a few in parallel.

usage: python tools/music/omr_batch.py <audiveris.exe> <work dir> <jobs> <pdf>:<pages> [<pdf>:<pages> ...]
  pages: "all", or a list like "3-5,9,12-14" (1-based). Optional third field: minimum render width in px
  (e.g. pdf:2-23:3300) to upscale low-resolution scans whose staff lines are too close for Audiveris
  (it wants an interline of at least ~12 px; about 20 is ideal).
Output: <work dir>/<pdf stem>/p<NN>.png and <work dir>/<pdf stem>/out/p<NN>.mxl (when recognition succeeds),
and a one-line status per page on stdout.
"""
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import pymupdf

exe, work, jobs = sys.argv[1], sys.argv[2], int(sys.argv[3])
MAX_PX = 19_000_000


def pages_of(spec, n):
    if spec == "all":
        return list(range(1, n + 1))
    out = []
    for part in spec.split(","):
        a, _, b = part.partition("-")
        out += list(range(int(a), int(b or a) + 1))
    return [p for p in out if 1 <= p <= n]


tasks = []
for arg in sys.argv[4:]:
    bits = arg.split(":")
    minw = 1600
    import re
    spec_re = re.compile(r"^(all|\d+(-\d+)?(,\d+(-\d+)?)*)$")
    if len(bits) >= 3 and bits[-1].isdigit() and spec_re.match(bits[-2]) and not spec_re.match(bits[-3] or "x"):
        minw = int(bits[-1]); bits = bits[:-1]
    pdf, spec = ":".join(bits[:-1]), bits[-1]
    stem = os.path.splitext(os.path.basename(pdf))[0]
    d = os.path.join(work, stem)
    os.makedirs(os.path.join(d, "out"), exist_ok=True)
    doc = pymupdf.open(pdf)
    for p in pages_of(spec, len(doc)):
        page = doc[p - 1]
        imgs = page.get_images(full=True)
        native = imgs[0][2] if imgs else 2400
        z = max(native, minw) / page.rect.width
        w, h = page.rect.width * z, page.rect.height * z
        if w * h > MAX_PX:
            z *= (MAX_PX / (w * h)) ** 0.5
        png = os.path.join(d, f"p{p:02d}.png")
        if not os.path.exists(png):
            page.get_pixmap(matrix=pymupdf.Matrix(z, z), colorspace=pymupdf.csGRAY).save(png)
        tasks.append((stem, p, png, os.path.join(d, "out")))


def run(t):
    stem, p, png, out = t
    import glob
    done = lambda: glob.glob(os.path.join(out, f"p{p:02d}.mxl")) + glob.glob(os.path.join(out, f"p{p:02d}.mvt*.mxl"))
    if done():
        return f"{stem} p{p}: cached"
    r = subprocess.run([exe, "-batch", "-export", "-output", out, png], capture_output=True, text=True, timeout=900)
    ok = bool(done())
    return f"{stem} p{p}: {'ok' if ok else 'FAILED'}"


with ThreadPoolExecutor(jobs) as ex:
    for line in ex.map(run, tasks):
        print(line, flush=True)
