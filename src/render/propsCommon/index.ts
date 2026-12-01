import { brokenPillar, pillar } from './pillars';
import { cobweb } from './cobweb';
import { rubble } from './rubble';
import { stalagmite } from './stalagmite';
import { torch } from './torch';
import { ashes, candles, husk, pot, sack } from './small';
import type { CommonProp } from './shared';

/**
 * Reworked common props (all themes): each is a pure function of the theme look and a variant index. props.ts builds one
 * geometry per variant and assigns each placement a variant by a hash of its cell.
 */
export const COMMON_PROPS: Record<string, CommonProp> = {
  pillar: { variants: 3, build: pillar },
  broken_pillar: { variants: 3, build: brokenPillar },
  torch: { variants: 3, build: torch },
  stalagmite: { variants: 4, build: stalagmite },
  cobweb: { variants: 4, build: cobweb },
  candles: { variants: 3, build: candles },
  sack: { variants: 3, build: sack },
  pot: { variants: 3, build: pot },
  ashes: { variants: 2, build: ashes },
  husk: { variants: 2, build: husk },
  rubble: { variants: 4, build: rubble },
};
