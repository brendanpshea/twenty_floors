// Builds STATIC kit parts (wings, horns, tail, a spare head, ...) cut out of the shipped skinned models, into assets-src/parts/<name>.glb.
// A skinned mesh cannot be parented to a bone, so the triangles whose vertices all belong to the chosen joints (dominant weight)
// are baked in the rest pose (world space of the source model: skin matrices applied) into a new document with a plain mesh
// node named after the part plus an `anchor` node (the attachment point, in the same space). variants.mjs lists the files
// as sources (`parts_*`). The parts keep the source model's materials under new names, so a variant can recolour them.
//   node build-parts.mjs
import fs from 'node:fs';
import {Document} from '@gltf-transform/core';
import {mat4,vec3} from 'gl-matrix';
import {load,io,MODELS,SRC,worldPos} from './kb.mjs';

export const PARTS=SRC+'parts/';

/**
 * spec: {srcFile, meshNode, jointRe (joints whose vertices are kept; null = all), prims: {sourceMaterial: newMaterialName},
 *        anchorJoints: [joint names, anchor = their mean position], out, partName}
 */
async function cutPart({srcFile,meshNode,jointRe,anchorJoints,prims,out,partName,vDeg=0,keepTri=null,xform=null}){
  const src=await load(srcFile);
  const node=src.getRoot().listNodes().find(n=>n.getName()===meshNode);
  const skin=node.getSkin(),joints=skin.listJoints(),ibm=skin.getInverseBindMatrices();
  // skinning matrix per joint at the rest pose: jointWorld * inverseBind
  const SM=joints.map((j,i)=>{const m=mat4.create();mat4.multiply(m,j.getWorldMatrix(),ibm.getElement(i,new Array(16)));return m;});
  const isPart=joints.map(j=>!jointRe||jointRe.test(j.getName()));
  const doc=new Document();const buf=doc.createBuffer();
  const mesh=doc.createMesh(partName);
  const mats={};
  for(const p of node.getMesh().listPrimitives()){
    const newName=prims[p.getMaterial().getName()+'#'+node.getMesh().listPrimitives().indexOf(p)]||prims[p.getMaterial().getName()];if(!newName)continue;
    const pos=p.getAttribute('POSITION'),nor=p.getAttribute('NORMAL'),J=p.getAttribute('JOINTS_0'),W=p.getAttribute('WEIGHTS_0'),idx=p.getIndices();
    const dom=i=>{const j=J.getElement(i,[]),w=W.getElement(i,[]);let b=0;for(let k=1;k<4;k++)if(w[k]>w[b])b=k;return isPart[j[b]];};
    const bake=(v,P,N)=>{
      const j=J.getElement(v,[]),w=W.getElement(v,[]),m=new Float32Array(16);
      for(let k=0;k<4;k++)if(w[k]>0)for(let q=0;q<16;q++)m[q]+=SM[j[k]][q]*w[k];
      const pp=vec3.transformMat4(vec3.create(),pos.getElement(v,[]),m);P.push(pp[0],pp[1],pp[2]);
      const n=nor.getElement(v,[]);
      const nn=vec3.normalize(vec3.create(),[m[0]*n[0]+m[4]*n[1]+m[8]*n[2],m[1]*n[0]+m[5]*n[1]+m[9]*n[2],m[2]*n[0]+m[6]*n[1]+m[10]*n[2]]);N.push(nn[0],nn[1],nn[2]);};
    const map=new Map(),P=[],N=[],I=[];
    const use=v=>{if(!map.has(v)){map.set(v,P.length/3);bake(v,P,N);}return map.get(v);};
    for(let t=0;t<idx.getCount();t+=3){
      const a=idx.getScalar(t),b=idx.getScalar(t+1),c=idx.getScalar(t+2);
      if(!(dom(a)&&dom(b)&&dom(c)))continue;
      if(keepTri){const q=[a,b,c].map(v=>{const o=[];bake(v,o,[]);return o;});if(!keepTri([0,1,2].map(k=>(q[0][k]+q[1][k]+q[2][k])/3)))continue;}
      I.push(use(a),use(b),use(c));
    }
    if(!I.length)continue;
    if(xform)for(let i=0;i<P.length;i+=3){const o=xform([P[i],P[i+1],P[i+2]]);P[i]=o[0];P[i+1]=o[1];P[i+2]=o[2];}
    if(!mats[newName]){mats[newName]=doc.createMaterial(newName).setBaseColorFactor(p.getMaterial().getBaseColorFactor()).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(true);
      const st=p.getMaterial().getBaseColorTexture();
      if(st)mats[newName].setBaseColorTexture(doc.createTexture(st.getName()).setImage(st.getImage()).setMimeType(st.getMimeType()));}
    const uvs=p.getAttribute('TEXCOORD_0'),UV=[];
    if(uvs)for(const v of map.keys())UV.push(...uvs.getElement(v,[]));
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mats[newName])
      .setAttribute('POSITION',doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)).setBuffer(buf))
      .setAttribute('NORMAL',doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(I)).setBuffer(buf)));
    if(uvs)mesh.listPrimitives().at(-1).setAttribute('TEXCOORD_0',doc.createAccessor().setType('VEC2').setArray(new Float32Array(UV)).setBuffer(buf));
    console.log(out,p.getMaterial().getName(),'->',newName,I.length/3,'tris');
  }
  const A=anchorJoints.map(j=>worldPos(src,j));
  const anc=[0,1,2].map(a=>A.reduce((s,v)=>s+v[a],0)/A.length);
  if(vDeg){ // raise the wing tips (left +x up, right -x up) about the wing root: a folded V instead of the dragon's flat spread
    const c=Math.cos(vDeg*Math.PI/180),sn=Math.sin(vDeg*Math.PI/180);
    for(const prim of mesh.listPrimitives())for(const [attr,off] of [['POSITION',anc],['NORMAL',[0,0,0]]]){
      const acc=prim.getAttribute(attr);
      for(let i=0;i<acc.getCount();i++){const v=acc.getElement(i,[]);const x=v[0]-off[0],y=v[1]-off[1];const sg=(attr==='POSITION'?x:v[0])>=0?1:-1;
        const th=sg*(vDeg*Math.PI/180),cc=Math.cos(th),ss=Math.sin(th);
        acc.setElement(i,[off[0]+x*cc-y*ss,off[1]+x*ss+y*cc,v[2]]);}
    }
  }
  const part=doc.createNode(partName).setMesh(mesh);
  const anchor=doc.createNode('anchor').setTranslation(anc);
  doc.createScene('s').addChild(part).addChild(anchor);
  fs.mkdirSync(PARTS,{recursive:true});
  await io.write(PARTS+out+'.glb',doc);
}

