/**
 * Dev harness for the parley (offer card and knights and knaves puzzle). Open dev/parley-preview.html.
 * URL params: view (offer | puzzle), depth, seed, difficulty (1..10), def (talker's monster id), companion (a companion id: it gives the hints), fresh=1 (forget which lessons were seen, so practice comes first).
 */
import './ui.css';
import './screens.css';
import './hud.css';
import './puzzles/view';
import { hashSeed } from '../core/rng';
import { familyOf, generateName } from '../rules/bossNames';
import { Rng } from '../core/rng';
import { makeKnights, promptFor } from '../puzzles/knights';
import { ParleyOfferCard, createParleyView } from './parley';
import { parleyLine, parleyLoseLine, parleyWinLine } from '../rules/parley';
import { h } from './dom';

const q = new URLSearchParams(location.search);
if (q.get('fresh') === '1') localStorage.removeItem('tf-pk-seen');
const companion = q.get('companion') ? { id: q.get('companion') as string, name: 'Ember' } : undefined;
const root = document.getElementById('ui-root') as HTMLElement;
const depth = Number(q.get('depth') ?? 6);
const seed = Number(q.get('seed') ?? 7);
const defId = q.get('def') ?? 'hag_night';
const family = familyOf(defId, 'fey');
const boss = generateName(family, new Rng(hashSeed(seed, 'pv:boss'))).split(' ')[0] as string;

if ((q.get('view') ?? 'offer') === 'offer') {
  const layer = h('div', 'tf-layer tf-layer--bossintro');
  const puzzleLayer = h('div', 'tf-layer tf-layer--puzzle');
  root.append(layer, puzzleLayer);
  const view = createParleyView(puzzleLayer);
  void new ParleyOfferCard(layer, (info) => view.practice(info.companion)).show({
    defId, key: `pv_${seed}`, depth, name: boss, epithet: 'the Patient', typeLabel: 'Night Hag', line: parleyLine(seed, family),
    win: parleyWinLine(seed), lose: parleyLoseLine(seed), ...(companion ? { companion } : {}),
  });
} else {
  const others = [0, 1, 2, 3, 4, 5].map((i) => generateName(family, new Rng(hashSeed(seed, `pv:o${i}`))).split(' ')[0] as string);
  const puzzle = makeKnights(hashSeed(seed, 'pv:puzzle'), Number(q.get('difficulty') ?? 5), boss, others);
  const layer = h('div', 'tf-layer tf-layer--puzzle');
  root.append(layer);
  void createParleyView(layer).play({ title: 'A game', foe: boss, prompt: promptFor(puzzle), data: puzzle.data, bossIndex: puzzle.bossIndex, difficulty: Number(q.get('difficulty') ?? 5), type: puzzle.type, ...(companion ? { companion } : {}) });
}
