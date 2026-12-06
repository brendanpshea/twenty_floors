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

const BOAR={at:[0,-0.62,1.0],s:0.34,rot:[0,0,0],...JSON.parse(process.env.BOAR||'{}')};
const MAM={at:[0,-0.55,0.7],s:1.0,rot:[0,0,0],tat:[0,-0.3,0.95],ts:1.4,trot:[-75,0,0],...JSON.parse(process.env.MAM||'{}')};
const GOAT={at:[0,0.32,-0.05],s:0.5,rot:[-35,0,0],...JSON.parse(process.env.GOAT||'{}')};
export function ppVariants({ rules: R, mats, variants }) {
  Object.assign(R, {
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
  V('fiend_vrock', 'demonA', { materials: mats({ Demon_Main: 0x77705f }) });
  // wolves (6 Dec 2026, second pass): the Quaternius Wolf body (shipped `wolf_smooth`) recoloured; the voxel Ultimate Animals wolf was dropped
  V('wolf_dire', 'wolf_smooth', { materials: mats({ Main: 0x2e2a2c, Main_Light: 0x5a524e, Nose: 0x101010 }) });
    V('wolf_worg', 'wolf_smooth', { materials: mats({ Main: 0x4a4a2a, Main_Light: 0x8a8654 }) });
    V('wolf_winter', 'wolf_smooth', { materials: mats({ Main: 0xcfdcea, Main_Light: 0xf8fbff, Nose: 0x303840 }) });
    V('wolf_hell', 'wolf_smooth', { materials: mats({ Main: 0x4a1c14, Main_Light: 0xe0601c, Nose: 0x101010 }) });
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
  // idleFrame: the Google cats have one run cycle, so idle holds keyframe 11 (legs under the body) instead of the mid-leap first pose
  const IDLE_CAT = 11;
  const LIONB = [0.393, 0.243, 0.1], LIONBELLY = [0.656, 0.507, 0.253];
  V('lion_tawny', 'lionB', { idleFrame: IDLE_CAT });
  V('tiger_orange', 'lionB', { idleFrame: IDLE_CAT, vcolor: [[[0.393, 0.243, 0.1], [0.62, 0.22, 0.04]], [[0.656, 0.507, 0.253], [0.9, 0.8, 0.6]]] });
  // beast pass (6 Dec 2026): boar = the bull body with its horns cut and two small tusks (the bull's horns cut by build-parts.mjs, shrunk, ivory) on the muzzle;
  // goat = Quaternius Alpaca in goat colours with swept horns; vulture = the grey bird with a dark body and a bare pink neck colour on the beak/secondary
  const TUSK=(o)=>({src:'bullHorns',part:'Bull_Horns',anchor:'anchor',bone:'Head',name:'B_Tusks',...o});
  V('boar_wild','bull',{dropPrims:['Horns'],materials:mats({Main:0x3a2c26,Main_Light:0x6a5444,Muzzle:0x8a6a58,Hooves:0x1c1814}),
    attach:[TUSK({at:{bone:'Head',offset:BOAR.at},s:BOAR.s,rot:BOAR.rot})],materialsAfter:mats({Horn:0xf2ead2})});
  V('goat_horned','deer',{materials:mats({Main:0xcfc4ae,Main_Light:0xf0e8d6,Main_Dark:0x4a3a2c,Hooves:0x241a14,Eye_Lighter:0xa08a5a}),
    attach:[TUSK({at:{bone:'Head',offset:GOAT.at},s:GOAT.s,rot:GOAT.rot,name:'G_Horns'})],materialsAfter:mats({Horn:0xb8a888})});
  // ape: the ogre body in dark fur (the Monkroose with its cartoon eyes is retired); mammoth: the bull in shaggy brown with big curved tusks and a trunk (the serpent part, brown)
  V('ape_giant','ogre_smooth',{recolor:rc('ogreApe'),textureMax:256});
  V('beast_mammoth','bull',{dropPrims:['Horns'],materials:mats({Main:0x5a3a22,Main_Light:0x7a5230,Muzzle:0x4a3020,Hooves:0x2a1a10}),
    attach:[TUSK({at:{bone:'Head',offset:MAM.at},s:MAM.s,rot:MAM.rot,name:'M_Tusks'}),
            {src:'snakeBody',part:'Snake_Body',anchor:'anchor',bone:'Head',at:{bone:'Head',offset:MAM.tat},s:MAM.ts,rot:MAM.trot,name:'M_Trunk'}],
    materialsAfter:mats({Horn:0xf0e8d0,Snake_Main:0x5a3a22,Snake_Belly:0x4a3020})});
  V('birb_vulture','birb_grey',{materials:mats({Birb_Main:0x3a2c24,Birb_Secondary:0x4e3a30,Birb_Beak:0xd8b8a0})});
  V('hydra_green', 'apatosaurus', { materials: mats({ Material: 0x4fae6a, Brown: 0x2a6a3a }) });
  // gorgon: the Quaternius bull in steel plates (the mammoth keeps the triceratops body)
  V('beast_gorgon', 'bull', { materials: mats({ Main: 0xa8b2c4, Main_Light: 0xd0d8e4, Muzzle: 0x6a7280, Horns: 0xf0f2f6, Hooves: 0x3a3e48 }) });
  // cat family on the Google lion mesh: manticore (rust, bat wings), chimera (gold, red dragon wings + horns), lamia (pale violet cat body)
  const wingsCat = (s, at, name) => ({ src: 'dragonWings', part: 'Dragon_Wings', anchor: 'anchor', bone: 'mountainlionRun_A', at, s, name: 'F_Wings' });
  const hornsCat = (s, at) => ({ src: 'dragonHorns', part: 'Dragon_Horns', anchor: 'anchor', bone: 'mountainlionRun_A', at, s, name: 'F_Horns' });
  V('beast_manticore', 'lionB', { idleFrame: IDLE_CAT, vcolor: [[LIONB, [0.3, 0.075, 0.05]], [LIONBELLY, [0.5, 0.25, 0.12]]], attach: [wingsCat(40, [0, 80, 0])], materialsAfter: mats({ Wing_Membrane: 0x4a1a2a, Wing_Bone: 0x20100c }) });
  V('beast_chimera', 'lionB', { idleFrame: IDLE_CAT, vcolor: [[LIONB, [0.5, 0.33, 0.08]], [LIONBELLY, [0.8, 0.65, 0.3]]], attach: [wingsCat(40, [0, 80, 0]), hornsCat(14, [0, 78, 62])], materialsAfter: mats({ Wing_Membrane: 0x8a1a10, Wing_Bone: 0x2a0808, Horn: 0x1c1410 }) });
  V('beast_lamia', 'lionB', { idleFrame: IDLE_CAT, vcolor: [[LIONB, [0.42, 0.22, 0.38]], [LIONBELLY, [0.8, 0.62, 0.72]]] });
  // Quaternius monkroose as the giant ape, the ninja as the assassin, the wasp as the stirge, the raptor as the salamander
  V('assassin_ninja', 'ninja', {});
  V('wasp_stirge', 'wasp', { materials: mats({ Orange: 0x8a2418, Yellow: 0xd0b070, LightBlue: 0xc8b8c0 }) });
  V('raptor_salamander', 'raptor', { materials: mats({ LightBrown: 0xe86a1c, Brown: 0x8a2a10 }) });
}
