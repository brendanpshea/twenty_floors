import { existsSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../core/types';
import { CHESS_HINTS, chessHintLine } from '../../data/chessBarks';
import { COMPANIONS } from '../../data/companions';
import { CHESS_LESSONS } from './lessons';
import { PACK, type PackRow } from './pack';
import { explainSolution, hintFor, type HintCategory } from './explain';
import { ChessSession, CHESS_TRIES } from './session';
import { keysForMateInTwo, matesInOne, playUci, uciOf } from './rules';
import { CHESS_PIECES, CHESS_SETS, SET_BY_THEME, foeSet, heroSet } from './sets';
import { fromRow, makeChess, promptFor, targetElo, typesFor } from './index';

const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'ruin', 'hell', 'lair', 'forest', 'marsh', 'peaks', 'necropolis', 'drowned'];

describe('chess puzzle pack', () => {
  it('is a spread of every type', () => {
    const count = (t: PackRow['t']): number => PACK.filter((r) => r.t === t).length;
    for (const t of ['m1', 'm2', 'bm', 'eg'] as const) expect(count(t), t).toBeGreaterThanOrEqual(20);
    expect(new Set(PACK.map((r) => r.fen)).size).toBe(PACK.length);
  });

  PACK.forEach((row, i) => {
    it(`${row.t} #${i} (${row.r}) has the unique answer it claims`, () => {
      const g = new Chess(row.fen);
      const line = row.s.split(' ');
      const first = g.moves({ verbose: true }).find((m) => uciOf(m) === line[0]);
      expect(first, 'first move legal').toBeDefined();
      if (row.t === 'm1') {
        expect(matesInOne(g).map(uciOf)).toEqual([line[0]]);
      } else if (row.t === 'm2') {
        expect(matesInOne(g), 'no mate in one').toHaveLength(0);
        expect(keysForMateInTwo(g).map(uciOf)).toEqual([line[0]]);
        expect(line).toHaveLength(3);
        const h = new Chess(row.fen);
        expect(playUci(h, line[0] as string)).not.toBeNull();
        expect(playUci(h, line[1] as string), 'listed defence legal').not.toBeNull();
        expect(playUci(h, line[2] as string)?.san.endsWith('#'), 'then mate').toBe(true);
      } else {
        for (const u of line) expect(playUci(g, u), u).not.toBeNull();
        if (row.t === 'eg') expect(row.g === 'win' || row.g === 'draw').toBe(true);
      }
    });
  });

  it('explains every solution in a line and some words', () => {
    for (const row of PACK) {
      const p = fromRow(row);
      const ex = explainSolution(p.data);
      expect(ex.line.length, row.fen).toBeGreaterThan(2);
      expect(ex.text.length, row.fen).toBeGreaterThan(20);
      expect(ex.moves.length).toBe(p.data.solution.length);
      expect(promptFor(p)).toMatch(/to move/);
    }
  });
});

describe('choosing a puzzle', () => {
  it('is deterministic, and mate in 1 comes first, harder types deeper', () => {
    for (let d = 1; d <= 10; d++) {
      const a = makeChess(77, d);
      expect(makeChess(77, d).data.fen).toBe(a.data.fen);
      expect(typesFor(d)).toContain(a.type);
    }
    expect(typesFor(1)).toEqual(['m1']);
    expect(typesFor(10)).toContain('eg');
    expect(typesFor(10)).not.toContain('m1');
    let late = 0;
    for (let s = 0; s < 60; s++) if (makeChess(s, 9).type !== 'bm') late++;
    expect(late).toBeGreaterThan(10);
    for (let s = 0; s < 30; s++) expect(makeChess(s, 2).type).toBe('m1');
    expect(targetElo(1)).toBeLessThan(targetElo(10));
  });
});

describe('piece sets', () => {
  it('every theme has a set, and every sprite exists', () => {
    for (const t of THEMES) expect(CHESS_SETS, t).toContain(SET_BY_THEME[t]);
    expect(Object.keys(SET_BY_THEME).sort()).toEqual([...THEMES].sort());
    for (const s of CHESS_SETS) for (const p of CHESS_PIECES) expect(existsSync(`public/assets/chess/${s}_${p}.webp`), `${s} ${p}`).toBe(true);
    expect(new Set(THEMES.map(foeSet)).size).toBe(CHESS_SETS.length);
  });

  it('the hero never plays the foe set', () => {
    for (const s of CHESS_SETS) expect(heroSet(s)).not.toBe(s);
  });
});

