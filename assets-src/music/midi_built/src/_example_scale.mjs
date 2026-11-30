// Example and self-test for tools/music/midi.mjs (not a piece).
import { Score } from '../../../../tools/music/midi.mjs';
const s = new Score({ title: 'Test scale', composer: 'none', bpm: 90, timeSig: [3, 4] });
const rh = s.track('Right hand');
const lh = s.track('Left hand');
rh.at(0).notes('c5:1 d5:1 e5:1 | f5:1.5 e5:0.5 d5:1 | c5+e5+g5:3@80 |');
lh.at(0).chord(['c3'], 1, 50).chord(['e3', 'g3'], 2, 44).notes('| g2:3 | c3:3 |', 50);
lh.pedal(0, 9);
s.save(import.meta.url);
