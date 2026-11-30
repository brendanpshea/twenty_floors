"""Render one PDF page as zoomed horizontal strips (about one system each) for reading notes.

usage: python tools/music/strips.py <pdf> <page (1-based)> <out dir> [strips=6] [dpi=400] [overlap=0.04]

Writes <out dir>/p<page>_s<k>.png (k = 1..strips, top to bottom) and prints the paths and the page's
native image resolution (if the page is a scanned image), so you know whether zooming can add detail.
Read each strip with the Read tool. Use more strips for pages with many systems.
"""
import os
import sys

import fitz  # PyMuPDF

pdf, page_no, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
strips = int(sys.argv[4]) if len(sys.argv) > 4 else 6
dpi = int(sys.argv[5]) if len(sys.argv) > 5 else 400
overlap = float(sys.argv[6]) if len(sys.argv) > 6 else 0.04
os.makedirs(out, exist_ok=True)
doc = fitz.open(pdf)
page = doc[page_no - 1]
for img in page.get_images(full=True)[:1]:
    print(f"native scan image: {img[2]} x {img[3]} px")
r = page.rect
h = r.height / strips
for k in range(strips):
    y0 = max(r.y0, r.y0 + k * h - overlap * r.height)
    y1 = min(r.y1, r.y0 + (k + 1) * h + overlap * r.height)
    clip = fitz.Rect(r.x0, y0, r.x1, y1)
    pix = page.get_pixmap(dpi=dpi, clip=clip)
    path = os.path.join(out, f"p{page_no}_s{k + 1}.png")
    pix.save(path)
    print(path, pix.width, "x", pix.height)
