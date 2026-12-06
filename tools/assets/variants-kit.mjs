// Kit-bashed variants: giants/golems on the ogre body, winged fiends (ogre, KayKit knight, skeleton bodies + dragon wings/horns),
// extra dragon colours. Parts (wings, horns, a spare ogre head) are cut from the shipped models by build-parts.mjs.
// Called from variants.mjs with its helpers.
import {rgb2hsv,hsv2rgb} from './kb.mjs';

// the ogre atlas has only a skin colour (#977525: h43 s.76 v.59), pants (#3f5363: h205 s.38 v.39) and near-black details:
// recolour skin and pants by hue; sh/ph = new hue, ss/sv/ps/pv = saturation/value multipliers
const ogreRule=({sh,ss=1,sv=1,ph,ps=1,pv=1})=>(r,g,b)=>{
  const [h,s,v]=rgb2hsv(r,g,b);
  if(h>25&&h<65&&s>0.4)return hsv2rgb(sh,Math.min(1,s*ss),Math.min(1,v*sv));
  if(h>180&&h<240&&s>0.2&&ph!==undefined)return hsv2rgb(ph,Math.min(1,s*ps),Math.min(1,v*pv));
  return null;};
// skeleton atlas: bone (h10-50, s>.1) and the maroon cloak (h>320)
const skelRule=({bh,bs=1,bv=1,ch,cv=1})=>(r,g,b)=>{
  const [h,s,v]=rgb2hsv(r,g,b);
  if(h>=10&&h<=50&&s>0.1)return hsv2rgb(bh,Math.min(1,s*bs),Math.min(1,v*bv));
  if(ch!==undefined&&(h>320||h<8)&&s>0.4)return hsv2rgb(ch,s,v*cv);
  return null;};

