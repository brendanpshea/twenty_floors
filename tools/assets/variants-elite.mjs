// Variants for the high-tier humanoids and undead (src/data/monsters/elites.ts): twelve kit-bashed figures, all built from models we already
// ship (KayKit Adventurers / Skeletons as built by build-models.mjs, the Quaternius ghost) plus static parts from the KayKit Fantasy Weapons
// Bits, the KayKit Adventurers 2.0 weapons, the Halloween Bits and the Dungeon Remastered banners (CC0, assets-src/kki_*, assets-src/kk_*),
// and the dragon horns/wings/tail cut by build-parts.mjs. No new downloads. Called from variants.mjs.
import {rgb2hsv,hsv2rgb,SRC,MODELS} from './kb.mjs';

const hueRule=(h0,h1,sMin,{h=null,sMul=1,vMul=1,vAdd=0})=>(r,g,b)=>{
  const [hh,s,v]=rgb2hsv(r,g,b);const hw=(h1>360&&hh<h1-360)?hh+360:hh;
  if(s<sMin||hw<h0||hw>h1)return null;
  return hsv2rgb(h===null?hh:h,Math.min(1,s*sMul),Math.min(1,v*vMul+vAdd));};
// grey steel (s < 0.12) by value
const steel=fn=>(r,g,b)=>{const [h,s,v]=rgb2hsv(r,g,b);if(s>=0.12||v<=0.15)return null;return fn(v);};
// skeleton atlas: bone (hue 10-50) and the maroon cloak (hue > 320 or < 8)
const skel=({bh,bs=1,bv=1,ch,cs=1,cv=1})=>(r,g,b)=>{
  const [h,s,v]=rgb2hsv(r,g,b);
  if(h>=10&&h<=50&&s>0.1)return hsv2rgb(bh,Math.min(1,s*bs),Math.min(1,v*bv));
  if(ch!==undefined&&(h>320||h<8)&&s>0.4)return hsv2rgb(ch,Math.min(1,s*cs),v*cv);
  return null;};
const first=(...fns)=>(r,g,b)=>{for(const f of fns){const o=f(r,g,b);if(o)return o;}return null;};

