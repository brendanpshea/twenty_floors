import type { ThemeLook } from '../themeLooks';
import type { PG } from '../procgeoTheme';
import { buildBrazier } from './brazier';
import { buildDesk } from './desk';
import { buildDragonBones } from './dragon_bones';
import { buildDummy } from './dummy';
import { buildFallenColumn } from './fallen_column';
import { buildForge } from './forge';
import { buildGiantMushroom } from './giant_mushroom';
import { buildGrate } from './grate';
import { buildIceSpike } from './ice_spike';
import { buildIronBars } from './iron_bars';
import { buildLectern } from './lectern';
import { buildIceSpire } from './lm_ice_spire';
import { buildMushroomTree } from './lm_mushroom_tree';
import { buildLog } from './log';
import { buildMushrooms } from './mushrooms';
import { buildPalisade } from './palisade';
import { buildPipe } from './pipe';
import { buildReeds } from './reeds';
import { buildSarcophagus } from './sarcophagus';
import { buildSigil } from './sigil';
import { buildSnowDrift } from './snow_drift';
import { buildStatue } from './statue';
import { buildVines } from './vines';

/** Theme-specific, code-built props (see the files beside this one); merged over the basic builders in props.ts. */
export const THEME_BUILDERS: Record<string, (look: ThemeLook) => PG> = {
  sarcophagus: buildSarcophagus,
  statue: buildStatue,
  brazier: buildBrazier,
  grate: buildGrate,
  pipe: buildPipe,
  palisade: buildPalisade,
  dummy: buildDummy,
  desk: buildDesk,
  lectern: buildLectern,
  forge: buildForge,
  log: buildLog,
  reeds: buildReeds,
  vines: buildVines,
  fallen_column: buildFallenColumn,
  iron_bars: buildIronBars,
  sigil: buildSigil,
  dragon_bones: buildDragonBones,
  mushrooms: buildMushrooms,
  giant_mushroom: buildGiantMushroom,
  lm_mushroom_tree: buildMushroomTree,
  ice_spike: buildIceSpike,
  snow_drift: buildSnowDrift,
  lm_ice_spire: buildIceSpire,
};
