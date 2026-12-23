import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AssetManifest } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { hasProcBody } from './procBodies';
import { standInKind } from './standins';

const manifest = JSON.parse(readFileSync('public/assets/manifest.json', 'utf8')) as AssetManifest;

/** Model keys with a human body: a monster of a beast-like creature type must not wear one (it would read as a person). */
const HUMAN_BODY = /^(hero_|knight_|mage_|rogue_|hooded_|barb_|skeleton)/;
/** Creature types that are people-shaped as a rule; the others need a non-human body or an explicit exception below. */
const PEOPLE_SHAPED = new Set(['humanoid', 'undead', 'fiend', 'fey', 'giant', 'celestial', 'construct']);

/** Non-people-shaped monsters that wear a human-bodied model on purpose, each with the reason. */
const HUMAN_BODY_EXCEPTIONS: Record<string, string> = {
  azer_sentinel: 'a dwarf-shaped elemental',
  half_dragon: 'a dragonborn-like humanoid (the stat block is a half-dragon veteran)',
  weretiger: 'hybrid form: a humanoid tiger-man; no tiger-man model yet',
  werebear: 'hybrid form: a humanoid bear-man; no bear-man model yet',
  wereboar: 'hybrid form: a humanoid boar-man; no boar-man model yet',
  doppelganger: 'a shapechanger caught in the form of a hooded person',
  medusa: 'a humanoid with snakes for hair (the snake_hair accessory)',
  djinni: 'a humanoid genie; no genie model yet',
};

