import type { BufferGeometry } from 'three';
import type { ThemeLook } from '../themeLooks';
import { liftHex, mixHex } from '../procgeo';

/** What a code-built prop returns (same shape as props.ts's PropGeo). */
export interface CommonGeo {
  lit: BufferGeometry | null;
  glow: BufferGeometry | null;
  glowKind?: 'flame' | 'steady';
}

/** A prop builder that is a pure function of the theme look and a variant index (0..variants-1). */
export interface CommonProp {
  variants: number;
  build: (look: ThemeLook, variant: number) => CommonGeo;
}

/** Theme palette with the dark entries lifted so props stay readable in dim light. */
export function palette(look: ThemeLook): {
  stone: number; stoneDark: number; wood: number; woodDark: number; iron: number; bone: number; clay: number;
} {
  const p = look.prop;
  return {
    stone: liftHex(p.stone, 0.34),
    stoneDark: liftHex(p.stoneDark, 0.24),
    wood: liftHex(p.wood, 0.28),
    woodDark: liftHex(p.woodDark, 0.2),
    iron: liftHex(p.iron, 0.3),
    bone: p.bone,
    clay: liftHex(p.clay, 0.34),
  };
}

export { mixHex, liftHex };