export function eliteVariants({rules,mats,rc,variants,sources}){
  const W=SRC+'kki_fantasy-weapons-bits/KayKit_FantasyWeaponsBits_1.0_FREE/Assets/gltf/';
  const AD=SRC+'kki_kaykit-adventurers/KayKit_Adventurers_2.0_FREE/Assets/gltf/';
  const HB=SRC+'kk_kaykit_halloween_bits/gltf/';
  Object.assign(sources,{
    heroKnightBuilt:MODELS+'hero_knight.glb',     // Knight_Helmet (anchor head), Knight_Cape (anchor chest)
    heroMageBuilt:MODELS+'hero_mage.glb',         // Mage_Hat (anchor head)
    wSwordD:W+'sword_D.gltf', wSwordE:W+'sword_E.gltf', wHalberd:W+'halberd.gltf', wAxeC:W+'axe_C.gltf', wHammerB:W+'hammer_B.gltf',
    wSpearA:W+'spear_A.gltf', wStaffB:W+'staff_B.gltf', wDaggerB:W+'dagger_B.gltf', wShieldC:W+'shield_C.gltf',
    aSword2h:AD+'sword_2handed.gltf', aAxe2h:AD+'axe_2handed.gltf', aStaff:AD+'staff.gltf', aShieldSpikes:AD+'shield_spikes.gltf',
    hSkull:HB+'skull.gltf', hRibcage:HB+'ribcage.gltf', hBoneB:HB+'bone_B.gltf',
  });

  Object.assign(rules,{
    // hero_knight atlas: steel to near-black blue iron, the red cape to a dried-blood crimson
    eliteBlackPlate:first(steel(v=>hsv2rgb(250,0.22,v*0.3)),hueRule(340,380,0.5,{h:355,sMul:0.9,vMul:0.5})),
    // steel to a warm dragon-scale bronze-red, cape to near-black
    eliteDrakePlate:first(steel(v=>hsv2rgb(14,0.6,Math.min(1,v*0.72+0.05))),hueRule(340,380,0.5,{h:15,sMul:0.6,vMul:0.25})),
    // steel to gold plate, cape to royal blue
    eliteWarPlate:first(steel(v=>hsv2rgb(42,Math.min(0.85,0.5+0.4*v),Math.min(1,v*1.1+0.08))),hueRule(340,380,0.5,{h:222,sMul:0.9,vMul:0.8})),
    // mage atlas: the purple robe to battle-blue, the magenta trim to brass
    eliteBattleBlue:first(hueRule(225,285,0.15,{h:208,sMul:1.1,vMul:1.0}),hueRule(300,350,0.4,{h:44,sMul:0.9,vMul:1.15})),
    // barbarian atlas: blue leathers to bronze
    eliteGladiator:hueRule(190,230,0.3,{h:32,sMul:0.8,vMul:1.0}),
    // skeleton atlas: bone to a grey-green, cloak to deep green
    eliteGraveBone:skel({bh:105,bs:0.55,bv:0.78,ch:150,cs:0.8,cv:0.45}),
    // bone to a cold sea-bleached blue-white, cloak to sea teal
    eliteSeaBone:skel({bh:190,bs:0.5,bv:0.95,ch:178,cs:0.85,cv:0.75}),
    // bone to a sickly pale green, cloaks (also the knight cape mounted as a royal mantle) to royal violet
    eliteWightBone:skel({bh:88,bs:0.7,bv:0.95,ch:278,cs:0.8,cv:0.8}),
    // bone to old ivory-grey (the colossus), no cloak change
    eliteColossusBone:skel({bh:60,bs:0.3,bv:0.8}),
    // bone to charcoal blue-black, cloak to ash black
    eliteDeathBone:skel({bh:235,bs:0.45,bv:0.34,ch:285,cs:0.5,cv:0.32}),
    // hooded rogue: the black cloth to a violet-black, leather straps stay
    eliteShade:(r,g,b)=>{const [h,s,v]=rgb2hsv(r,g,b);if(v<0.5&&s<0.45)return hsv2rgb(272,0.5,Math.min(0.5,v*1.15+0.07));return null;},
    eliteCaptainHat:first(hueRule(225,285,0.15,{h:215,sMul:0.35,vMul:0.35}),hueRule(300,350,0.4,{h:45,sMul:1,vMul:1.2})),
    gold2:(r,g,b)=>{const [h,s,v]=rgb2hsv(r,g,b);return v>0.15?hsv2rgb(44,0.8,Math.min(1,v*1.1+0.1)):null;},
  });

  // a part in a hand slot: the blade runs along the slot's +Y (the shipped 1H_Sword sits at T=[0,.555,0] in handslot.r, scale .89)
  const hand=(src,part,s,{T=[0,0.1,0],R=[0,0,0,1],side='r',name}={})=>({src,part,anchor:'origin',bone:'handslot.'+side,at:[0,0,0],local:{T,R,S:[s,s,s]},name:name||('E_'+part)});
  // worn on the head / back, placed by the source model's own rest pose (identical rigs)
  const helmet=(s=1,name='E_Helmet')=>({src:'heroKnightBuilt',part:'Knight_Helmet',anchor:'head',bone:'head',at:{bone:'head'},s,name});
  const cape=(s=1,name='E_Cape')=>({src:'heroKnightBuilt',part:'Knight_Cape',anchor:'chest',bone:'chest',at:{bone:'chest'},s,name});
  const horns=(s,off=[0,0.76,0.04],name='E_Horns')=>({src:'dragonHorns',part:'Dragon_Horns',anchor:'anchor',bone:'head',at:{bone:'head',offset:off},s,name});
  const wings=(s,at=[0,1.3,-0.25])=>({src:'dragonWings',part:'Dragon_Wings',anchor:'anchor',bone:'chest',at,s,name:'E_Wings'});

  variants.push(
    // blackguard: black plate, horned helm, a two-handed blade and a spiked shield
    {name:'knight_black',base:'hero_knight',textureMax:256,remove:['1H_Sword','Badge_Shield'],recolor:rc('eliteBlackPlate'),
     attach:[hand('aSword2h','sword_2handed',0.7,{T:[0,0,0]}),hand('aShieldSpikes','shield_spikes',0.55,{side:'l',T:[0,0,0.13]}),horns(0.42,[0,1.0,0.04])],
     materialsAfter:mats({Horn:0x2a2420})},
    // grave champion: a grey-green tomb-guard skeleton with a two-handed axe, skull pauldrons, no shield
    {name:'skel_champion',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Blade','Skeleton_Shield_Small_A'],recolor:rc('eliteGraveBone'),recolorLast:true,
     attach:[hand('aAxe2h','axe_2handed',0.8,{T:[0,0,0]}),
       {src:'hSkull',part:'skull',anchor:'origin',bone:'upperarm.r',at:{bone:'upperarm.r',offset:[-0.06,0.1,0]},s:0.42,name:'E_SkullR'},
       {src:'hSkull',part:'skull',anchor:'origin',bone:'upperarm.l',at:{bone:'upperarm.l',offset:[0.06,0.1,0]},s:0.42,name:'E_SkullL'}]},
    // battle mage: the mage in battle-blue with an armoured helm in place of the hat and a long staff
    {name:'mage_battle',base:'hero_mage',textureMax:256,remove:['1H_Wand','Mage_Hat'],recolor:rc('eliteBattleBlue'),
     attach:[hand('aStaff','staff',0.85,{T:[0,0,0]}),helmet(1)]},
    // arena champion: bronze barbarian with a plumed gold helmet, a round shield and a short sword
    {name:'barb_gladiator',base:'hero_barbarian',textureMax:256,remove:['1H_Axe','Barbarian_Hat'],recolor:rc('eliteGladiator'),
     attach:[hand('wSwordD','sword_D',0.7,{T:[0,0,0]}),helmet(1,'E_GoldHelmet')]},
    // dread captain: the skeleton rogue in sea-bleached bone and teal cloak, wide-brimmed hat, its curved blade
    {name:'skel_captain',base:'skeleton_rogue',textureMax:256,remove:['Skeleton_Rogue_Hood'],recolor:[{nodes:'*',rule:'eliteSeaBone'},{nodes:['E_Hat'],rule:'eliteCaptainHat'}],recolorLast:true,
     attach:[{src:'heroMageBuilt',part:'Mage_Hat',anchor:'head',bone:'head',at:{bone:'head',offset:[0,0.0,0]},s:0.62,name:'E_Hat'}]},
    // nightblade: the hooded rogue in violet-black with two long daggers
    {name:'rogue_shade',base:'hooded_black',textureMax:256,remove:['Knife','Knife_Offhand'],recolor:rc('eliteShade'),
     attach:[hand('wDaggerB','dagger_B',0.8,{T:[0,0,0]}),hand('wDaggerB','dagger_B',0.8,{side:'l',T:[0,0,0]})]},
    // wight lord: pale-green bone, a horned golden crown instead of the hat, a violet mantle
    {name:'skel_lord',base:'skeleton_mage',textureMax:256,remove:['Skeleton_Mage_Hat'],recolor:rc('eliteWightBone'),recolorLast:true,
     attach:[horns(0.5,[0,0.72,0.04],'E_Crown'),cape(1.05)],materialsAfter:mats({Horn:0xe8c040})},
    // dragonsworn knight: bronze-red scale plate, horns and a glaive
    {name:'knight_dragonsworn',base:'hero_knight',textureMax:256,remove:['1H_Sword'],recolor:rc('eliteDrakePlate'),
     attach:[hand('wHalberd','halberd',0.65,{T:[0,0.2,0]}),horns(0.4,[0,1.0,0.04])],
     materialsAfter:mats({Horn:0x1c1410})},
    // bone colossus: a skeleton warrior of ivory-grey bone with extra ribs, skull shoulders and a bone club
    {name:'skel_colossus',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Blade','Skeleton_Shield_Small_A','Skeleton_Warrior_Helmet'],recolor:rc('eliteColossusBone'),recolorLast:true,
     attach:[hand('hBoneB','bone_B',3.2,{T:[0,0,0],R:[0,0,0.7071,0.7071]}),
       {src:'hSkull',part:'skull',anchor:'origin',bone:'upperarm.r',at:{bone:'upperarm.r',offset:[-0.08,0.12,0]},s:0.5,name:'E_SkullR'},
       {src:'hSkull',part:'skull',anchor:'origin',bone:'upperarm.l',at:{bone:'upperarm.l',offset:[0.08,0.12,0]},s:0.5,name:'E_SkullL'},
       {src:'hRibcage',part:'ribcage',anchor:'origin',bone:'chest',at:{bone:'chest',offset:[0,0.05,0.12]},s:1.15,name:'E_Ribs'}]},
    // warlord: gold plate, a blue mantle, a great axe
    {name:'knight_warlord',base:'hero_knight',textureMax:256,remove:['1H_Sword','Badge_Shield'],recolor:rc('eliteWarPlate'),
     attach:[hand('aAxe2h','axe_2handed',0.85,{T:[0,0,0]}),horns(0.34,[0,1.02,0.04],'E_Crest')],
     materialsAfter:mats({Horn:0xe8c040})},
    // banshee queen: the ghost in pale spectral blue with a horned crown and tattered wings
    {name:'ghost_queen',base:'ghost',scaleMul:1,textureMax:256,materials:mats({Ghost_Main:0xcfe6f2,Eye_Black:0x1a5a7a}),
     attach:[{src:'dragonHorns',part:'Dragon_Horns',anchor:'anchor',bone:'Head',at:{bone:'Head',offset:[0,0.3,0.05]},s:0.5,name:'E_Crown'}],
     materialsAfter:mats({Horn:0xd8e8f0})},
    // death knight: a charcoal skeleton in dark plate, horned, caped, with a black greatsword and ember eyes
    {name:'knight_death',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Blade','Skeleton_Shield_Small_A','Skeleton_Warrior_Helmet'],recolor:rc('eliteDeathBone'),recolorLast:true,
     attach:[hand('aSword2h','sword_2handed',0.8,{T:[0,0,0]}),horns(0.55,[0,0.72,0.04]),cape(1.1)],
     materialsAfter:mats({Horn:0x181414,Glow:0xff5a20})},
  );
}
