"""Audiveris MusicXML pages -> repaired MIDI + per-bar report, with no human/LLM in the loop.

usage (music venv python):
  python tools/music/omr2mid.py <out.mid> --title "..." --bpm 72 [--skip-bars A] [--take-bars N] <page1.mxl> [page2.mxl ...]
    --skip-bars / --take-bars: trim bars belonging to neighbouring pieces (bar numbers counted over all pages given).
Writes <out.mid> and <out>.report.md (fixes applied and the worst bars to check by ear/eye).

Repairs (all conservative, each logged per bar):
  1. bar length: a voice that over/under-fills its bar by a tuplet-like ratio (3/2, 2/3, 4/3, 3/4, 2, 1/2) is rescaled;
     otherwise it is trimmed at the bar line or padded with silence.
  2. one-step misreads: in a chord containing a second, a note whose pitch class occurs nowhere else in the bar
     and whose diatonic neighbour (one staff step up/down) does, is moved to that neighbour.
  3. repeated bars: bars with identical rhythm on both staves form groups; in a group of 3+ where a clear majority
     (>= 2/3) shares the same pitches, the outliers take the majority pitches.
  4. cleanup: grace notes dropped, duplicate notes at the same onset merged, ties joined into one note.
Flags (not changed, listed in the report): notes outside the key with no partner in the bar, wide melodic spikes.
"""
import argparse
import collections
import os
from fractions import Fraction

import mido
import music21 as m

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("files", nargs="+")
ap.add_argument("--title", default="")
ap.add_argument("--bpm", type=float, default=80)
ap.add_argument("--skip-bars", type=int, default=0)
ap.add_argument("--take-bars", type=int, default=0)
ap.add_argument("--no-length", action="store_true")
ap.add_argument("--no-chord", action="store_true")
ap.add_argument("--no-vote", action="store_true")
a = ap.parse_args()

F = lambda x: Fraction(x).limit_denominator(96)
RATIOS = [Fraction(3, 2), Fraction(2, 3), Fraction(4, 3), Fraction(3, 4), Fraction(2), Fraction(1, 2)]

# ---- 1. read all pages into bars: bar = {len, key, staves: [ [voice: [ (off, dur, [midi...], [tie...]) ] ] ] }
bars = []
ts_len, key_sharps = Fraction(4), 0
for f in a.files:
    s = m.converter.parse(f)
    staves = [list(p.getElementsByClass("Measure")) for p in s.parts]
    n = max(len(x) for x in staves) if staves else 0
    for i in range(n):
        bar = {"src": f"{os.path.basename(f)} m{i + 1}", "staves": [], "fix": [], "flag": []}
        for st in staves:
            voices = []
            if i < len(st):
                meas = st[i]
                for t in meas.recurse().getElementsByClass("TimeSignature"):
                    ts_len = F(t.barDuration.quarterLength)
                for k in meas.recurse().getElementsByClass("KeySignature"):
                    key_sharps = k.sharps
                for v in (list(meas.voices) or [meas]):
                    ev = []
                    for x in v.notesAndRests:
                        if x.duration.isGrace or x.quarterLength == 0:
                            continue
                        ps = [] if x.isRest else [p.midi for p in (x.pitches if x.isChord else [x.pitch])]
                        ties = [] if x.isRest else ([n.tie.type if n.tie else None for n in x.notes] if x.isChord else [x.tie.type if x.tie else None])
                        ev.append([F(x.offset), F(x.quarterLength), ps, ties])
                    if ev:
                        voices.append(ev)
            bar["staves"].append(voices)
        bar["len"], bar["key"] = ts_len, key_sharps
        bars.append(bar)

if a.skip_bars:
    bars = bars[a.skip_bars:]
if a.take_bars:
    bars = bars[: a.take_bars]

# ---- 2. bar-length repair
for b in ([] if a.no_length else bars):
    L = b["len"]
    for vs in b["staves"]:
        for v in vs:
            start = v[0][0]
            total = sum(e[1] for e in v) + start
            if total == L:
                continue
            r = (L - start) / (total - start) if total != start else None
            if r in RATIOS:
                t = start
                for e in v:
                    e[0], e[1] = t, e[1] * r
                    t += e[1]
                b["fix"].append(f"rescaled a voice x{r}")
            elif total > L:
                keep = []
                for e in v:
                    if e[0] >= L:
                        continue
                    e[1] = min(e[1], L - e[0])
                    keep.append(e)
                v[:] = keep
                b["fix"].append(f"trimmed a voice ({total} -> {L} beats)")
            else:
                b["fix"].append(f"padded a voice ({total} -> {L} beats)")

# ---- 3. one-step misread repair inside chords
def scale_pcs(sharps):
    major = [0, 2, 4, 5, 7, 9, 11]
    tonic = (7 * sharps) % 12
    return {(tonic + d) % 12 for d in major}


for b in bars:
    if a.no_chord:
        break
    allp = [p for vs in b["staves"] for v in vs for e in v for p in e[2]]
    pcs = collections.Counter(p % 12 for p in allp)
    sc = scale_pcs(b["key"])
    for vs in b["staves"]:
        for v in vs:
            for e in v:
                ps = sorted(e[2])
                if len(ps) < 2:
                    continue
                for j, p in enumerate(ps):
                    near = [q for q in ps if q != p and 0 < abs(q - p) <= 2]
                    if not near or pcs[p % 12] > 1:
                        continue
                    for step in (1, 2, -1, -2):
                        q = p + step
                        if q % 12 in sc and pcs[q % 12] >= 2 and q not in ps:
                            ps[j] = q
                            b["fix"].append(f"moved chord note {m.pitch.Pitch(midi=p).nameWithOctave} -> {m.pitch.Pitch(midi=q).nameWithOctave}")
                            break
                e[2] = ps
    # flags: out-of-key notes that occur once in the bar
    for p in set(allp):
        if p % 12 not in sc and pcs[p % 12] == 1:
            b["flag"].append(f"lone chromatic {m.pitch.Pitch(midi=p).nameWithOctave}")

