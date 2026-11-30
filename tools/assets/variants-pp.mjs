// Variants of the incoming poly.pizza creatures (bases are built by build-models.mjs into assets-src/base/).
// Palette-atlas models (Quaternius "Atlas" 32px palette) are recoloured by swapping exact palette entries; material-colour models by name;
// the Google morph-target animals (bears, croc, cats, birds) by vertex colour (linear RGB).
// swap(pairs): pairs of [[r,g,b],[r,g,b]] in sRGB 0..255; pixels within 24 (sum of channel differences) of a source colour take the target.
import { hsv2rgb } from './kb.mjs';
const swap = (pairs) => (r, g, b) => {
  for (const [f, t] of pairs) if (Math.abs(f[0] - r) + Math.abs(f[1] - g) + Math.abs(f[2] - b) < 24) return t;
  return null;
};
const hexc = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const P = (...a) => swap(a.map(([f, t]) => [Array.isArray(f) ? f : hexc(f), Array.isArray(t) ? t : hexc(t)]));

export function ppVariants({ rules: R, mats, variants }) {
  // Quaternius Enemy atlas palette: demonB body 126,38,14 / dark 69,67,59 / horn 174,153,101 / yellow 205,165,31
  const DB = [[126, 38, 14], [69, 67, 59], [174, 153, 101], [205, 165, 31]];
  Object.assign(R, {
    demonGlabrezu: P([DB[0], 0x7a2c52], [DB[1], 0x2c2430], [DB[2], 0xd8cdb8]),
    demonEfreeti: P([DB[0], 0xe8641c], [DB[1], 0x7a2a10], [DB[2], 0x6a2c10], [DB[3], 0xfff070]),
    demonOni: P([DB[0], 0x3a62c0], [DB[1], 0x2a2f4a], [DB[2], 0xeee8d0]),
    // yetiB: blue 64,143,174 / grey 168,164,147 / dark 47,46,40
    apeDark: P([[64, 143, 174], 0x7a5434], [[168, 164, 147], 0x4e3c2e]),
    // wolf2: body 123 / light 160 / dark 70,68,60
    wolfDire: P([[123, 123, 123], 0x6e6a70], [[160, 160, 160], 0x948d95], [[70, 68, 60], 0x38343a]),
    wolfWorg: P([[123, 123, 123], 0x6a6a44], [[160, 160, 160], 0x9a9262], [[70, 68, 60], 0x302c20]),
    wolfWinter: P([[123, 123, 123], 0xcfe0f0], [[160, 160, 160], 0xf4f8ff], [[70, 68, 60], 0x7a98b8]),
    wolfHell: P([[123, 123, 123], 0x6a2a20], [[160, 160, 160], 0xf06820], [[70, 68, 60], 0x2a1410]),
    // tentacle: pink 219,113,163 / 232,144,178 / 161,75,124 / orange 255,154,12
    tentStone: (r, g, b) => (r - g > 30 && b - g > 15 ? hsv2rgb(32, 0.28, Math.min(1, Math.max(r, g, b) / 255 * 1.05)) : null),   // pinks -> pale brown-grey, value kept
  });
  const V = (name, base, o) => variants.push({ name, base, ...o });
  const rc = (rule) => [{ nodes: '*', rule }];
  V('fiend_glabrezu2', 'demonB', { recolor: rc('demonGlabrezu') });
  V('fiend_efreeti2', 'demonB', { recolor: rc('demonEfreeti') });
  V('fiend_oni', 'demonB', { recolor: rc('demonOni') });
  V('fiend_vrock', 'demonA', { materials: mats({ Demon_Main: 0x77705f }) });
  V('ape_dark', 'yetiB', { recolor: rc('apeDark') });
  V('wolf_dire', 'wolf2', { recolor: rc('wolfDire') });
  V('wolf_worg', 'wolf2', { recolor: rc('wolfWorg') });
  V('wolf_winter', 'wolf2', { recolor: rc('wolfWinter') });
  V('wolf_hell', 'wolf2', { recolor: rc('wolfHell') });
  V('roper_stone', 'tentacle', { recolor: rc('tentStone') });
  V('squid_dark', 'squidle', { materials: mats({ Squidle_Main: 0x4a3a58, Squidle_Secondary: 0x2a2a3a }) });
  V('squid_aboleth', 'squidle', { materials: mats({ Squidle_Main: 0x2f9a78, Squidle_Secondary: 0x1a4a58 }) });
  V('wyrmling_red', 'dragon_small', { materials: mats({ Main: 0xc02818, Belly: 0xe8b040 }) });
  V('wyrmling_black', 'dragon_small', { materials: mats({ Main: 0x2e2e38, Belly: 0x6a6a78 }) });
  V('wyrmling_white', 'dragon_small', { materials: mats({ Main: 0xe8f2ff, Belly: 0xaad0f0 }) });
  const snk = (n, a, b) => V(n, 'snake', { materials: mats({ DarkGreen: a, LightGreen: b }) });
  snk('snake_violet', 0x5a2a80, 0x9a60c0);
  snk('snake_blue', 0x2a52a0, 0x6aa0e0);
  snk('snake_ice', 0x7aa8c8, 0xdff0ff);
  snk('snake_teal', 0x1f8a78, 0x6fd0b8);
  snk('snake_gold', 0xb89020, 0xf0d870);
  // vertex-colour animals (linear RGB; bear brown body .100/.055/.022, black .017/.013/.015, croc body .051/.051/.027)
  const BB = [0.1, 0.055, 0.022], BK = [0.017, 0.013, 0.015], CB = [0.051, 0.051, 0.027];
  V('bear_brown', 'bearBrownB', { vcolor: [[BB, [0.26, 0.125, 0.05]]] });
  V('bear_polar', 'bearBrownB', { vcolor: [[BB, [0.72, 0.75, 0.8]]] });
  V('bear_owl', 'bearBlackB', { vcolor: [[BK, [0.2, 0.14, 0.09]]] });
  V('croc_green', 'crocB', { vcolor: [[CB, [0.06, 0.17, 0.04]]] });
  V('croc_grey', 'crocB', { vcolor: [[CB, [0.16, 0.17, 0.2]]] });
  V('croc_basilisk', 'crocB', { vcolor: [[CB, [0.07, 0.2, 0.16]]] });
  // second/third batch
  V('eagle_brown', 'eagleB', { vcolor: [[[0.03, 0.012, 0.01], [0.09, 0.045, 0.02]]] });
  V('lion_tawny', 'lionB', {});
  V('tiger_orange', 'lionB', { vcolor: [[[0.393, 0.243, 0.1], [0.62, 0.22, 0.04]], [[0.656, 0.507, 0.253], [0.9, 0.8, 0.6]]] });
  V('hydra_green', 'apatosaurus', { materials: mats({ Material: 0x4fae6a, Brown: 0x2a6a3a }) });
  V('beast_mammoth', 'triceratops', { materials: mats({ LightBrown: 0x5a4228, Brown: 0x3a2a1a, Purple: 0x7a5a3c }) });
  V('beast_gorgon', 'triceratops', { materials: mats({ LightBrown: 0x7a8290, Brown: 0x4a505a, Purple: 0xb0b8c4 }) });
}
