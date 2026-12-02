import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { THEMES, THEME_RANGE, planRunThemes } from '../core/themes';
import { MONSTERS } from '../data/monsters';
import { trapVariant } from '../data/traps';
import { ENCOUNTER_TUNING } from '../rules/encounters';
import { generateFloorReport } from './generate';
import { gamePlan } from './auditSweep';
import { placeTraps } from './traps';
import { propAllowed } from './validate';

const NECRO_PROPS = ['canopic_jar', 'sand_drift', 'bundle_pillar', 'burial_case', 'stele', 'burial_goods', 'scarab_cluster', 'bier', 'lm_tomb_gate'];

describe('the Sunken Necropolis', () => {
  it('is a theme with a range inside the late floors', () => {
    expect(THEMES.necropolis.name).toBe('The Sunken Necropolis');
    const [lo, hi] = THEME_RANGE.necropolis;
    expect(lo).toBeGreaterThanOrEqual(13);
    expect(hi).toBeLessThanOrEqual(19);
    let seen = 0;
    for (let s = 1; s <= 200; s++) seen += planRunThemes(s).includes('necropolis') ? 1 : 0;
    expect(seen, 'randomized runs reach it').toBeGreaterThan(20);
  });

  it('generates real floors (no fallback), with its own props and none of the crypt furniture it renames', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const r = generateFloorReport({ seed, depth: 14 + (seed % 6), theme: 'necropolis' });
      expect(r.fallback, `seed ${seed}`).toBe(false);
      for (const p of r.plan.props) {
        expect(propAllowed('necropolis', p.type), `${p.type} allowed`).toBe(true);
        expect(p.type, 'renamed in the necropolis').not.toBe('pillar');
        expect(p.type).not.toBe('urn');
        seen.add(p.type);
      }
    }
    for (const t of ['canopic_jar', 'sand_drift', 'bundle_pillar', 'stele', 'scarab_cluster', 'sarcophagus', 'brazier']) expect(seen.has(t), t).toBe(true);
  });

  it('places the landmark gate often and no unknown prop type', () => {
    let gates = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const plan = gamePlan('necropolis', seed, 17);
      if (plan.props.some((p) => p.type === 'lm_tomb_gate')) gates++;
      for (const p of plan.props) if (p.type.startsWith('lm_')) expect(NECRO_PROPS).toContain(p.type);
    }
    expect(gates).toBeGreaterThanOrEqual(8);
  });

  it('is the trapped floor: one more trap than the depth gives, nearly all in corridors', () => {
    let inRooms = 0;
    let total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const plan = generateFloorReport({ seed, depth: 17, theme: 'necropolis' }).plan;
      const spots = placeTraps(plan, new Rng(seed).fork('traps'));
      expect(spots.length).toBeGreaterThanOrEqual(3);
      total += spots.length;
      inRooms += spots.filter((s) => (plan.roomIds[s.pos.y * plan.width + s.pos.x] as number) >= 0).length;
    }
    expect(inRooms / total).toBeLessThan(0.3);
    expect(trapVariant('hiddenPit', 'necropolis').name).toBe('Sand Pit');
    expect(trapVariant('fireStatue', 'necropolis').damageType).toBe('necrotic');
  });

  it('has the mummy lord and the lich as its bosses, with a tuned budget on every floor of its range', () => {
    const [lo, hi] = THEME_RANGE.necropolis;
    for (let d = lo; d <= hi; d++) {
      const e = ENCOUNTER_TUNING.themeTuning.necropolis?.[d];
      expect(e, `floor ${d}`).toBeDefined();
      expect(['mummy_lord', 'lich']).toContain(e?.boss);
      const boss = MONSTERS.find((m) => m.id === e?.boss);
      expect(boss?.themes).toContain('necropolis');
      expect(boss?.lair, 'lair actions').toBeDefined();
    }
    // The ruin gave them up but keeps the vampire.
    expect(MONSTERS.find((m) => m.id === 'vampire')?.themes).toContain('ruin');
    expect(MONSTERS.find((m) => m.id === 'lich')?.themes).not.toContain('ruin');
    expect(MONSTERS.find((m) => m.id === 'mummy_lord')?.themes).not.toContain('ruin');
  });

  it('fields mummies, wights and swarms from its cast', () => {
    const cast = MONSTERS.filter((m) => m.themes.includes('necropolis') && m.role !== 'boss').map((m) => m.id);
    for (const id of ['mummy', 'wight', 'wraith', 'swarm_of_crawling_claws', 'skeleton', 'specter', 'flesh_golem', 'mirescale_bloodcaller']) expect(cast, id).toContain(id);
  });
});
