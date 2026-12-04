import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { CHESS_TALKERS, PARLEY_TALKERS, chessParleyLine, parleyGame } from './parley';
import type { BossFamily } from './bossNames';

describe('parley game choice', () => {
  it('chess talkers are real talkers, and exist as monsters', () => {
    for (const id of CHESS_TALKERS) {
      expect(PARLEY_TALKERS, id).toContain(id);
      expect(MONSTERS.some((m) => m.id === id), id).toBe(true);
    }
  });

  it('only chess-minded talkers offer chess, and both games turn up across floors', () => {
    for (let seed = 1; seed <= 40; seed++) expect(parleyGame(seed, 'bandit_captain')).toBe('knights');
    const games = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) games.add(parleyGame(seed, 'lich'));
    expect(games).toEqual(new Set(['chess', 'knights']));
    expect(parleyGame(5, 'lich')).toBe(parleyGame(5, 'lich'));
  });

  it('has a spoken chess offer for every family', () => {
    const fams: BossFamily[] = ['humanoid', 'fiend', 'hag', 'undead', 'goblinoid', 'giant', 'beast', 'dragon'];
    for (const f of fams) expect(chessParleyLine(3, f).length).toBeGreaterThan(8);
  });
});
