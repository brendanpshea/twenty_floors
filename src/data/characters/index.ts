import { PHILON } from './philon';
import type { CharacterDef } from './types';

export const CHARACTERS: readonly CharacterDef[] = [PHILON];
export const characterDef = (id: string): CharacterDef | undefined => CHARACTERS.find((c) => c.id === id);
export { PHILON, LANDLORD } from './philon';
export * from './types';
