import { describe, expect, it } from 'vitest';
import { heroRigOf } from './heroSkin';
import { quickBuild } from '../game/quickBuild';

describe('hero skin rigs', () => {
  it('finds the rig in a model url, the bow rig before the plain rogue', () => {
    expect(heroRigOf('assets/models/hero_knight.glb')).toBe('hero_knight');
    expect(heroRigOf('assets/models/hero_rogue_bow.glb')).toBe('hero_rogue_bow');
    expect(heroRigOf('assets/models/hero_rogue.glb')).toBe('hero_rogue');
    expect(heroRigOf('assets/models/hero_mage.glb')).toBe('hero_mage');
    expect(heroRigOf('assets/models/skeleton_warrior.glb')).toBeUndefined();
  });
});

describe('quick build skin', () => {
  it('takes the tone of the face unless one is asked for; ignores a tone of another species', () => {
    expect(quickBuild('Aldric', { species: 'human', face: 'hero_human_2' }).choices['skin']).toBe('pale');
    expect(quickBuild('Aldric', { species: 'human', face: 'hero_human_2', skin: 'deep' }).choices['skin']).toBe('deep');
    expect(quickBuild('Aldric', { species: 'human', face: 'hero_human_2', skin: 'moss' }).choices['skin']).toBe('pale');
    expect(quickBuild('Aldric', { species: 'whiskerfolk', face: 'hero_whiskerfolk_1' }).choices['skin']).toBeUndefined();
  });
});