describe('monster models', () => {
  it('every monster model key is an authored model in the manifest, and its file exists', () => {
    for (const m of MONSTERS) {
      if (hasProcBody(m.visual.model)) continue; // built in code, not loaded
      const entry = manifest.models[m.visual.model];
      expect(entry, `${m.id}: model "${m.visual.model}" is not in public/assets/manifest.json (it would fall back to a stand-in)`).toBeDefined();
      expect(existsSync(`public/${entry!.url}`), `${m.id}: ${entry!.url} is missing`).toBe(true);
    }
  });

  it('a model key that does fall back to a stand-in never gives a beast-like creature the humanoid one', () => {
    for (const m of MONSTERS) {
      if (manifest.models[m.visual.model]) continue;
      if (!PEOPLE_SHAPED.has(m.type)) expect(standInKind(m.visual.model), `${m.id} (${m.type}) would be a generic humanoid`).not.toBe('humanoid');
    }
  });

  it('beast-like creature types do not wear a human-bodied model, except the declared ones', () => {
    for (const m of MONSTERS) {
      if (PEOPLE_SHAPED.has(m.type) || !HUMAN_BODY.test(m.visual.model)) continue;
      expect(m.id in HUMAN_BODY_EXCEPTIONS, `${m.id} (${m.type}) uses the human-bodied model ${m.visual.model}`).toBe(true);
    }
    for (const id of Object.keys(HUMAN_BODY_EXCEPTIONS)) {
      const m = MONSTERS.find((x) => x.id === id);
      expect(m, `${id} exists`).toBeDefined();
      expect(HUMAN_BODY.test(m!.visual.model) && !PEOPLE_SHAPED.has(m!.type), `${id} no longer needs its exception`).toBe(true);
    }
  });

  it('kit-bashed and recoloured groups each have their own model: giants, golems, winged devils, wolves, bears, serpents and dragon colours do not share a body', () => {
    const groups: Record<string, string[]> = {
      giants: ['hill_giant', 'stone_giant', 'frost_giant', 'fire_giant', 'cloud_giant', 'storm_giant', 'ettin', 'troll', 'ogre'],
      golems: ['stone_golem', 'clay_golem', 'earth_elemental', 'ogre_zombie'],
      devils: ['pit_fiend', 'glabrezu', 'nalfeshnee', 'efreeti', 'erinyes', 'bone_devil', 'ice_devil', 'chain_devil', 'oni', 'incubus', 'vrock'],
      cats: ['tiger', 'saber_toothed_tiger', 'manticore', 'chimera', 'lamia'],
      hoofed: ['gorgon', 'mammoth', 'giant_boar', 'giant_goat', 'hippogriff'],
      apesAndMen: ['giant_ape', 'assassin', 'stirge', 'salamander'],
      birds: ['harpy', 'giant_vulture'],
      wolves: ['dire_wolf', 'worg', 'winter_wolf', 'hell_hound'],
      boneBodies: ['skeleton', 'minotaur_skeleton', 'bone_devil', 'ice_devil', 'chain_devil'],
      bears: ['brown_bear', 'polar_bear', 'owlbear'],
      nagas: ['spirit_naga', 'guardian_naga', 'behir', 'remorhaz', 'purple_worm'],
      // HOUSE RULE high-tier humanoids and undead (src/data/monsters/elites.ts): twelve kit-bashes, none shares a body with another or with the older skeleton and knight monsters
      eliteTier: ['blackguard', 'grave_champion', 'battle_mage', 'arena_champion', 'dread_captain', 'nightblade', 'wight_lord', 'dragonsworn_knight', 'bone_colossus', 'warlord', 'banshee_queen', 'death_knight'],
      skeletonsAndKnights: ['skeleton', 'wight', 'mummy_lord', 'lich', 'vampire', 'erinyes', 'shield_guardian', 'grave_champion', 'wight_lord', 'dread_captain', 'bone_colossus', 'death_knight', 'blackguard', 'dragonsworn_knight', 'warlord', 'banshee_queen', 'ghost'],
      dragonColours: ['young_red_dragon', 'young_white_dragon', 'young_silver_dragon', 'young_gold_dragon', 'young_brass_dragon', 'young_bronze_dragon', 'young_copper_dragon', 'young_green_dragon', 'young_blue_dragon', 'young_black_dragon'],
    };
    for (const [name, ids] of Object.entries(groups)) {
      const models = new Map<string, string>();
      for (const id of ids) {
        const m = MONSTERS.find((x) => x.id === id);
        expect(m, `${id} exists`).toBeDefined();
        expect(models.get(m!.visual.model), `${name}: ${id} shares model ${m!.visual.model} with ${models.get(m!.visual.model)}`).toBeUndefined();
        models.set(m!.visual.model, id);
      }
    }
  });

  it('morph-target models (bears, crocodiles: no skeleton, one run cycle) animate as walk only', () => {
    for (const k of ['bear_brown', 'bear_polar', 'bear_owl', 'croc_green', 'croc_grey', 'croc_basilisk']) {
      expect(Object.keys(manifest.models[k]!.animations ?? {}), k).toEqual(['walk']);
    }
  });

  it('the Google cats (one run cycle) have an idle clip holding a standing frame, so they do not rest mid-leap', () => {
    for (const k of ['lion_tawny', 'tiger_orange', 'beast_manticore', 'beast_chimera', 'beast_lamia']) {
      expect(manifest.models[k]!.animations?.idle, k).toBe('idle');
      expect(manifest.models[k]!.animations?.walk, k).toBeDefined();
    }
  });

  it('no voxel-style models (Quaternius demonB, giant, the dark ape built on yetiB): they clash with every other body', () => {
    for (const k of ['fiend_glabrezu2', 'fiend_efreeti2', 'ape_dark', 'giant_pp', 'demonB', 'yetiB']) expect(manifest.models[k], k).toBeUndefined();
    for (const m of MONSTERS) expect(/glabrezu2|efreeti2|ape_dark|giant_pp|demonB|yetiB/.test(m.visual.model), `${m.id} uses ${m.visual.model}`).toBe(false);
  });

  it('no two monsters are drawn identically (same model, tint, scale and width)', () => {
    const seen = new Map<string, string>();
    for (const m of MONSTERS) {
      const v = m.visual;
      const key = JSON.stringify([v.model, v.tint ?? null, v.scale ?? 1, v.widthScale ?? 1, v.headTint ?? null]);
      expect(seen.get(key), `${m.id} looks exactly like ${seen.get(key)}`).toBeUndefined();
      seen.set(key, m.id);
    }
  });
});
