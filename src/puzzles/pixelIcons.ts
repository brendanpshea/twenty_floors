/**
 * Hand-drawn pixel icons for the smallest Picture Lock boards (5 x 5 and 6 x 6), where a downsampled painting is only a blob.
 * Each is drawn directly as a text grid ('#' filled, '.' empty) and is uniquely solvable as drawn (the tests check every one).
 * No crosses, stars, letters or real-world symbols. Keys are "px/<id>_<size>"; the display name reads "A bell." on the reveal.
 *
 * Line format: id | noun | theme tags | rows separated by "/".
 */
import type { ThemeId } from '../core/types';

export interface PixelIcon {
  /** Pool key: "px/<id>_<side>". */
  key: string;
  side: number;
  /** The thing drawn, lower case ("bell"); the reveal says "A bell.". */
  name: string;
  themes: readonly ThemeId[];
  /** Row-major filled tiles. */
  mask: readonly boolean[];
  /** The drawing, one string per row. */
  rows: readonly string[];
}

const ICONS_5 = `
skull|skull|crypt hell ruin|.###./#.#.#/#####/.###./.#.#.
key|key|hold library ruin|.###./.#.#./.###./..#../..##.
bell|bell|library crypt hold|.###./.###./.###./#####/..#..
drop|drop of water|sewers marsh depths ice drowned|..#../.###./#####/#####/.###.
mushroom|mushroom|fungal forest marsh|.###./##.##/#####/..#../.###.
bat|bat|depths crypt warrens fungal|#.#.#/##.##/#####/.#.#./..#..
moon|moon|peaks forest ice|.###./##.../##.../##.../.###.
crown|crown|hold lair ruin|#.#.#/#####/#####/#####/.....
candle|candle|crypt library hell|..#../..#../.###./.###./.###.
shield|shield|hold|#####/#...#/#...#/.#.#./..#..
heart|heart|hold forest|.#.#./#####/#####/.###./..#..
gem|gem|depths ice lair hold|.###./#.#.#/#####/.###./..#..
goblet|goblet|hold library lair|#####/#...#/.###./..#../.###.
potion|potion bottle|library hold crypt|.###./..#../.###./#####/.###.
axe|axe|hold foundry|###../####./#.#../..#../..#..
bow|bow|forest hold|##.../#.#../#..#./#.#../##...
arrow|arrow|forest hold|.####/..###/.##.#/##.../#....
tree|tree|forest marsh|.##../#####/#####/.###./..#..
pine|pine tree|forest peaks ice|..#../.###./.###./#####/..#..
leaf|leaf|forest marsh|..###/.####/####./##.#./#....
flame|flame|foundry hell lair|..#../.##../###.#/#####/.###.
sun|sun|ruin peaks|..#../#.#.#/.###./#.#.#/..#..
cloud|rain cloud|peaks ice marsh forest|.##../#####/#####/...../.#.#.
house|house|hold forest|..#../.###./#####/##.##/##.##
tower|tower|hold library ruin|#.#.#/#####/.###./.#.#./.###.
door|door|hold ruin crypt|.###./#...#/#...#/#..##/#####
gate|gate|hold ruin|.###./#.#.#/#.#.#/#.#.#/#.#.#
ladder|ladder|hold sewers depths|#...#/#####/#...#/#####/#...#
stairs|staircase|hold ruin depths|....#/...##/..###/.####/#####
chest|treasure chest|hold lair ruin|.###./#...#/#####/#.#.#/#####
coins|stack of coins|hold lair ruin|.###./#...#/.###./#...#/.###.
ring|ring|hold lair library|..#../.###./#...#/#.#.#/.###.
eye|eye|library crypt hell|...../.###./#.#.#/.###./.....
fish|fish|marsh sewers depths drowned|...../.##.#/#.###/.##.#/.....
frog|frog|marsh forest sewers|.#.#./#####/#.#.#/#####/#...#
spider|spider|crypt depths forest warrens|#.#.#/.###./#####/.###./#.#.#
tooth|tooth|crypt warrens lair|.###./#####/#####/.#.#./.#.#.
rat|rat|warrens sewers hold|##.##/#####/#.#.#/.###./..#..
cat|cat|library hold sewers|#...#/##.##/#####/#.#.#/.###.
owl|owl|forest library ruin|.#.#./#####/#.#.#/#####/.#.#.
ghost|ghost|crypt ruin hell|.###./#.#.#/#####/##.##/#.#.#
slime|slime|sewers fungal depths|...../..#../.###./#.#.#/#####
bone|bone|crypt lair depths ruin|...../##.##/#####/##.##/.....
anchor|anchor|sewers marsh drowned|..#../.###./..#../#.#.#/.###.
boot|boot|hold forest warrens|.##../.##../.##../.####/#####
hat|wizard hat|library hold|..#../.###./.###./.###./#####
lantern|lantern|sewers hold warrens foundry|..#../.###./#.#.#/#.#.#/.###.
hourglass|hourglass|library crypt|#####/.###./..#../.###./#####
scroll|scroll|library|.###./#.#.#/#...#/#.#.#/####.
book|book|library|##.##/#.#.#/#.#.#/#####/.....
`;

