import { NASIR } from './nasir';
import { PHILON } from './philon';
import type { CharacterDef } from './types';
import { VAF } from './vaf';

export const CHARACTERS: readonly CharacterDef[] = [PHILON, NASIR, VAF];
export const characterDef = (id: string): CharacterDef | undefined => CHARACTERS.find((c) => c.id === id);
export { NASIR } from './nasir';
export { VAF } from './vaf';
export { PHILON, LANDLORD } from './philon';
export * from './types';
