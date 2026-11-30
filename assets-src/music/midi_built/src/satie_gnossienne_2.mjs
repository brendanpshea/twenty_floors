// Erik Satie, Gnossienne No. 2 (1890), "Avec etonnement" / "Ne sortez pas" / "Dans une grande bonte".
// Transcribed from the printed score: assets-src/music_scores/commons_Gnossiennes_1-6.pdf, PDF page 4 onward
// (Les Editions Outremontaises, 2006). No key signature (C major / A minor as printed), 4/4 (C) throughout.
// Pitch convention: a bare letter is a natural; every accidental is written explicitly, and accidentals carry
// to the end of the bar as printed.
// Triplet brackets: a bracket of three eighths sounds 1 beat (1/3 each). A bracket of quarter/dotted values is
// written as the sounding values of the printed notes at 2/3 of their nominal value, the last note absorbing the
// rest so the bracket fills 2 beats.
// Bars 3, 7 and 10 print 3 1/2 beats in the treble (dotted quarter group of 2 beats, then 8th rest and quarter rest);
// the bass is 4 beats there, so the treble is kept as printed and re-synchronised to the bass bar start (UNSURE).
// Dynamics: p at bar 1 (no other dynamic printed in bars 1-12; hairpins not modelled).
import { Score } from '../../../../tools/music/midi.mjs';

// Each entry: treble string, bass string, bass pedal (whole bar, sustained).
const BARS = {
  // 1: treble D5 8th, E5 quarter tied to E5 quarter (bracket of 3 = 2 beats); then triplet 8ths C5 D5 C5, D5 C5 D5.
  1:  { rh: 'd5:1/3 e5:5/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3', lh: 'r:1 bb3+d4+g4:1 b3+d4+f4:2', ped: 'g2' },
  // 2: treble Bb4 8th, C5 quarter tied to C5 quarter; triplets A4 B4 A4, B4 A4 B4. Bass as bar 1.
  2:  { rh: 'bb4:1/3 c5:5/3 a4:1/3 b4:1/3 a4:1/3 b4:1/3 a4:1/3 b4:1/3', lh: 'r:1 bb3+d4+g4:1 b3+d4+f4:2', ped: 'g2' },
  // 3: treble G4 8th, B-natural quarter tied to B-natural dotted quarter (bracket = 2 beats); then 8th rest + quarter rest.
  //    Treble sums to 3.5 beats as printed (UNSURE). Bass: rest, chord (half), chord (quarter) (chord 3 UNSURE).
  3:  { rh: 'g4:1/3 b4:5/3 r:0.5 r:1', lh: 'r:1 g3+c4+e4:2 g3+c4+e4:1', ped: 'g2', short: 3.5 },
  // 4: treble whole rest. Bass: rest, F3 A3 C4 (quarter), A3 C4 E4 (half). Pedal E2.
  4:  { rh: 'r:4', lh: 'r:1 f3+a3+c4:1 a3+c4+e4:2', ped: 'e2' },
  // 5: treble as bar 1. Bass as bar 1.
  5:  { rh: 'd5:1/3 e5:5/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3 c5:1/3 d5:1/3', lh: 'r:1 bb3+d4+g4:1 b3+d4+f4:2', ped: 'g2' },
  // 6: treble as bar 2. Bass: rest, Bb3 D4 G4 (quarter), A3 C4 E4 (half).
  6:  { rh: 'bb4:1/3 c5:5/3 a4:1/3 b4:1/3 a4:1/3 b4:1/3 a4:1/3 b4:1/3', lh: 'r:1 bb3+d4+g4:1 a3+c4+e4:2', ped: 'g2' },
  // 7: treble Ab4 8th, F4 quarter tied to F4 dotted quarter (bracket = 2 beats); 8th rest + quarter rest (3.5 beats as printed, UNSURE).
  //    Bass: rest, G3 Bb3 D4 (half), G3 B3 D4 (quarter). Pedal E2 (UNSURE).
  7:  { rh: 'ab4:1/3 f4:5/3 r:0.5 r:1', lh: 'r:1 g3+bb3+d4:2 g3+b3+d4:1', ped: 'e2', short: 3.5 },
  // 8: treble whole rest. Bass: rest, F3 A3 C4 (quarter), Gb3 C4 E4 (half, flat on G3 UNSURE). Pedal D2 (UNSURE).
  8:  { rh: 'r:4', lh: 'r:1 f3+a3+c4:1 gb3+c4+e4:2', ped: 'd2' },
  // 9: treble rest 8th + F4 G4 (triplet, bracket = 1 beat); Ab4 Bb4 Ab4 (Ab carries to end of bar); G4 F4 G4; A4 B4 A4.
  //    Bass: rest, Gb3 C4 E4 (half), G3 B3 E4 (quarter, UNSURE). Pedal D2.
  9:  { rh: 'r:1/3 f4:1/3 g4:1/3 ab4:1/3 bb4:1/3 ab4:1/3 g4:1/3 f4:1/3 g4:1/3 a4:1/3 b4:1/3 a4:1/3', lh: 'r:1 gb3+c4+e4:2 g3+b3+e4:1', ped: 'd2' },
  // 10: treble B-natural 8th, B-natural quarter tied to B-natural dotted quarter; 8th rest + quarter rest (3.5 as printed, UNSURE).
  //     Bass: rest, A3 C4 E4 (half, UNSURE), G3 C4 E4 (quarter, UNSURE). Pedal E2.
  10: { rh: 'b4:1/3 b4:5/3 r:0.5 r:1', lh: 'r:1 a3+c4+e4:2 g3+c4+e4:1', ped: 'e2', short: 3.5 },
  // 11: treble rest 8th + F4 G4 (bracket = 1 beat); Ab4 Bb4 C5; D5 C5 B4; A4 B4 A4.
  //     Bass: rest, G3 Bb3 D4 (half), G3 B3 D4 (quarter). Pedal D2 (UNSURE).
  11: { rh: 'r:1/3 f4:1/3 g4:1/3 ab4:1/3 bb4:1/3 c5:1/3 d5:1/3 c5:1/3 b4:1/3 a4:1/3 b4:1/3 a4:1/3', lh: 'r:1 g3+bb3+d4:2 g3+b3+d4:1', ped: 'd2' },
  // 12: treble all B-natural: 8th, quarter tied through half to quarter, 8th (fitted to 4 beats; UNSURE rhythm).
  //     Bass: rest, A3 C4 E4 (half, natural on C4 UNSURE), G3 C4 E4 (quarter, UNSURE). Pedal E2.
  12: { rh: 'b4:0.4 b4:3.2 b4:0.4', lh: 'r:1 a3+c4+e4:2 g3+c4+e4:1', ped: 'e2' },
};

// Playing order with repeats written out (no repeat signs seen in bars 1-12).
const ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const VEL = 48;
const s = new Score({ title: 'Gnossienne No. 2', composer: 'Erik Satie', bpm: 66, timeSig: [4, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');

let t0 = 0;
for (const n of ORDER) {
  const b = BARS[n];
  rh.at(t0).notes(b.rh, VEL);
  const got = rh.cursor - t0;
  const want = b.short ?? 4;
  if (Math.abs(got - want) > 1e-6) throw new Error(`bar ${n}: treble sums to ${got}, expected ${want}`);
  lh.at(t0).notes(`${b.lh} |`, VEL - 6);
  lh.put(t0, b.ped, 3.8, VEL - 14);
  t0 += 4;
}

s.save(import.meta.url);
