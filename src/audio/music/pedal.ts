import { isPedalProgram } from './instruments';
import type { PedalEvent, Score } from './types';

const MAX_HOLD = 10;

/** Time the pedal next lifts at or after `t`, or null if it is up at `t`. */
function pedalLiftAfter(events: PedalEvent[], t: number): number | null {
  let down = false;
  for (const e of events) {
    if (e.t > t) break;
    down = e.down;
  }
  if (!down) return null;
  const next = events.find((e) => e.t > t && !e.down);
  return next ? next.t : t + MAX_HOLD;
}

/** Sets every piano note's release time from the sustain pedal data. Mutates and returns the score. */
export function applyPedal(score: Score): Score {
  const byCh = new Map<number, PedalEvent[]>();
  for (const p of score.pedals) {
    const l = byCh.get(p.ch);
    if (l) l.push(p);
    else byCh.set(p.ch, [p]);
  }
  for (const n of score.notes) {
    n.end = n.t + n.dur;
    if (n.drum || !isPedalProgram(n.program)) continue;
    const ev = byCh.get(n.ch) ?? byCh.get(-1) ?? [];
    const lift = pedalLiftAfter(ev, n.t + n.dur);
    if (lift !== null) n.end = Math.min(lift, n.t + n.dur + MAX_HOLD);
  }
  return score;
}

/** Automatic pedal (channel -1 = all piano channels): re-pedal at bar lines where the bass changes, and at least every second bar. */
export function autoPedal(score: Score): PedalEvent[] {
  const bar = (60 / score.bpm) * score.beatsPerBar;
  const out: PedalEvent[] = [];
  if (!(bar > 0.2)) return out;
  const bars = Math.ceil(score.duration / bar);
  let prevBass = -1;
  let sinceLift = 99;
  let down = false;
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar;
    let bass = 200;
    for (const n of score.notes) {
      if (n.t >= t0 + bar) break;
      if (n.t >= t0 - 0.05 && !n.drum && n.midi < bass) bass = n.midi;
    }
    const pc = bass === 200 ? -1 : bass % 12;
    if (pc !== prevBass || sinceLift >= 2) {
      if (down) out.push({ t: Math.max(0, t0 - 0.02), down: false, ch: -1 });
      out.push({ t: t0 + 0.04, down: true, ch: -1 });
      down = true;
      sinceLift = 1;
    } else sinceLift++;
    if (pc !== -1) prevBass = pc;
  }
  if (down) out.push({ t: score.duration + 0.5, down: false, ch: -1 });
  return out;
}