export function kitVariants({rules,mats,rc,variants}){
  const OGRE={
    ogreHill:{sh:28,ss:0.75,sv:1.0,ph:30,ps:0.9,pv:1.0},
    ogreStone:{sh:30,ss:0.12,sv:1.05,ph:30,ps:0.1,pv:1.0},
    ogreFrost:{sh:200,ss:0.35,sv:1.5,ph:210,ps:0.2,pv:2.2},
    ogreFire:{sh:8,ss:0.75,sv:0.55,ph:20,ps:2.4,pv:2.2},
    ogreCloud:{sh:220,ss:0.13,sv:1.55,ph:215,ps:0.6,pv:1.7},
    ogreStorm:{sh:255,ss:0.6,sv:1.15,ph:230,ps:1.0,pv:1.4},
    ogreEttin:{sh:35,ss:0.5,sv:1.2,ph:25,ps:0.8,pv:0.9},
    ogreTroll:{sh:100,ss:0.8,sv:1.05,ph:30,ps:0.8,pv:0.7},
    ogreGolemStone:{sh:215,ss:0.2,sv:0.78,ph:215,ps:0.3,pv:1.5},
    ogreGolemClay:{sh:20,ss:0.7,sv:1.2,ph:20,ps:0.6,pv:1.5},
    ogreEarth:{sh:32,ss:0.55,sv:0.7,ph:28,ps:0.6,pv:0.6},
    ogreZombie:{sh:85,ss:0.35,sv:0.85,ph:150,ps:0.4,pv:0.8},
    ogreApe:{sh:24,ss:0.45,sv:0.5,ph:22,ps:0.4,pv:0.38},
    ogreRed:{sh:358,ss:1.1,sv:0.85,ph:0,ps:0.3,pv:0.45},
    ogreGlabrezu:{sh:15,ss:0.95,sv:0.75,ph:0,ps:0.3,pv:0.5},
    ogreEfreeti:{sh:22,ss:1.2,sv:1.5,ph:48,ps:2,pv:2.3},
    ogreOni:{sh:218,ss:1.0,sv:1.0,ph:0,ps:0.5,pv:0.9},
    ogreNalfeshnee:{sh:300,ss:0.35,sv:0.9,ph:330,ps:0.5,pv:0.6},
  };
  for(const [k,v] of Object.entries(OGRE))rules[k]=ogreRule(v);
  Object.assign(rules,{
    skelIce:skelRule({bh:200,bs:1.1,bv:0.95,ch:215,cv:0.9}),
    skelChain:skelRule({bh:15,bs:0.8,bv:0.4,ch:0,cv:0.6}),
    skelBone:skelRule({bh:40,bs:0.7,bv:0.9}),
    // minotaur skeleton: bone to a cold ivory, the steel greys (armour plates) to dark iron-brown
    skelMino:(r,g,b)=>{const [h,s,v]=rgb2hsv(r,g,b);
      if(h>=10&&h<=50&&s>0.1&&s<0.5&&v>0.55)return hsv2rgb(46,s*0.45,Math.min(1,v*1.05));
      if(s<0.2&&v>0.15)return hsv2rgb(25,0.4,v*0.55);
      return null;},
  });

  // rogue palette (teal/blue clothes, hue 130-190) to violet: the incubus
  // the incubus: clothes (hue 130-190) to near-black violet, skin and hair (orange hues) to an ashen mauve with darker hair
  rules.rogueViolet=(r,g,b)=>{const [h,s,v]=rgb2hsv(r,g,b);
    if(h>130&&h<190&&s>0.3)return hsv2rgb(280,Math.min(1,s*0.7),v*0.4);
    if(h<55&&s>0.25)return v>0.62?hsv2rgb(335,s*0.4,v*0.72):hsv2rgb(285,0.3,v*0.4);
    return null;};
  // ---- parts ----
  const wingsOgre=(s,at=[0,1.12,-0.2])=>({src:'dragonWings',part:'Dragon_Wings',anchor:'anchor',bone:'Torso',at,s,name:'F_Wings'});
  const hornsOgre=(s,off=[0,0.27,0.08])=>({src:'dragonHorns',part:'Dragon_Horns',anchor:'anchor',bone:'Head',at:{bone:'Head',offset:off},s,name:'F_Horns'});
  const wingsKK=(s,at=[0,1.3,-0.25])=>({src:'dragonWings',part:'Dragon_Wings',anchor:'anchor',bone:'chest',at,s,name:'F_Wings'});
  const hornsKK=(s,off=[0,0.76,0.04])=>({src:'dragonHorns',part:'Dragon_Horns',anchor:'anchor',bone:'head',at:{bone:'head',offset:off},s,name:'F_Horns'});
  const weaponOgre=(src,part,s,anchor='handslot.r')=>({src:src,part,anchor,bone:'LowerArm.R',at:{bone:'Middle1.R'},s,aim:{fromForearm:{hand:'Middle1.R',elbow:'LowerArm.R',k:0.7}}});
  const og=(name,rule,attach=[],extra={})=>({name,base:'ogre_smooth',recolor:rc(rule),textureMax:256,attach,...extra});

  const MINO={headAt:[0,0.22,0.03],headS:0.36,headRot:[-20,0,0],hornAt:[0,0.3,0.0],hornS:0.5,hornRot:[0,0,0],axeS:1.5,axeRot:[90,0,0],...JSON.parse(process.env.MINO||'{}')};
  variants.push(
    // winged / horned fiends
    og('fiend_pit','ogreRed',[wingsOgre(0.5),hornsOgre(0.3)],{materialsAfter:mats({Wing_Membrane:0x7a1010,Wing_Bone:0x2a0808,Horn:0x1c1410})}),
    og('fiend_glabrezu','ogreGlabrezu',[wingsOgre(0.42),hornsOgre(0.5,[0,0.3,0.0])],{materialsAfter:mats({Wing_Membrane:0x4a2a44,Wing_Bone:0x1a1018,Horn:0xd8cdb8})}),
    og('fiend_oni','ogreOni',[hornsOgre(0.5,[0,0.3,0.0]),weaponOgre('wHammerC','hammer_C',1.1,'origin')],{materialsAfter:mats({Horn:0xeee8d0})}),
    og('fiend_nalfeshnee','ogreNalfeshnee',[wingsOgre(0.32),hornsOgre(0.26)],{materialsAfter:mats({Wing_Membrane:0x5a3a5a,Wing_Bone:0x2a1a2a,Horn:0x2a2420})}),
    og('fiend_efreeti','ogreEfreeti',[hornsOgre(0.5,[0,0.3,0.0]),weaponOgre('wSwordC','sword_C',1.3,'origin')],{recolorLast:false,materialsAfter:mats({Horn:0xe8dcc0})}),
    {name:'fiend_erinyes',base:'hero_knight',textureMax:256,recolor:rc('knightDark'),
     attach:[wingsKK(0.85),hornsKK(0.36,[0,1.0,0.04])],materialsAfter:mats({Wing_Membrane:0x5a1020,Wing_Bone:0x200810,Horn:0x201818})},
    {name:'fiend_bone',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Warrior_Helmet'],recolor:rc('skelBone'),
     attach:[wingsKK(0.85),hornsKK(0.5,[0,0.72,0.04])],materialsAfter:mats({Wing_Membrane:0xcfc4a8,Wing_Bone:0x8a7f66,Horn:0x7a6a40})},
    {name:'fiend_ice',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Warrior_Helmet'],recolor:rc('skelIce'),
     attach:[wingsKK(0.85),hornsKK(0.5,[0,0.72,0.04])],materialsAfter:mats({Wing_Membrane:0x9cd8f0,Wing_Bone:0x3a6e9a,Horn:0x2a5a8a})},
    {name:'fiend_chain',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Warrior_Helmet'],recolor:rc('skelChain'),
     attach:[hornsKK(0.5,[0,0.72,0.04])],materialsAfter:mats({Horn:0x181414})},
    // minotaur skeleton: bone-white skeleton warrior (helmet and skull removed) with the bull's head (horns, muzzle) cut from bull.glb and a two-handed double axe
    {name:'skel_minotaur',base:'skeleton_warrior',textureMax:256,remove:['Skeleton_Warrior_Helmet','Skeleton_Warrior_Head','Skeleton_Blade','Skeleton_Shield_Small_A','Skeleton_Warrior_Cloak','Skeleton_Warrior_Eyes'],recolor:rc('skelMino'),
     attach:[
       {src:'bullHead',part:'Bull_Head',anchor:'anchor',bone:'head',at:{bone:'head',offset:MINO.headAt},s:MINO.headS,rot:MINO.headRot,name:'M_Head'},
       {src:'bullHorns',part:'Bull_Horns',anchor:'anchor',bone:'head',at:{bone:'head',offset:MINO.headAt},s:MINO.headS,rot:MINO.headRot,name:'M_Horns'},
       {src:'wAxeB',part:'axe_B',anchor:'origin',bone:'hand.r',at:{bone:'handslot.r'},s:MINO.axeS,rot:MINO.axeRot,name:'M_Axe'}],
     materialsAfter:mats({Bull_Skin:0xe6dcc0,Bull_Muzzle:0xb8a888,Horn:0xf4eed8,Bull_Eye:0x120808,Bull_EyeWhite:0x7a1a10})},
    // incubus: the rogue in violet with bat wings and small horns; marilith: the dark knight's torso on a serpent tail instead of legs
    {name:'fiend_incubus',base:'hero_rogue',textureMax:256,recolor:rc('rogueViolet'),
     attach:[wingsKK(1.05,[0,1.3,-0.2]),hornsKK(0.42,[0,0.9,0.04])],materialsAfter:mats({Wing_Membrane:0x3a1a4e,Wing_Bone:0x120818,Horn:0xd8cdb8})},
  // giants and golems on the ogre body
    og('giant_hill','ogreHill',[{src:'barbarian',part:'Barbarian_Hat',anchor:'head',bone:'Head',at:{bone:'Head',offset:[0,0.16,0.0]},s:0.5},weaponOgre('barbarian','1H_Axe',1.2)]),
    og('giant_stone','ogreStone',[weaponOgre('knight','2H_Sword',0.9)]),
    og('giant_frost','ogreFrost',[{src:'skelWarrior',part:'Skeleton_Warrior_Helmet',anchor:'head',bone:'Head',at:{bone:'Head',offset:[0,0.14,0.04]},s:0.5},weaponOgre('barbarian','2H_Axe',0.9)]),
    og('giant_fire','ogreFire',[{src:'knight',part:'Knight_Helmet',anchor:'head',bone:'Head',at:{bone:'Head',offset:[0,0.12,0.04]},s:0.55},weaponOgre('knight','2H_Sword',0.9)]),
    og('giant_cloud','ogreCloud',[{src:'knight',part:'Knight_Cape',anchor:'chest',bone:'Torso',at:[0,1.05,-0.2],s:0.95}]),
    og('giant_storm','ogreStorm',[{src:'mage',part:'Mage_Hat',anchor:'head',bone:'Head',at:{bone:'Head',offset:[0,0.12,0.0]},s:0.5},weaponOgre('mage','2H_Staff',0.9)]),
    og('giant_ettin','ogreEttin',[{src:'ogreHead',part:'Ogre_Head',anchor:'anchor',bone:'Neck',at:{bone:'Neck',offset:[0.3,0,0.02]},s:0.95,name:'E_Head'}],{recolorLast:true,recolor:rc('ogreEttin')}),
    og('giant_troll','ogreTroll'),
    og('golem_stone','ogreGolemStone'),
    og('golem_clay','ogreGolemClay'),
    og('elemental_earth','ogreEarth'),
    og('ogre_zombie','ogreZombie'),
  );

  // dragon colours: every colour its own look (the lairs' young/adult/ancient differ by scale)
  const dragon=(name,main,sec,horn)=>({name,base:'dragon_red',materials:mats({Dragon_Main:main,Dragon_Secondary:sec,Dragon_Horn:horn})});
  variants.push(
    dragon('dragon_brass',0xb8a85a,0x5a5230,0x6a4a20),
    dragon('dragon_bronze',0x9a6a2e,0x40280e,0x2a1a0a),
    dragon('dragon_copper',0xc45e30,0x2f6a58,0x3a2a22),
    dragon('dragon_silver',0x8c98aa,0x3a4252,0xeef2f8),
  );
}
