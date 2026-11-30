// Adds clips from the KayKit Character Animations library (CC0, assets-src/kki_kaykit-character-animations, Rig_Medium) to shipped models
// that stand on the same rig (the heroes: same bone names), and points a manifest slot at them.
//   node add-clips.mjs [model ...]        then: node manifest.mjs
// The library's Rig_Medium has the same bone names as our KayKit heroes and skeletons (root, hips, spine, chest, upperarm.l ...), and its clips only
// rotate those bones, so a clip is a straight copy (kb.copyClips). Only the clips named below are copied (each is 5-12 KB after meshopt).
// Slots the game plays: idle walk attack hit death cast shoot block dodge. A model's manifest entry (via meta.json `anim`) names one clip per slot.
import fs from 'node:fs';
import {load,save,copyClips,MODELS} from './kb.mjs';
import {TOOLS,SRC} from './paths.mjs';

const LIB=SRC+'kki_kaykit-character-animations/KayKit_Character_Animations_1.1/Animations/gltf/Rig_Medium/Rig_Medium_';
// model -> [{lib file suffix, library clip, name in our file, slot}]
export const ADD={
  // two-handed melee builds (heroLook.heroBody): a two-handed chop instead of the one-handed one
  hero_barbarian:[{lib:'CombatMelee',clip:'Melee_2H_Attack_Chop',as:'2H_Melee_Attack_Chop',slot:'attack'}],
  // archers and dual-wielders: a bow release for ranged attacks (the dual-wield slice stays the melee attack)
  hero_rogue:[{lib:'CombatRanged',clip:'Ranged_Bow_Release',as:'Ranged_Bow_Release',slot:'shoot'}],
};

const meta=JSON.parse(fs.readFileSync(TOOLS+'meta.json','utf8'));
const only=process.argv.slice(2);
for(const [model,list] of Object.entries(ADD)){
  if(only.length&&!only.includes(model))continue;
  const doc=await load(MODELS+model+'.glb');
  const have=new Set(doc.getRoot().listAnimations().map(a=>a.getName()));
  for(const c of list){
    if(have.has(c.as)){console.log(model,c.as,'already there');}
    else{
      const lib=await load(LIB+c.lib+'.glb');
      copyClips(doc,lib,[c.clip]);
      const an=doc.getRoot().listAnimations().find(a=>a.getName()===c.clip);
      if(!an)throw new Error('clip '+c.clip+' not found');
      an.setName(c.as);
    }
    meta[model].anim={...meta[model].anim,[c.slot]:c.as};
  }
  meta[model].bytes=await save(doc,model);
}
fs.writeFileSync(TOOLS+'meta.json',JSON.stringify(meta,null,1));
