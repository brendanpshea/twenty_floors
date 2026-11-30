// Builds the shipped prop packs from the KayKit and Kenney prop packs in assets-src/ (CC0, see CREDITS.md).
//
//   node build-props.mjs            -> public/assets/props/kk_dungeon.glb, kk_halloween.glb, manifest.json
//
// Each pack becomes ONE glb: one node per model (named by the source model), all sharing one material and one
// 256 px atlas texture. World transforms are baked into the vertices (the originals are in native pack units, the game
// scales them per prop in src/render/propModels.ts), several mesh parts of one model are merged into one primitive,
// then the file is quantized and meshopt-compressed. Only models listed below are shipped.
import fs from 'node:fs';
import {Document,NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {quantize,prune,dedup} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
import {SRC,ROOT} from './paths.mjs';
await MeshoptEncoder.ready;await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const OUT=ROOT+'public/assets/props/';

const PACKS={
  kk_dungeon:{
    dir:SRC+'kk_kaykit_dungeon_remastered/gltf/',
    texture:SRC+'kk_kaykit_dungeon_remastered/texture/dungeon_texture.png',
    models:[
      'barrel_large','barrel_small','barrel_small_stack','keg','keg_decorated',
      'box_large','box_small_decorated','crates_stacked',
      'banner_white','banner_patternA_white','banner_thin_white',
      'table_medium','table_medium_tablecloth','bed_frame','bed_floor',
      'coin_stack_large','coin_stack_medium',
      'trunk_large_A','trunk_large_B','trunk_medium_A',
    ],
  },
  kk_halloween:{
    dir:SRC+'kk_kaykit_halloween_bits/gltf/',
    texture:SRC+'kk_kaykit_halloween_bits/textures/halloweenbits_texture.png',
    models:[
      'coffin','coffin_decorated','gravestone','grave_A','grave_B','lantern_standing',
    ],
    // Composites: several source models (any in the pack folder, they need not be listed above) placed together, baked into one model. name -> [[model, scale, x, y, z, yaw]]
    composites:{
      skull_heap:[['skull',1,-0.3,0,0.1,0.4],['skull',0.95,0.32,0,-0.12,-0.6],['skull',0.85,0.05,0,-0.42,2.6],['skull',0.9,0.02,0.62,-0.05,0.1],['bone_C',1,0.05,0.12,0.5,0.3],['bone_A',1,-0.5,0.12,-0.45,-0.9]],
      bone_scatter:[['ribcage',1,-0.3,0.4,0.1,0.5],['bone_C',1,0.35,0.14,-0.15,0.5],['bone_A',1,0.2,0.14,0.45,-0.3],['bone_B',1,-0.35,0.1,-0.45,1.2],['skull',0.6,0.5,0.0,0.3,0.8]],
    },
  },
  kn_survival:{
    dir:SRC+'kenney_survival-kit/',
    texture:SRC+'kenney_survival-kit/Textures/colormap.png',
    models:['bedroll','campfire-pit','workbench-anvil'],
  },
  kn_graveyard:{
    dir:SRC+'kenney_graveyard-kit/',
    texture:SRC+'kenney_graveyard-kit/Textures/colormap.png',
    models:['urn-round','urn-square','altar-stone','pillar-obelisk'],
  },
};

const SPREAD=2.8; // composites: spacing of the parts (native units are about twice the game's)
const find=(dir,name)=>[`${dir}${name}.gltf.glb`,`${dir}${name}.glb`,`${dir}${name}.gltf`].find(p=>fs.existsSync(p));

async function buildPack(id,pack){
  const doc=new Document();
  const buf=doc.createBuffer();
  // atlas: nearest-neighbour downscale (flat blocks and ramps), palette PNG
  const png=await sharp(pack.texture).resize(256,256,{kernel:'nearest'}).png({palette:true,colors:128,compressionLevel:9}).toBuffer();
  const tex=doc.createTexture(id).setImage(new Uint8Array(png)).setMimeType('image/png');
  const mat=doc.createMaterial(id).setBaseColorTexture(tex).setRoughnessFactor(1).setMetallicFactor(0).setDoubleSided(false);
  const scene=doc.createScene(id);
  const names=[];
  const cache={};
  const geo=async name=>{
    if(cache[name])return cache[name];
    const file=find(pack.dir,name);
    if(!file)throw new Error(`${id}: missing source model ${name}`);
    const src=await io.read(file);
    const pos=[],nor=[],uv=[],idx=[];
    for(const n of src.getRoot().listNodes()){
      const mesh=n.getMesh();if(!mesh)continue;
      const M=n.getWorldMatrix();
      // normal matrix = inverse transpose of the upper 3x3; props use uniform scales, so the 3x3 itself is enough (renormalised)
      for(const prim of mesh.listPrimitives()){
        const P=prim.getAttribute('POSITION'),N=prim.getAttribute('NORMAL'),T=prim.getAttribute('TEXCOORD_0');
        if(!P||!T)throw new Error(`${name}: needs POSITION and TEXCOORD_0`);
        const base=pos.length/3,v=[0,0,0];
        for(let i=0;i<P.getCount();i++){
          P.getElement(i,v);
          pos.push(M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13],M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]);
          if(N){N.getElement(i,v);const x=M[0]*v[0]+M[4]*v[1]+M[8]*v[2],y=M[1]*v[0]+M[5]*v[1]+M[9]*v[2],z=M[2]*v[0]+M[6]*v[1]+M[10]*v[2],l=Math.hypot(x,y,z)||1;nor.push(x/l,y/l,z/l);}else nor.push(0,1,0);
          T.getElement(i,v);uv.push(v[0],v[1]);
        }
        const I=prim.getIndices();
        if(I)for(let i=0;i<I.getCount();i++)idx.push(base+I.getScalar(i));else for(let i=0;i<P.getCount();i++)idx.push(base+i);
      }
    }
    return cache[name]={pos,nor,uv,idx};
  };
  const entries=[...pack.models.map(m=>[m,[[m,1,0,0,0,0]]]),...Object.entries(pack.composites??{})];
  for(const [name,parts] of entries){
    const pos=[],nor=[],uv=[],idx=[];
    for(const [m,s,tx,ty,tz,yaw] of parts){
      const g=await geo(m),base=pos.length/3,c=Math.cos(yaw),sn=Math.sin(yaw);
      for(let i=0;i<g.pos.length;i+=3){const x=g.pos[i]*s,y=g.pos[i+1]*s,z=g.pos[i+2]*s;pos.push(x*c+z*sn+tx*SPREAD,y+ty,-x*sn+z*c+tz*SPREAD);const nx=g.nor[i],nz=g.nor[i+2];nor.push(nx*c+nz*sn,g.nor[i+1],-nx*sn+nz*c);}
      uv.push(...g.uv);for(const i of g.idx)idx.push(base+i);
    }
    if(!pos.length)throw new Error(`${name}: no geometry`);
    const acc=(type,arr,Ctor)=>doc.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buf);
    const prim=doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION',acc('VEC3',pos,Float32Array)).setAttribute('NORMAL',acc('VEC3',nor,Float32Array)).setAttribute('TEXCOORD_0',acc('VEC2',uv,Float32Array))
      .setIndices(acc('SCALAR',idx,idx.length>65535?Uint32Array:Uint16Array));
    const node=doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
    scene.addChild(node);names.push(name);
  }
  await doc.transform(prune(),dedup(),quantize({quantizePosition:14,quantizeTexcoord:12,quantizeNormal:10}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.FILTER});
  fs.mkdirSync(OUT,{recursive:true});
  const out=OUT+id+'.glb';
  await io.write(out,doc);
  const bytes=fs.statSync(out).size;
  let tris=0;for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives())tris+=p.getIndices().getCount()/3;
  console.log(id,(bytes/1024).toFixed(0)+'KB',names.length,"models",Math.round(tris),'tris');
  return {url:`assets/props/${id}.glb`,bytes,models:names};
}

const manifest={packs:{}};
for(const [id,pack] of Object.entries(PACKS))manifest.packs[id]=await buildPack(id,pack);
fs.writeFileSync(OUT+'manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('total',(Object.values(manifest.packs).reduce((a,p)=>a+p.bytes,0)/1024).toFixed(0)+'KB');