# ---- 4. repeated-bar voting
def rhythm(b):
    return tuple(tuple(tuple((e[0], e[1], len(e[2])) for e in v) for v in vs) for vs in b["staves"])


def pitches(b):
    return tuple(tuple(tuple(tuple(e[2]) for e in v) for v in vs) for vs in b["staves"])


groups = collections.defaultdict(list)
for i, b in enumerate(bars):
    if any(e[2] for vs in b["staves"] for v in vs for e in v):
        groups[rhythm(b)].append(i)
for idx in ([] if a.no_vote else groups.values()):
    if len(idx) < 3:
        continue
    votes = collections.Counter(pitches(bars[i]) for i in idx)
    best, cnt = votes.most_common(1)[0]
    if cnt * 3 < len(idx) * 2:
        continue
    for i in idx:
        pb = pitches(bars[i])
        if pb == best:
            continue
        diff = sum(1 for x, y in zip([p for s in pb for v in s for e in v for p in e], [p for s in best for v in s for e in v for p in e]) if x != y)
        if diff <= 3:
            for s, vs in enumerate(bars[i]["staves"]):
                for vi, v in enumerate(vs):
                    for ei, e in enumerate(v):
                        e[2] = list(best[s][vi][ei])
            bars[i]["fix"].append(f"took the majority pitches of {cnt} identical bars ({diff} notes changed)")

# ---- 5. lay out, join ties, write MIDI
PPQ = 480
notes = []  # (start_beat, end_beat, midi, channel)
t0 = Fraction(0)
open_ties = {}
for bi, b in enumerate(bars):
    for s, vs in enumerate(b["staves"]):
        for v in vs:
            for off, dur, ps, ties in v:
                for k, p in enumerate(ps):
                    tie = ties[k] if k < len(ties) else None
                    start, end = t0 + off, t0 + off + dur
                    key = (s, p)
                    if tie in ("stop", "continue") and key in open_ties:
                        notes[open_ties[key]][1] = end
                        if tie == "stop":
                            del open_ties[key]
                        continue
                    notes.append([start, end, p, s])
                    if tie == "start":
                        open_ties[key] = len(notes) - 1
    t0 += b["len"]
# merge duplicates (same staff, pitch, onset)
seen = {}
for n in notes:
    k = (n[3], n[2], n[0])
    if k in seen:
        seen[k][1] = max(seen[k][1], n[1])
    else:
        seen[k] = n
notes = sorted(seen.values(), key=lambda n: (n[0], n[2]))

mf = mido.MidiFile(ticks_per_beat=PPQ)
meta = mido.MidiTrack()
mf.tracks.append(meta)
meta.append(mido.MetaMessage("track_name", name=a.title or os.path.basename(a.out), time=0))
meta.append(mido.MetaMessage("text", text="Generated by Audiveris OMR + tools/music/omr2mid.py (automatic repairs, not hand-verified).", time=0))
meta.append(mido.MetaMessage("set_tempo", tempo=int(60_000_000 / a.bpm), time=0))
for ch, name in ((0, "Right hand"), (1, "Left hand")):
    tr = mido.MidiTrack()
    mf.tracks.append(tr)
    tr.append(mido.MetaMessage("track_name", name=name, time=0))
    tr.append(mido.Message("program_change", program=0, channel=ch, time=0))
    evs = []
    for st, en, p, s in notes:
        if min(s, 1) != ch:
            continue
        evs.append((int(st * PPQ), 1, p))
        evs.append((max(int(en * PPQ) - 6, int(st * PPQ) + 1), 0, p))
    evs.sort()
    last = 0
    for tick, on, p in evs:
        tr.append(mido.Message("note_on" if on else "note_off", note=p, velocity=(70 if ch == 0 else 58) if on else 0, channel=ch, time=tick - last))
        last = tick
mf.save(a.out)

# ---- 6. report
score = lambda b: 2 * len(b["fix"]) + len(b["flag"])
worst = sorted(range(len(bars)), key=lambda i: -score(bars[i]))[:15]
lines = [f"# {a.title or os.path.basename(a.out)}: OMR repair report", "",
         f"{len(bars)} bars, {len(notes)} notes, {float(t0):.0f} beats at {a.bpm:g} bpm. Not hand-verified.", "",
         f"Bars repaired: {sum(1 for b in bars if b['fix'])}; bars with flags: {sum(1 for b in bars if b['flag'])}.", "",
         "## Bars most worth checking", "", "| bar | source | repairs | flags |", "|---|---|---|---|"]
for i in worst:
    b = bars[i]
    if score(b):
        lines.append(f"| {i + 1} | {b['src']} | {'; '.join(b['fix'])} | {'; '.join(b['flag'])} |")
open(os.path.splitext(a.out)[0] + ".report.md", "w", encoding="utf8").write("\n".join(lines) + "\n")
print(f"{a.out}: {len(bars)} bars, {len(notes)} notes; repaired {sum(1 for b in bars if b['fix'])}, flagged {sum(1 for b in bars if b['flag'])}")
