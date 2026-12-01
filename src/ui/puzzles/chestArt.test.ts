import { describe, expect, it } from 'vitest';
import { chestCellStyle, chestStateFor, chestTypeFor } from './chestArt';

describe('chestTypeFor', () => {
  it('maps ordinary, boss and vault chests', () => {
    expect(chestTypeFor({ title: 'Ironbound Chest' })).toBe('iron');
    expect(chestTypeFor({ title: 'Rusted Strongbox' })).toBe('iron');
    expect(chestTypeFor({ title: 'Locked Book Chest' })).toBe('wood');
    expect(chestTypeFor({ title: 'Bandit Lockbox' })).toBe('wood');
    expect(chestTypeFor({ title: "The Warden's Hoard", boss: true })).toBe('boss');
    expect(chestTypeFor({ title: 'Ironbound Chest', vault: true })).toBe('vault');
    expect(chestTypeFor({})).toBe('iron');
  });
});

describe('chestStateFor', () => {
  it('switches by outcome', () => {
    expect(chestStateFor({})).toBe('closed');
    expect(chestStateFor({ outcome: 'solved' })).toBe('open');
    expect(chestStateFor({ outcome: 'open' })).toBe('open');
    expect(chestStateFor({ outcome: 'skipped' })).toBe('forced');
    expect(chestStateFor({ outcome: 'solved', emptied: true })).toBe('empty');
  });
  it('addresses cells in the 4x4 atlas', () => {
    expect(chestCellStyle('wood', 'closed').backgroundPosition).toBe('0% 0%');
    expect(chestCellStyle('vault', 'empty').backgroundPosition).toBe('100% 100%');
  });
});
