import { describePictureHint } from './picturecross';
import { describePotionHint } from './potiondrop';
import { describeStrongboxHint } from './strongbox';
import type { PuzzleMove, PuzzleState } from './types';

/**
 * The words of a hint (the step it just did), for the companion's bubble or the plain hint note. `name` gives the display name of a
 * 0-based symbol (the rune skin's spell, a tumbler's glyph). Pure.
 */
export function describeHint(state: PuzzleState, move: PuzzleMove, name: (symbol: number) => string): string {
  const at = (cell: number, w: number): string => `row ${Math.floor(cell / w) + 1}, column ${(cell % w) + 1}`;
  switch (state.kind) {
    case 'runes': {
      if (move.type !== 'place') return 'Check the clashing runes.';
      return `Row ${Math.floor(move.cell / state.inst.data.n) + 1}, column ${(move.cell % state.inst.data.n) + 1} is the ${name(move.value - 1)}.`;
    }
    case 'tumblers': {
      if (move.type !== 'reveal') return 'Compare your tries.';
      return `Tumbler ${move.index + 1} is the ${name(state.inst.solution[move.index] as number)}.`;
    }
    case 'conduits': {
      if (move.type === 'guess' || move.type === 'mark' || move.type === 'open' || move.type === 'flag' || move.type === 'place' || move.type === 'clear' || move.type === 'reveal' || move.type === 'drop' || move.type === 'undo' || move.type === 'pack' || move.type === 'unpack') return 'Follow the pipe from the source.';
      const cell = move.cell;
      return `Set the tile at ${at(cell, state.inst.data.w)} so it fits.`;
    }
    case 'wards': {
      if (move.type === 'open') return `The tile at ${at(move.cell, state.inst.data.w)} is safe.`;
      if (move.type === 'flag') return `The tile at ${at(move.cell, state.inst.data.w)} is trapped.`;
      return 'Read the numbers again.';
    }
    case 'picturecross': {
      if (move.type !== 'mark') return 'Read the numbers again.';
      return describePictureHint(state, move);
    }
    case 'potiondrop':
      return move.type === 'drop' || move.type === 'undo' ? describePotionHint(state, move) : 'Look at the queue again.';
    case 'strongbox':
      return move.type === 'pack' || move.type === 'unpack' || move.type === 'undo' ? describeStrongboxHint(state, move) : 'Look at the pieces again.';
  }
}
