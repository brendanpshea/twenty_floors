/** Readable names for every Picture Lock source, shown with the reveal ("A bell."). Pure. */
import { pictureGroup } from './picturePool';
import { abstractPicture } from './abstractGen';
import { pixelIcon } from './pixelIcons';
import { scene } from './scenes';

/** Names that do not read well when made from the file id. */
const OVERRIDES: Record<string, string> = {
  'silhouettes/sil_moon_cloud': 'moon behind a cloud',
  'silhouettes/sil_wolf_howl': 'howling wolf',
  'silhouettes/sil_oak_leaf': 'oak leaf',
  'silhouettes/sil_water_drop': 'drop of water',
  'silhouettes/sil_round_shield': 'round shield',
  'silhouettes/sil_hooded_lantern': 'hooded lantern',
  'silhouettes/sil_castle_gate': 'castle gate',
  'silhouettes/sil_dead_tree': 'dead tree',
  'silhouettes/sil_boar_head': 'boar head',
  'silhouettes/sil_horse_head': 'horse head',
  'silhouettes/sil_dragon_head': 'dragon head',
  'silhouettes/sil_ship': 'sailing ship',
  'silhouettes/sil_crystals': 'cluster of crystals',
};

const words = (id: string): string => id.replace(/_\d+$/, '').replace(/_/g, ' ').trim();

/** The picture's name without an article, lower case: "bell", "potion of healing", "wooden chest". */
export function pictureName(key: string): string {
  const over = OVERRIDES[key];
  if (over) return over;
  const slash = key.indexOf('/');
  const id = key.slice(slash + 1);
  switch (pictureGroup(key)) {
    case 'abstract':
      return abstractPicture(key)?.title.toLowerCase() ?? 'abstract composition';
    case 'pixel':
      return pixelIcon(key)?.name ?? words(id);
    case 'scene':
    case 'object':
      return scene(key)?.name ?? words(id);
    case 'sil':
      return words(id.replace(/^sil_/, ''));
    case 'chest': {
      const kind = words(id.replace(/_(closed|open|empty|forced)$/, ''));
      const adj: Record<string, string> = { wood: 'wooden', iron: 'iron-bound', vault: 'vault', boss: 'grand' };
      return `${adj[kind] ?? kind} chest`;
    }
    case 'hero':
      return `${words(id.replace(/^hero_/, ''))} hero`;
    case 'hanging':
      return id.startsWith('banner_') ? `${words(id.slice(7))} banner` : id.startsWith('cloth_') ? `${words(id.slice(6))} cloth` : words(id);
    case 'rug':
      return `${words(id)} rug`;
    case 'spell':
      return `${words(id)} spell`;
    case 'item':
      return id.startsWith('potion_') ? `potion of ${words(id.slice(7))}` : words(id);
    default:
      return words(id);
  }
}

/** The name with its article: "a bell", "an owl". */
export function pictureNameWithArticle(key: string): string {
  const n = pictureName(key);
  return /^[aeiou]/i.test(n) ? `an ${n}` : `a ${n}`;
}

/** The reveal's caption: "A bell." */
export function pictureCaption(key: string): string {
  // an abstract composition is a titled work, not a thing: "Composition in black, no. 7."
  if (pictureGroup(key) === 'abstract') return `${abstractPicture(key)?.title ?? 'Composition'}.`;
  const t = pictureNameWithArticle(key);
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
}
