// Gnomus ("1. Gnomus"), from Pictures at an Exhibition (Modest Mussorgsky, 1874, original piano version).
// Transcribed bar by bar from the printed score: assets-src/music_scores/commons_Mussorgsky_Pictures_Exhibition_Piano_Score.pdf,
// PDF pages 5-7 (page 7 top is the end of the piece, followed by a Promenade). Key signature six flats (Bb Eb Ab Db Gb Cb),
// written explicitly in every pitch name below (bare letters are naturals as printed; double flats are spelled as the
// sounding natural note, e.g. Ebb = d). Accidentals last to the end of the bar.
// Tempo: the printed words only (no metronome marks); bpm values here are my reading of them.
// Grace notes (acciaccature): 1/8 beat taken from the following note. Ties: a token that starts with '=' continues the same pitch
// held from the previous bar. Fermatas are not stretched. Dynamics: ff 100, f 85, mf 70, p 48; sf accents 100 (written '@100').
// Repeat: bars 19-28 (start repeat before 19, end repeat after 28) are played twice.
import { Score, pitch as pitchOf } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Gnomus', composer: 'Modest Mussorgsky', bpm: 132, timeSig: [3, 4] });
const RH = s.track('Right hand'), LH = s.track('Left hand');
let at = 0;
let barLen = 3;
const meter = (num, den) => { s.meter(at, [num, den]); barLen = (num * 4) / den; return barLen; };
const VEL = { pp: 35, p: 48, mp: 58, mf: 70, f: 85, ff: 100 };
let curV = VEL.ff;
const dyn = (v) => { curV = VEL[v] ?? v; };
const num = (t) => { const [a, b] = t.split('/'); return b ? Number(a) / Number(b) : Number(a); };
// lay one voice of one hand from the bar start; ties ('=' prefix) extend the previous note of the same pitch
function lay(track, voice, vdef) {
  let t = at, tot = 0;
  for (const tok of voice.trim().split(/\s+/)) {
    if (!tok) continue;
    const [body, vs] = tok.split('@');
    const [pn, ds] = body.split(':');
    const d = num(ds);
    if (pn === 'r') { t += d; tot += d; continue; }
    if (pn.includes('~')) {   // trill: main~aux, alternating in 32nds (1/8 beat), starting on the main note
      const [m, x] = pn.split('~');
      const steps = Math.round(d / 0.125);
      for (let k = 0; k < steps; k++) track.put(t + k * 0.125, k % 2 ? x : m, 0.125 * 0.95, vs ? Number(vs) : vdef);
      t += d; tot += d; continue;
    }
    const tie = pn.startsWith('=');
    const names = (tie ? pn.slice(1) : pn).split('+');
    const v = vs ? Number(vs) : vdef;
    for (const n of names) {
      if (tie) {
        const mp = pitchOf(n);
        let ev = null;
        for (let i = track.events.length - 1; i >= 0; i--) { const e = track.events[i]; if (e.p === mp && e.t + e.d >= t - 1.2 && e.t < t) { ev = e; break; } }
        if (!ev) throw new Error('tie target not found: ' + tok + ' at beat ' + t);
        ev.d = t + d * 0.95 - ev.t;
      } else track.put(t, n, d * 0.95, v);
    }
    t += d; tot += d;
  }
  return tot;
}
function bar(n, rh, lh, len = barLen) {
  for (const [track, voices, nm] of [[RH, rh, 'RH'], [LH, lh, 'LH']])
    for (const v of voices) {
      const tot = lay(track, v, curV);
      if (Math.abs(tot - len) > 1e-9) throw new Error(`bar ${n} ${nm}: voice sums to ${tot}, bar is ${len}: ${v}`);
    }
  at += len;
}
const tempo = (bpm) => s.tempo(at, bpm);
const FIGR = 'cb4:1/2 eb3:1/2 d3:1/2 cb4:1/2 bb3:1/2 d3:1/2';        // ff figure, right hand (natural d3 after the natural sign)
const FIGL = 'cb3:1/2 eb2:1/2 d2:1/2 cb3:1/2 bb2:1/2 d2:1/2';        // same, left hand
const FIG2R = 'cb4:1/2 eb3:1/2 d3:1/2 cb4:1/2 bb3:1/2 db3:1/2';      // Ebb (= d) instead, then Db
const FIG2L = 'cb3:1/2 eb2:1/2 d2:1/2 cb3:1/2 bb2:1/2 db2:1/2';
const B8R = 'fb3:1@100 bb3:1/2 cb3:1/2 eb3:1@100', B8L = 'fb2:1@100 bb2:1/2 cb2:1/2 eb2:1@100';
const B9R = 'bb3:1/2 bb2:1/2 d3:1@100 bb2:1/2 r:1/2', B9L = 'bb2:1/2 bb1:1/2 d2:1@100 bb1:1/2 r:1/2';
const GR = (hi, lo, v = '') => `${hi}:1/8${v} ${lo}:7/8${v}`;       // grace note + main note filling one beat

