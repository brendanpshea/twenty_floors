import { Rng, floorSeed } from '../core/rng';
import { THEMES } from '../core/themes';
import type { StairsOption, ThemeId } from '../core/types';
import { CellKind } from '../core/types';
import { generateFloor } from '../gen';
import { MONSTERS } from '../data/monsters';
import { buildEncounters } from '../rules';
import { monsterDef } from './floorState';

/** Creature types as the stairs name them. */
const FOES: Record<string, string> = {
  aberration: 'aberrations', beast: 'beasts', celestial: 'celestials', construct: 'constructs', dragon: 'dragons', elemental: 'elementals', fey: 'fey',
  fiend: 'fiends', giant: 'giants', humanoid: 'humanoids', monstrosity: 'monstrosities', ooze: 'oozes', plant: 'plants', undead: 'undead',
};

/**
 * What the hero can tell of a floor from the top of its stairs (HOUSE RULE: a choice of floor). Everything named here is really there: the
 * floor is generated exactly as it will be when the hero walks in (same seed, same dice).
 */
export function stairsOption(id: StairsOption['id'], runSeed: number, depth: number, theme: ThemeId): StairsOption {
  const seed = floorSeed(runSeed, depth);
  const plan = generateFloor({ seed, depth, theme });
  const count = new Map<string, number>();
  for (const p of buildEncounters(plan, MONSTERS, new Rng(seed).fork('encounters'))) {
    const type = monsterDef(p.creature.defId)?.type;
    if (type) count.set(type, (count.get(type) ?? 0) + 1);
  }
  const foes = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => FOES[t] ?? t);
  const cells = (k: CellKind): number => plan.kinds.reduce((n, x) => n + (x === k ? 1 : 0), 0);
  const features: string[] = [];
  if (plan.lock) features.push(plan.lock.kind === 'vault' ? 'Vault' : 'Locked boss door');
  const chests = plan.spawns.filter((s) => s.role === 'chest').length;
  if (chests > 0) features.push(chests === 1 ? '1 chest' : `${chests} chests`);
  if (cells(CellKind.Chasm) >= 12) features.push(plan.chasmHazard === 'lava' ? 'Lava' : 'Long drops');
  if (cells(CellKind.Water) >= 12) features.push(plan.waterHazard === 'ice' ? 'Ice' : 'Water');
  if (plan.hazards?.length) features.push('Unsafe ground');
  return { id, themeName: THEMES[theme].name, tagline: THEMES[theme].tagline, foes: foes.join(', '), features };
}
