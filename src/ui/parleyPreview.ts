/**
 * Dev harness for the parley (offer card and knights and knaves puzzle). Open dev/parley-preview.html.
 * URL params: view (offer | puzzle | chess | chessoffer | chesslessons), theme (floor theme for chess sets), difficulty, depth, seed, difficulty (1..10), def (talker's monster id), companion (a companion id: it gives the hints), fresh=1 (forget which lessons were seen, so practice comes first).
 */
import './ui.css';
import './screens.css';
import './hud.css';
import './puzzles/view';
import { hashSeed } from '../core/rng';
import { familyOf, generateName } from '../rules/bossNames';
import { Rng } from '../core/rng';
import { makeKnights, promptFor } from '../puzzles/knights';
import { makeChess, promptFor as chessPrompt } from '../puzzles/chess';
import type { ThemeId } from '../core/types';
import { ParleyOfferCard, createParleyView } from './parley';
import { TalkOfferCard } from './talk';
import { CageCard } from './cage';
import { chessParleyLine, parleyLine, parleyLoseLine, parleyWinLine } from '../rules/parley';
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

const view0 = q.get('view') ?? 'offer';
if (view0 === 'talk') {
  // The disguise talk card (view=talk; fails=1 for the second try).
  const layer = h('div', 'tf-layer tf-layer--bossintro');
  root.append(layer);
  const fails = Number(q.get('fails') ?? 0);
  const odds = [0.55, 0.3, 0.05].map((p) => Math.max(0, p - fails * 0.25));
  void new TalkOfferCard(layer).show({
    defId: q.get('def') ?? 'goblin', key: `pv_${seed}`, depth, name: '3 goblins', typeLabel: 'Goblin', line: 'You look like one of them.', fails, risk: 0.3, mode: 'disguise', bar: 'The goblins have not noticed you.',
    asks: [
      { id: 'ignore', ask: 'ignore', label: 'Pass as one of them', hint: 'They let you pass. They may turn on you later.', chance: odds[0] as number, dc: 15 + fails * 5 },
      { id: 'leave', ask: 'leave', label: 'Order them to leave', hint: 'They leave this floor.', chance: odds[1] as number, dc: 20 + fails * 5 },
      { id: 'attack', ask: 'attack', label: 'Send them against the others', hint: 'They go and fight the other group.', chance: odds[2] as number, dc: 25 + fails * 5 },
    ],
  });
} else if (view0 === 'cage') {
  // The locked cage card (view=cage; prisoner=1 for a prisoner's cage, jammed=1 for a jammed lock, knock=1 for a hero with Knock).
  const layer = h('div', 'tf-layer tf-layer--bossintro');
  root.append(layer);
  const prisoner = q.get('prisoner') === '1';
  const jammed = q.get('jammed') === '1';
  type Opt = Parameters<CageCard['show']>[0]['options'][number];
  const options: Opt[] = [
    { id: 'pick', label: 'Pick the lock', hint: jammed ? 'Jammed. Force it, break it or Knock.' : 'Dexterity. A big miss jams it.', chance: 0.4, enabled: !jammed, ...(jammed ? { why: 'Jammed. Force it, break it or Knock.' } : {}) },
    { id: 'force', label: prisoner ? 'Bend the bars' : 'Force it', hint: 'Strength (Athletics). The beast comes out angry.', chance: 0.15, loud: true, enabled: true },
    ...(prisoner ? [] : [{ id: 'break', label: 'Break it', hint: 'Smash it open. The fight starts, and you go first.', loud: true, enabled: true } as Opt]),
    ...(q.get('knock') === '1' ? [{ id: 'knock', label: 'Cast Knock', hint: 'Opens at once. The beast comes out angry. A slot.', loud: true, enabled: true } as Opt] : []),
    ...(prisoner
      ? []
      : ([
          { id: 'calm', label: 'Calm it', hint: 'Animal Handling. A calm beast leaves when the lock is picked quietly.', chance: 0.55, enabled: true },
          { id: 'befriend', label: 'Befriend it', hint: 'Animal Handling. A friend joins you for this floor.', chance: 0.2, enabled: true },
          { id: 'friendship', label: 'Cast Animal Friendship', hint: 'A beast joins you for this floor. A slot.', chance: 0.6, enabled: true },
          { id: 'speak', label: 'Speak with Animals', hint: 'Advantage on Animal Handling. It tells you something. No slot.', enabled: true },
        ] as Opt[])),
  ];
  void new CageCard(layer).show({
    defId: prisoner ? 'guard' : (q.get('def') ?? 'wolf'), key: `pv_${seed}`, depth, name: 'Locked cage', typeLabel: prisoner ? 'Guard' : 'Wolf x2',
    line: prisoner ? `Someone is locked in.${jammed ? ' The lock is jammed.' : ''}` : `2 wolves growl inside.${jammed ? ' The lock is jammed.' : ''}`, options,
  });
} else if (view0 === 'chess' || view0 === 'chesslessons') {
  const layer = h('div', 'tf-layer tf-layer--puzzle');
  root.append(layer);
  const theme = (q.get('theme') ?? 'crypt') as ThemeId;
  const pv = createParleyView(layer);
  if (view0 === 'chesslessons') void pv.practice(companion, 'chess', theme);
  else {
    const puzzle = makeChess(hashSeed(seed, 'pv:chess'), Number(q.get('difficulty') ?? 2));
    (window as unknown as { __chess: unknown }).__chess = puzzle;
    void pv.play({ game: 'chess', title: `Chess with ${boss}`, foe: boss, prompt: chessPrompt(puzzle), chess: puzzle.data, theme, difficulty: Number(q.get('difficulty') ?? 2), type: puzzle.type, ...(companion ? { companion } : {}) });
  }
} else if (view0 === 'offer' || view0 === 'chessoffer') {
  const layer = h('div', 'tf-layer tf-layer--bossintro');
  const puzzleLayer = h('div', 'tf-layer tf-layer--puzzle');
  root.append(layer, puzzleLayer);
  const view = createParleyView(puzzleLayer);
  const chess = view0 === 'chessoffer';
  void new ParleyOfferCard(layer, (info) => view.practice(info.companion, info.game, info.theme)).show({
    defId, key: `pv_${seed}`, depth, name: boss, epithet: 'the Patient', typeLabel: 'Night Hag', line: chess ? chessParleyLine(seed, family) : parleyLine(seed, family), ...(chess ? { game: 'chess' as const, theme: (q.get('theme') ?? 'crypt') as ThemeId } : {}),
    win: parleyWinLine(seed), lose: parleyLoseLine(seed), ...(companion ? { companion } : {}),
  });
} else {
  const others = [0, 1, 2, 3, 4, 5].map((i) => generateName(family, new Rng(hashSeed(seed, `pv:o${i}`))).split(' ')[0] as string);
  const puzzle = makeKnights(hashSeed(seed, 'pv:puzzle'), Number(q.get('difficulty') ?? 5), boss, others);
  const layer = h('div', 'tf-layer tf-layer--puzzle');
  root.append(layer);
  void createParleyView(layer).play({ title: 'A game', foe: boss, prompt: promptFor(puzzle), data: puzzle.data, bossIndex: puzzle.bossIndex, difficulty: Number(q.get('difficulty') ?? 5), type: puzzle.type, ...(companion ? { companion } : {}) });
}