// ================= page 5 (PDF) =================
tempo(132); dyn('ff');                                   // "sempre vivo"
bar(1, [FIGR], [FIGL]); // ok
bar(2, ['gb3:3@100'], ['gb2:3@100']); // ok (sf, fermata, tied on)
bar(3, ['=gb3:2 gb3:1/2 r:1/2'], ['=gb2:2 gb2:1/2 r:1/2']); // ok
tempo(112); dyn('p');                                    // "meno vivo"
bar(4, [FIGR], [FIGL]); // ok
bar(5, ['gb3:3'], ['gb2:3']); // ok (tied on)
bar(6, ['=gb3:3'], ['=gb2:3']); // ok
tempo(132); dyn('ff');                                   // "sempre vivo"
bar(7, [FIG2R], [FIG2L]); // ok
bar(8, [B8R], [B8L]); // ok (sf on beats 1 and 3)
bar(9, [B9R], [B9L]); // ok
bar(10, ['bb3+bb4:1 bb4+bb6:1 r:1'], ['bb2:1 bb4:1 r:1']); // ok (treble clef; 8va on the upper bb5 of beat 2 -> bb6; fermata rest)
bar(11, [FIGR], [FIGL]); // ok
bar(12, ['gb3:3@100'], ['gb2:3@100']); // ok (sf, fermata, tied on)
bar(13, ['=gb3:2 gb3:1/2 r:1/2'], ['=gb2:2 gb2:1/2 r:1/2']); // ok
bar(14, [FIG2R], [FIG2L]); // ok
bar(15, [B8R], [B8L]); // ok
bar(16, [B9R], [B9L]); // ok
bar(17, ['bb3+bb4:1@100 bb4+bb5:1@100 bb5+bb6:1@100'], ['bb2:1@100 bb3:1@100 bb4:1@100']); // ok (sf on each beat)
bar(18, ['r:3'], ['r:3']); // ok (fermata)
// ---- repeat: bars 19-28 played twice ----
function bars19to28() {
  dyn('f');
  bar(19, ['gb5+bb5+f6:1@100 gb5+bb5+eb6:2@100'], [GR('eb1', 'eb2', '@100') + ' eb2:2@100']); // ok
  bar(20, ['=gb5+bb5+eb6:1 =gb5+bb5+eb6:1/2 r:1/2 r:1'], ['=eb2:3']); // ok
  bar(21, ['eb5+gb5+db6:1@100 eb5+gb5+c6:3/2@100 r:1/2'], ['a2:3@100']); // ok
  bar(22, ['cb5+eb5+ab5:1@100 cb5+eb5+gb5:3/2@100 r:1/2'], ['gb3:3@100']); // ok
  bar(23, ['gb4+bb4+f5:1@100 gb4+bb4+eb5:2@100'], [GR('eb1', 'eb2', '@100') + ' eb2:2@100']); // ok
  bar(24, ['=gb4+bb4+eb5:1 =gb4+bb4+eb5:1/2 r:1/2 r:1'], ['=eb2:3']); // ok
  bar(25, ['eb4+gb4+db5:1@100 eb4+gb4+c5:3/2@100 r:1/2'], ['a2:3@100']); // ok
  bar(26, ['cb4+eb4+ab4:1@100 cb4+eb4+gb4:3/2@100 r:1/2'], ['gb3:3@100']); // ok
  bar(27, ['r:1 ' + GR('cb4', 'bb3') + ' ' + GR('cb3', 'bb2')], ['r:1 ' + GR('cb3', 'bb2') + ' ' + GR('cb2', 'bb1')]); // ok
  bar(28, ['r:3'], ['r:3']); // ok (fermata)
}
bars19to28(); bars19to28();
dyn('ff');
bar(29, [FIGR], [FIGL]); // ok
bar(30, ['gb3:2@100 ' + GR('cb3', 'bb2')], ['gb2:2@100 ' + GR('cb2', 'bb1')]); // ok
bar(31, ['=bb2:1/2 r:1/2 r:1 r:1'], ['=bb1:1/2 r:1/2 r:1 r:1']); // ok (fermata on the first rest)
bar(32, [FIG2R], [FIG2L]); // ok
bar(33, [B8R], [B8L]); // ok
bar(34, [B9R], [B9L]); // ok
bar(35, ['r:1 ' + GR('cb4', 'bb3') + ' ' + GR('cb3', 'bb2')], ['r:1 ' + GR('cb3', 'bb2') + ' ' + GR('cb2', 'bb1')]); // ok
bar(36, ['cb3:3@100'], ['cb2:3@100']); // ok (sf, diminuendo, fermata)
bar(37, ['bb2:1@85 r:2'], ['bb1:1@85 r:2']); // ok (fermata on the rests)
// ---- Poco meno mosso, pesante, 4/4 ----
meter(4, 4); tempo(92); dyn('mf');
bar(38, ['eb3:2 a3+a4:2'], ['eb1+eb2:2 a1+a2:2']); // ok
bar(39, ['eb3:2 bb3+bb4:2'], ['eb1+eb2:2 bb1+bb2:2']); // ok
bar(40, ['eb3:2 eb4+eb5:1 d4+d5:1'], ['eb1+eb2:2 c2+c3:1 cb2+cb3:1']); // ok
bar(41, ['fb4+fb5:2 eb4+eb5:2'], ['db2+db3:2 c2+c3:2']); // ok
bar(42, ['eb3:1 eb4+eb5:1 d4+d5:1 gb4+gb5:1'], ['eb1+eb2:1 c2+c3:1 cb2+cb3:1 eb2+eb3:1']); // ok
bar(43, ['f4+f5:1 bb3+bb4:1 f4+f5:2'], ['d2+d3:1 gb1+gb2:1 d2+d3:2']); // ok
bar(44, ['gb4+gb5:1 f4+f5:1 bb3+bb4:1 gb4+gb5:1'], ['eb2+eb3:1 d2+d3:1 gb1+gb2:1 d2+d3:1']); // ok (last LH dyad: Ebb carried from beat 2)
// ---- Vivo, 3/4 ----
meter(3, 4); tempo(144); dyn('ff');
bar(45, [FIGR], [FIGL]); // ok
bar(46, ['gb3:1 r:2'], ['gb2:1 r:2']); // ok (fermata on the first rest)
// ================= page 6 (PDF) =================
// back in 4/4, same material and tempo as bars 38-44 ("Poco meno mosso, pesante")
meter(4, 4); tempo(92); dyn('mf');
bar(47, ['eb3:2 a3+a4:2'], ['eb1+eb2:2 a1+a2:2']); // ok
bar(48, ['eb3:2 bb3+bb4:2'], ['eb1+eb2:2 bb1+bb2:2']); // ok
bar(49, ['eb3:2 f4+f5:1 fb4+fb5:1'], ['eb1+eb2:2 db2+db3:1 c2+c3:1']); // ok
bar(50, ['ab4+ab5:2 g4+g5:2'], ['fb2+fb3:2 eb2+eb3:2']); // ok (g = Abb)
bar(51, ['eb3:1 f4+f5:1 fb4+fb5:1 ab4+ab5:1'], ['eb1+eb2:1 db2+db3:1 c2+c3:1 fb2+fb3:1']); // ok
bar(52, ['g4+g5:1 db4+db5:1 g4+g5:2'], ['eb2+eb3:1 a1+a2:1 eb2+eb3:2']); // ok (RH Abb carried to the half note; LH a = Bbb)
bar(53, ['ab4+ab5:1 g4+g5:1 db4+db5:1 g4+g5:1'], ['fb2+fb3:1 eb2+eb3:1 a1+a2:1 eb2+eb3:1']); // ok (beat 4 RH: Abb carried)
// ---- 3/4, ff (Vivo figure in the treble) ----
meter(3, 4); tempo(144); dyn('ff');
bar(54, ['fb4:1/2 ab3:1/2 g3:1/2 fb4:1/2 eb4:1/2 g3:1/2'], ['fb3:1/2 ab2:1/2 g2:1/2 fb3:1/2 eb3:1/2 g2:1/2']); // ok (g = Abb carried to the last note)
bar(55, ['cb4:1 r:2'], ['cb3:1 r:2']); // ok (fermata on the first rest)
// ---- Meno mosso, 4/4, mf ----
meter(4, 4); tempo(88); dyn('mf');
bar(56, ['ab3:2 d4+d5:2'], ['ab1+ab2:2 d2+d3:2']); // ok
bar(57, ['ab3:2 eb4+eb5:2'], ['ab1+ab2:2 eb2+eb3:2']); // ok
// ---- Vivo, 3/4, ff ----
meter(3, 4); tempo(144); dyn('ff');
bar(58, ['cb5:1/2 eb4:1/2 d4:1/2 cb5:1/2 bb4:1/2 eb4:1/2'], ['cb4:1/2 eb3:1/2 d3:1/2 cb4:1/2 bb3:1/2 eb3:1/2']); // ok
bar(59, ['gb4:1 r:2'], ['gb3:1 r:2']); // ok (fermata on the first rest)
// ---- 4/4, ff: octave dyads in both hands ----
meter(4, 4); tempo(92); dyn('ff');
bar(60, ['eb4+eb5:1/8 eb5+eb6:15/8 d5+d6:1 gb5+gb6:1'], ['eb2+eb3:1/8 eb1+eb2:7/8 r:1 eb3+eb4:2']); // ok (grace dyad; d = Ebb)
bar(61, ['f5+f6:1 bb4+bb5:1 fb5+fb6:2'], ['d3+d4:2 db3+db4:2']); // ok (LH d = Ebb)
bar(62, ['eb5+eb6:2 d5+d6:1 ab4+ab5:1'], ['c3+c4:2 cb3+cb4:2']); // ok
bar(63, ['db5+db6:1 gb4+gb5:1 c5+c6:2'], ['bb2+bb3:2 a2+a3:2']); // ok (LH a = Bbb)
bar(64, ['cb5+cb6:2 bb4+bb5:1 eb4+eb5:1'], ['ab2+ab3:2 g2+g3:2']); // ok
bar(65, ['a4+a5:2 ab4+ab5:1 d4+d5:1'], ['gb2+gb3:2 f2+f3:2']); // ok (RH a = Bbb)
bar(66, ['eb4+eb5:1/8 eb5+eb6:15/8 d5+d6:2'], ['eb2+eb3:1/8 eb1+eb2:15/8 fb2+fb3:1 cb3+cb4:1']); // ok (grace dyad; d = Ebb)
bar(67, ['db5+db6:2 c5+c6:2'], ['bb2+bb3:1 eb2+eb3:1 a2+a3:2']); // ok (LH a = Bbb)
bar(68, ['cb5+cb6:2 bb4+bb5:2'], ['ab2+ab3:2 g2+g3:1 db2+db3:1']); // ok
bar(69, ['a4+a5:2 ab4+ab5:2'], ['c2+c3:1 gb2+gb3:1 f2+f3:2']); // ok (RH a = Bbb)
bar(70, ['g4+g5:2 gb4+gb5:2'], ['fb2+fb3:1 cb2+cb3:1 eb2+eb3:2']); // ok (RH g = Abb)
bar(71, ['f4+f5:2 fb4+fb5:1 r:1'], ['d2+d3:1 bb1+bb2:1 db2+db3:1 r:1']); // ok (LH d = Ebb)
// ---- 3/4: "poco a poco accelerando", right hand rests in 72-75, 77, 81, 85; left hand trills ('~' = trill with the upper neighbour,
//      played as 32nds) and sextuplet sixteenth runs (six notes in the time of one quarter) ----
meter(3, 4); dyn('p');
let accelN = 0;
const accel = () => { tempo(Math.round(92 + 2.25 * accelN)); accelN++; };   // 92 -> 132 bpm over bars 72-90 (arrives at "sempre vivo")
const ASC = 'eb2:1/6 e2:1/6 f2:1/6 gb2:1/6 g2:1/6 ab2:1/6';      // chromatic run up
const DESC = 'a2:1/6 ab2:1/6 g2:1/6 gb2:1/6 f2:1/6 fb2:1/6';     // chromatic run down
accel(); bar(72, ['r:3'], ['eb2~f2:3@48']); // ok (p, hairpin crescendo begins)
dyn(62); accel(); bar(73, ['r:3'], ['eb2~f2:2 ' + ASC]); // ok (crescendo)
dyn('f'); accel(); bar(74, ['r:3'], ['a2~bb2:3']); // ok (f)
dyn(72); accel(); bar(75, ['r:3'], ['a2~bb2:2 ' + DESC]); // ok (dim.)
dyn('p'); accel(); bar(76, ['gb5+bb5+f6:1 gb5+bb5+eb6:2'], ['eb2:3']); // ok
accel(); bar(77, ['r:3'], ['eb2~f2:2 ' + ASC]); // ok
accel(); bar(78, ['eb5+gb5+db6:1 eb5+gb5+c6:3/2 r:1/2'], ['a2~bb2:3']); // ok
accel(); bar(79, ['cb5+eb5+ab5:1 cb5+eb5+gb5:3/2 r:1/2'], ['a2~bb2:2 ' + DESC]); // ok
accel(); bar(80, ['gb4+bb4+f5:1 gb4+bb4+eb5:2'], ['eb2~f2:3']); // ok
accel(); bar(81, ['r:3'], ['eb2~f2:2 ' + ASC]); // ok
accel(); bar(82, ['eb4+gb4+db5:1 eb4+gb4+c5:3/2 r:1/2'], ['a2~bb2:3']); // ok
accel(); bar(83, ['cb4+eb4+ab4:1 cb4+eb4+gb4:3/2 r:1/2'], ['a2~bb2:2 ' + DESC]); // ok
accel(); bar(84, ['gb3+bb3+f4:1 gb3+bb3+eb4:3/2 r:1/2'], ['eb2~f2:3']); // ok
dyn(60); accel(); bar(85, ['r:3'], ['eb2~f2:2 ' + ASC]); // ok (cresc.)
// ================= page 7 (PDF), top: end of the piece =================
dyn('mf'); accel(); bar(86, ['eb3+gb3+db4:1 eb3+gb3+c4:3/2 r:1/2'], ['a2~bb2:3']); // ok (mf)
// 11 notes in the time of one bar (11-tuplet of sixteenths over 3 beats): chromatic from A up to Ab, crescendo
dyn(78); accel(); bar(87, ['r:3'], ['a2:3/11 bb2:3/11 b2:3/11 c3:3/11 db3:3/11 d3:3/11 eb3:3/11 f3:3/11 gb3:3/11 g3:3/11 ab3:3/11']); // ok
dyn(85); accel(); bar(88, ['eb4+gb4+db5:1 eb4+gb4+c5:3/2 r:1/2'], ['a3~bb3:3']); // ok (cresc.)
dyn(90); accel(); bar(89, ['r:3'], ['a3~bb3:3']); // ok (LH written Bbb3 = a3, treble clef from beat 3)
// ---- "sempre vivo", f ----
tempo(132); dyn('f');
bar(90, ['ab4+cb5+eb5:1 ab4+cb5+eb5+fb5:3/2 r:1/2'], ['ab3+cb4+eb4:1 ab3+cb4+eb4+fb4:3/2 r:1/2']); // ok (LH now in treble clef)
bar(91, ['r:3'], ['r:3']); // ok (one-bar rest)
dyn('ff');
bar(92, ['ab4+cb5+eb5:2 ab4+cb5+eb5+fb5:1'], ['ab3+cb4+eb4:2 ab3+cb4+eb4+fb4:1']); // ok
bar(93, ['=ab4+cb5+eb5+fb5:2 r:1'], ['ab3+cb4+eb4+fb4:2 r:1']); // ok (RH tied from bar 92; fermata on the rest)
// ---- "velocissimo", "con tutta forza" ----
tempo(160);
bar(94, ['r:2 cb5:1'], ['r:3']); // ok
bar(95, ['bb4:1/2 f4:1/2 gb4:1/2 a4:1/2 bb4:1/2 cb5:1/2'], ['gb4:1/2 d4:1/2 eb4:1/2 cb4:1/2 bb3:1/2 d4:1/2']); // ok
bar(96, ['a4:1/2 bb4:1/2 d5:1/2 eb5:1/2 f5:1/2 gb5:1/2'], ['eb4:1/2 d4:1/2 cb4:1/2 bb3:1/2 a3:1/2 bb3:1/2']); // ok
bar(97, ['f5:1/2 d5:1/2 eb5:1/2 f5:1/2 gb5:1/2 a5:1/2'], ['a3:1/2 f3:1/2 gb3:1/2 d3:1/2 eb3:1/2 cb3:1/2']); // ok
bar(98, ['bb5:1/2 cb6:1/2 a5:1/2 bb5:1/2 d6:1/2 eb6:1/2'], ['bb2:1/2 a2:1/2 cb3:1/2 bb2:1/2 f2:1/2 gb2:1/2']); // ok
bar(99, ['eb5+bb5+gb6:1/2 r:1/2 r:1 r:1'], ['eb2+bb2+gb3:1/2 r:1/2 r:1 r:1']); // ok (Eb minor chord; fermata on the last rest)

s.save(import.meta.url);
