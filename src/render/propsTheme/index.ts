import type { ThemeLook } from '../themeLooks';
import type { PG } from '../procgeoTheme';
import type { CommonProp } from '../propsCommon/shared';
import { buildBier } from './bier';
import { buildBrazier } from './brazier';
import { buildBundlePillar } from './bundle_pillar';
import { buildBurialCase } from './burial_case';
import { buildBurialGoods } from './burial_goods';
import { buildCanopicJar } from './canopic_jar';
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
import { buildSandDrift } from './sand_drift';
import { buildSarcophagus } from './sarcophagus';
import { buildScarabCluster } from './scarab_cluster';
import { buildSigil } from './sigil';
import { buildSnowDrift } from './snow_drift';
import { buildStele } from './stele';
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
  // The necropolis (floors 14-19)
  canopic_jar: buildCanopicJar,
  sand_drift: buildSandDrift,
  bundle_pillar: buildBundlePillar,
  burial_case: buildBurialCase,
  stele: buildStele,
  burial_goods: buildBurialGoods,
  scarab_cluster: buildScarabCluster,
  bier: buildBier,
};

const seeded = (fn: (look: ThemeLook, seed: number) => PG, seeds: number[]): CommonProp => ({ variants: seeds.length, build: (look, vi) => fn(look, seeds[vi % seeds.length]!) });

/**
 * Theme props with several shape variants, same contract as COMMON_PROPS: props.ts builds one geometry per variant and
 * assigns each placement a variant by a hash of its cell (the low tier builds only the first two). Variant 0 is the
 * default build of the type's THEME_BUILDERS entry.
 */
export const THEME_VARIANTS: Record<string, CommonProp> = {
  sarcophagus: { variants: 4, build: buildSarcophagus },
  desk: { variants: 4, build: buildDesk },
  brazier: { variants: 4, build: buildBrazier },
  iron_bars: { variants: 4, build: buildIronBars },
  palisade: { variants: 4, build: buildPalisade },
  dummy: { variants: 4, build: buildDummy },
  fallen_column: { variants: 4, build: buildFallenColumn },
  mushrooms: seeded(buildMushrooms, [5, 6, 11, 17]),
  giant_mushroom: seeded(buildGiantMushroom, [3, 4, 9, 14]),
  log: seeded(buildLog, [8, 9, 21, 33]),
  reeds: seeded(buildReeds, [12, 13, 25, 41]),
  vines: seeded(buildVines, [17, 18, 29, 42]),
  ice_spike: seeded(buildIceSpike, [4, 5, 12, 19]),
  snow_drift: seeded(buildSnowDrift, [2, 3, 7, 10]),
  canopic_jar: { variants: 4, build: buildCanopicJar },
  sand_drift: seeded(buildSandDrift, [2, 3, 7, 10]),
  bundle_pillar: { variants: 4, build: buildBundlePillar },
  burial_case: { variants: 4, build: buildBurialCase },
  stele: { variants: 3, build: buildStele },
  burial_goods: { variants: 3, build: buildBurialGoods },
  scarab_cluster: seeded(buildScarabCluster, [4, 5, 9, 14]),
  bier: { variants: 3, build: buildBier },
};