const D=MODELS+'dragon_red.glb';
// leathery dragon wings (the arms/fingers are the dragon's forelimbs, not included)
await cutPart({srcFile:D,meshNode:'Dragon',jointRe:/^Wing[1-4]\.[LR]$/,anchorJoints:['Wing1.L','Wing1.R'],
  prims:{Dragon_Main:'Wing_Membrane',Dragon_Secondary:'Wing_Bone'},out:'dragon_wings',partName:'Dragon_Wings',vDeg:50});
// the two horns on the dragon's head
// The dragon's horn material also holds a grey knob under each horn (the horn floats above it) and two ear spikes far out to the sides: both are
// dropped here, and the lower part of each horn is stretched down by HORN_ROOT so the root can be sunk into a skull (the skin hides it).
// What stays: the two main horns (|x| .3-.8, y>2.5) and the two small nose tusks (y<2.1, in front).
const HORN_ROOT=0.5,HORN_Y0=2.58,HORN_Y1=2.58+0.2;
await cutPart({srcFile:D,meshNode:'Dragon',jointRe:null,anchorJoints:['Head'],prims:{Dragon_Horn:'Horn'},out:'dragon_horns',partName:'Dragon_Horns',
  keepTri:([x,y,z])=>Math.abs(x)<1.2&&!(y>2.1&&y<2.57&&Math.abs(x)<0.6),
  xform:([x,y,z])=>(y>2.5&&Math.abs(x)<1&&y<HORN_Y1)?[x,y<HORN_Y0?y-HORN_ROOT:HORN_Y0-HORN_ROOT+(y-HORN_Y0)*((HORN_Y1-HORN_Y0+HORN_ROOT)/(HORN_Y1-HORN_Y0)),z]:[x,y,z]});
// the dragon's tail (body segments 2-4)
await cutPart({srcFile:D,meshNode:'Dragon',jointRe:/^Body[2-4]$/,anchorJoints:['Body1'],
  prims:{Dragon_Main:'Tail_Main',Dragon_Secondary:'Tail_Belly'},out:'dragon_tail',partName:'Dragon_Tail'});
// a spare ogre head (second head of the ettin)
await cutPart({srcFile:MODELS+'ogre_smooth.glb',meshNode:'Zombie_Arm',jointRe:/^(Head|Eyelid\.[LR])$/,anchorJoints:['Neck'],
  prims:{Atlas:'Atlas'},out:'ogre_head',partName:'Ogre_Head'});
// the serpent body without its head (Quaternius snake): a trailing tail for kit-bashed serpent-bodied creatures (marilith)
await cutPart({srcFile:MODELS+'snake.glb',meshNode:'Snake',jointRe:/^(Root|Body|Chest|Tail\d?)$/,anchorJoints:['Chest'],prims:{DarkGreen:'Snake_Main',LightGreen:'Snake_Belly'},out:'snake_body',partName:'Snake_Body'});
// the bull's head (skull, muzzle, eyes; its short horns are left out, the dragon's go on instead) for the bull-skulled skeleton minotaur
await cutPart({srcFile:MODELS+'bull.glb',meshNode:'Cow',jointRe:/^Head$/,anchorJoints:['Head'],prims:{Main:'Bull_Skin',Muzzle:'Bull_Muzzle',Eye_Black:'Bull_Eye',Eye_White:'Bull_EyeWhite',Main_Light:'Bull_Skin'},out:'bull_head',partName:'Bull_Head'});
// the bull's own horns, enlarged about their roots (K) so they can be mounted big on the skeleton minotaur skull
const BH_K=2.4;
await cutPart({srcFile:MODELS+'bull.glb',meshNode:'Cow',jointRe:/^Head$/,anchorJoints:['Head'],prims:{Horns:'Horn'},out:'bull_horns',partName:'Bull_Horns',
  xform:([x,y,z])=>{const bx=-0.11+Math.sign(x+0.11)*0.95,by=4.12,bz=4.0;return [bx+(x-bx)*BH_K,by+(y-by)*BH_K,bz+(z-bz)*BH_K];}});