const ICONS_6 = `
sword|sword|hold lair|.....#/....##/...##./#.##../.##.../##.#..
cauldron|cauldron|hell foundry library crypt|.#.#../######/#.##.#/.####./..##../.#..#.
footprint|chalice|hold library lair|##.#.#/.#####/.####./.####./..###./..##..
mug|mug|hold warrens|#####./#...##/#...#./#...#./#...##/#####.
spiral|spiral|library ruin|######/#....#/#.##.#/#.#..#/#.####/#.....
sack|sack|hold warrens lair|..##../.#..#./.####./######/######/.####.
bomb|bomb|foundry warrens|....#./...#.#/.####./######/######/.####.
apple|apple|forest hold|...#../.#####/######/######/.####./..##..
acorn|acorn|forest|.####./######/.####./.####./..##../..#...
feather|feather|forest peaks library|..##../.###../.####./#####./..##../..#...
boat|sailing boat|marsh sewers drowned|..#.../.###../#####./..#.../######/.####.
pickaxe|pickaxe|depths hold foundry|.####./##..##/#.##.#/..##../..##../..##..
anvil|anvil|foundry hold|######/######/.####./..##../..##../.####.
mountain|mountain|peaks ice|...#../..##../..###./.#####/######/#.####
umbrella|umbrella|library marsh|..##../.####./######/..#.../..#.../..##..
tulip|tulip|forest marsh|#.##.#/######/.####./..##../..#.../..#...
snake|snake|marsh sewers depths ruin|#####./#...../#####./....#./....#./#####.
crab|crab|sewers marsh depths drowned|#....#/##..##/######/.####./#.##.#/.#..#.
turtle|turtle|marsh sewers forest drowned|....../..##../.####./#.##.#/######/.#..#.
axe6|axe|hold foundry|..###./.####./.##.#./...#../...#../...#..
skull6|skull|crypt hell ruin|.####./######/#.##.#/#.##.#/.####./.#.#.#
key6|key|hold library ruin|.###../#.#.#./#...#./.###../..#.../..###.
bell6|bell|library crypt hold|..##../.####./.####./.####./######/..##..
mushroom6|mushroom|fungal forest marsh|.####./##.###/######/..##../..##../..##..
bat6|bat|depths crypt warrens fungal|#....#/######/######/.####./.#..#./..##..
crown6|crown|hold lair ruin|#.##.#/######/#.##.#/######/....../......
candle6|candle|crypt library hell|..#.../.###../..#.../.####./.####./.####.
shield6|shield|hold|######/#....#/#....#/#....#/.#..#./..##..
heart6|heart|hold forest|.##.##/######/######/.####./..##../...#..
gem6|gem|depths ice lair hold|.####./#.##.#/######/.####./..##../...#..
goblet6|goblet|hold library lair|######/#....#/.####./..##../..##../.####.
potion6|potion bottle|library hold crypt|..##../..##../.####./######/##..##/.####.
tree6|tree|forest marsh|.####./######/######/.####./..##../..##..
house6|house|hold forest|..##../.####./######/##..##/##..##/##..##
tower6|tower|hold library ruin|#.##.#/######/.####./.#..#./.####./.####.
chest6|treasure chest|hold lair ruin|.####./#....#/######/#.##.#/#....#/######
owl6|owl|forest library ruin|#....#/######/#.##.#/######/.####./..##..
cat6|cat|library hold sewers|#....#/######/#.##.#/######/..##../.####.
hat6|wizard hat|library hold|..#.../..##../.####./.####./.####./######
anchor6|anchor|sewers marsh drowned|..##../..##../.####./..##../#.##.#/.####.
`;

const T = (s: string): ThemeId[] => s.split(' ') as ThemeId[];

function parse(text: string, side: number): PixelIcon[] {
  return text
    .trim()
    .split('\n')
    .map((line) => {
      const [id, name, tags, grid] = line.split('|') as [string, string, string, string];
      const rows = grid.split('/');
      const mask = rows.flatMap((r) => r.split('').map((c) => c === '#'));
      return { key: `px/${id}_${side}`, side, name, themes: T(tags), mask, rows };
    });
}

/** Every hand-drawn icon, 5 x 5 first. */
export const PIXEL_ICONS: readonly PixelIcon[] = [...parse(ICONS_5, 5), ...parse(ICONS_6, 6)];

/** Sides that have hand-drawn icons: boards of these sides use only them. */
export const PIXEL_SIDES: readonly number[] = [5, 6];

const BY_KEY = new Map<string, PixelIcon>(PIXEL_ICONS.map((i) => [i.key, i]));

export const isPixelKey = (key: string): boolean => key.startsWith('px/');
export const pixelIcon = (key: string): PixelIcon | undefined => BY_KEY.get(key);
export const pixelIconsOfSide = (side: number): readonly PixelIcon[] => PIXEL_ICONS.filter((i) => i.side === side);

/** The icon as an SVG data URL, one square per filled tile (crisp at any size). Used as the reveal's gilded mask. */
export function pixelIconUrl(key: string): string {
  const icon = BY_KEY.get(key);
  if (!icon) return '';
  const rects = icon.mask.map((on, i) => (on ? `<rect x='${i % icon.side}' y='${Math.floor(i / icon.side)}' width='1.02' height='1.02'/>` : '')).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${icon.side} ${icon.side}' shape-rendering='crispEdges'>${rects}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