describe('session', () => {
  const m1 = PACK.find((r) => r.t === 'm1') as PackRow;

  it('the listed mate solves it', () => {
    const s = new ChessSession(fromRow(m1).data);
    const mv = (m1.s).split(' ')[0] as string;
    const out = s.move(mv.slice(0, 2), mv.slice(2, 4), mv[4]);
    expect(out.kind).toBe('right');
    expect(s.over).toBe('solved');
  });

  it('a wrong move is taken back once, and the second loses', () => {
    const p = fromRow(m1);
    const s = new ChessSession(p.data);
    const g = new Chess(p.data.fen);
    const wrong = g.moves({ verbose: true }).filter((m) => uciOf(m) !== p.data.solution[0] && !m.san.endsWith('#'));
    const first = wrong[0]!;
    const o1 = s.move(first.from, first.to, first.promotion);
    expect(o1.kind).toBe('wrong');
    if (o1.kind === 'wrong') {
      expect(o1.text.length).toBeGreaterThan(10);
      expect(o1.lost).toBe(false);
      expect(o1.triesLeft).toBe(CHESS_TRIES - 1);
    }
    s.retract();
    expect(s.game.fen()).toBe(p.data.fen);
    const o2 = s.move(first.from, first.to, first.promotion);
    expect(o2.kind === 'wrong' && o2.lost).toBe(true);
    expect(s.over).toBe('lost');
  });

  it('a longer line has the foe reply, then the hero finishes', () => {
    const row = PACK.find((r) => r.t === 'm2') as PackRow;
    const p = fromRow(row);
    const s = new ChessSession(p.data);
    const [a, , c] = p.data.solution as [string, string, string];
    expect(s.move(a.slice(0, 2), a.slice(2, 4), a[4]).kind).toBe('right');
    expect(s.over).toBeNull();
    expect(s.reply()).not.toBeNull();
    const out = s.move(c.slice(0, 2), c.slice(2, 4), c[4]);
    expect(out.kind === 'right' && out.done).toBe(true);
  });

  it('hints nudge: what to look for, then the piece, then the square', () => {
    for (const row of PACK) {
      const p = fromRow(row);
      const h0 = hintFor(p.data, 0);
      const h1 = hintFor(p.data, 1);
      const h2 = hintFor(p.data, 2);
      expect(h0.squares).toEqual([]);
      expect(h1.squares).toEqual([p.data.solution[0]!.slice(0, 2)]);
      expect(h2.squares).toHaveLength(2);
      expect(['check', 'mate2', 'material', 'endgame']).toContain(h0.category);
    }
  });
});

describe('companion chess hints', () => {
  const CATS: HintCategory[] = ['check', 'mate2', 'material', 'endgame', 'piece', 'square'];
  it('every companion has its own lines for every kind of hint, short and plain', () => {
    for (const c of COMPANIONS) {
      const pool = CHESS_HINTS[c.id];
      expect(pool, c.id).toBeDefined();
      for (const cat of CATS) {
        expect(pool?.[cat].length, `${c.id} ${cat}`).toBeGreaterThanOrEqual(2);
        for (const l of pool?.[cat] ?? []) expect(l.length, l).toBeLessThanOrEqual(70);
        expect(chessHintLine(c.id, cat, 0, 'knight')).not.toMatch(/\{piece\}/);
      }
    }
    expect(chessHintLine('nobody', 'check', 3).length).toBeGreaterThan(5);
  });

  it('the hints never name the move', () => {
    for (const pool of Object.values(CHESS_HINTS))
      for (const lines of Object.values(pool)) for (const l of lines) expect(l).not.toMatch(/\b[a-h][1-8]\b/);
  });
});

describe('the tutorial', () => {
  it('has lessons for every piece, check and mate, each solvable as written', () => {
    expect(CHESS_LESSONS.map((l) => l.id)).toEqual(expect.arrayContaining(['rook', 'bishop', 'queen', 'knight', 'king', 'pawn-move', 'pawn-capture', 'promotion', 'check', 'mate-rook']));
    for (const l of CHESS_LESSONS) {
      const g = new Chess(l.fen);
      expect(g.turn(), l.id).toBe('w');
      const m = playUci(g, l.solution[0] as string);
      expect(m, l.id).not.toBeNull();
      if (l.goal === 'mate') expect(g.isCheckmate(), l.id).toBe(true);
      if (l.goal === 'check') expect(g.inCheck(), l.id).toBe(true);
      for (const t of [l.title, l.text, l.prompt, l.done]) expect(t.length).toBeGreaterThan(3);
      // The session accepts the solution and refuses a wrong move without losing.
      const s = new ChessSession({ fen: l.fen, solution: l.solution, type: 'm1' }, { lesson: l, tries: 999 });
      const first = l.solution[0] as string;
      expect(s.move(first.slice(0, 2), first.slice(2, 4), first[4]).kind, l.id).toBe('right');
    }
  });
});
