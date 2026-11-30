"""Score an automatic MIDI against a verified one: note-level precision / recall / F1.

usage: python tools/music/midi_compare.py <auto.mid> <reference.mid> [--bars N] [--beats-per-bar B]
A note matches when pitch is equal and onset is within 1/8 beat (after aligning the two files' first onsets).
Repeats written out in the reference make it longer; pass --bars to compare only the first N bars of both.
Prints: precision (share of auto notes that are right), recall (share of reference notes found), F1,
and pitch-only F1 per bar for the worst bars.
"""
import argparse
import collections

import mido

ap = argparse.ArgumentParser()
ap.add_argument("auto")
ap.add_argument("ref")
ap.add_argument("--bars", type=int, default=0)
ap.add_argument("--beats-per-bar", type=float, default=4)
ap.add_argument("--tol", type=float, default=0.125)
a = ap.parse_args()


def notes(path):
    mf = mido.MidiFile(path)
    out = []
    for tr in mf.tracks:
        t = 0
        for msg in tr:
            t += msg.time
            if msg.type == "note_on" and msg.velocity > 0:
                out.append((t / mf.ticks_per_beat, msg.note))
    out.sort()
    if out:
        s = out[0][0]
        out = [(t - s, p) for t, p in out]
    return out


A, R = notes(a.auto), notes(a.ref)
if a.bars:
    lim = a.bars * a.beats_per_bar
    A = [n for n in A if n[0] < lim]
    R = [n for n in R if n[0] < lim]
used = set()
match = 0
byR = collections.defaultdict(list)
for j, (t, p) in enumerate(R):
    byR[p].append((t, j))
hit_bars = collections.Counter()
for t, p in A:
    for tr, j in byR.get(p, []):
        if j not in used and abs(tr - t) <= a.tol:
            used.add(j)
            match += 1
            hit_bars[int(tr // a.beats_per_bar)] += 1
            break
prec = match / len(A) if A else 0
rec = match / len(R) if R else 0
f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0
print(f"auto {len(A)} notes, ref {len(R)} notes, matched {match}: precision {prec:.2f} recall {rec:.2f} F1 {f1:.2f}")
ref_bars = collections.Counter(int(t // a.beats_per_bar) for t, _ in R)
worst = sorted(ref_bars, key=lambda b: hit_bars[b] / ref_bars[b])[:8]
print("worst bars (found/ref):", ", ".join(f"{b + 1}:{hit_bars[b]}/{ref_bars[b]}" for b in sorted(worst)))
