// Builds the shipped prop packs from the KayKit, Kenney and Quaternius prop packs in assets-src/ (CC0, see CREDITS.md).
//
//   node build-props.mjs            -> public/assets/props/<pack>.glb, manifest.json
//   node build-props.mjs q_fantasy  -> only the named packs (manifest keeps the others' entries)
//
// Each pack becomes ONE glb: one node per model (named by the source model), all sharing one material and one
// 256 px-wide atlas texture. World transforms are baked into the vertices (the originals are in native pack units, the game
// scales them per prop in src/render/propModels.ts), several mesh parts of one model are merged into one primitive,
// then the file is quantized and meshopt-compressed. Only models listed below are shipped.
//
// simplify: {model: share of triangles to keep} (meshoptimizer, borders locked), for heavy source models.
// Pack fields: dir, texture (one shared colour map) or atlas:true (stack the models' own 256 px colour maps and plain material
// colours into one atlas), models, composites (name -> [[model, scale, x, y, z, yaw]], parts may be any model of the folder; x and z
// are multiplied by `spread`), files (model name -> path under assets-src, for packs of loose files), center (put each source model's
// footprint centre at the origin and its lowest point on y = 0).
import fs from 'node:fs';
import crypto from 'node:crypto';
import {Document,NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {quantize,prune,dedup} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
import {SRC,ROOT} from './paths.mjs';
await MeshoptEncoder.ready;await MeshoptDecoder.ready;await MeshoptSimplifier.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const OUT=ROOT+'public/assets/props/';

const FOREST='kki_kaykit-forest/KayKit_Forest_Nature_Pack_1.0_FREE/';
const RES='kki_resource-bits/KayKit_ResourceBits_1.0_FREE/';
const PACKS={
  kk_dungeon:{
    simplify:{coin_stack_large:0.45,coin_stack_medium:0.5,chest_gold:0.5},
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
    // Landmark: a dragon's hoard.
    composites:{
      hoard:[['coin_stack_large',1.3,0,0,0,0.3],['coin_stack_large',1,0.55,0,0.25,1.2],['coin_stack_medium',1.2,-0.55,0,0.2,2.0],['coin_stack_large',0.9,0.2,0,-0.5,0.7],['coin_stack_medium',1.1,-0.35,0,-0.45,-0.4],['chest_gold',1.0,-0.05,0,0.55,3.1]],
    },
    spread:2.8,
  },
  kk_halloween:{
    simplify:{coffin_decorated:0.5,tree_dead_large_decorated:0.5,skull:0.3,ribcage:0.1,bone_A:0.4,bone_B:0.4,bone_C:0.4},
    simplifyErr:{ribcage:0.4,skull:0.2,bone_A:0.2,bone_B:0.2,bone_C:0.2},
    dir:SRC+'kk_kaykit_halloween_bits/gltf/',
    texture:SRC+'kk_kaykit_halloween_bits/textures/halloweenbits_texture.png',
    models:['coffin','coffin_decorated','gravestone','grave_A','grave_B','lantern_standing'],
    composites:{
      // Landmark (game units): a great dead tree with lanterns hanging from it
      fen_tree:[['tree_dead_large_decorated',1.25,0,0,0,0],['lantern_hanging',1.1,-1.0,3.3,0.5,0],['lantern_hanging',0.9,0.9,4.4,-0.2,1],['lantern_hanging',1.0,-0.4,5.2,0.6,2]],
      skull_heap:[['skull',1,-0.3,0,0.1,0.4],['skull',0.95,0.32,0,-0.12,-0.6],['skull',0.85,0.05,0,-0.42,2.6],['skull',0.9,0.02,0.62,-0.05,0.1],['bone_C',1,0.05,0.12,0.5,0.3],['bone_A',1,-0.5,0.12,-0.45,-0.9]],
      bone_scatter:[['ribcage',1,-0.3,0.4,0.1,0.5],['bone_C',1,0.35,0.14,-0.15,0.5],['bone_A',1,0.2,0.14,0.45,-0.3],['bone_B',1,-0.35,0.1,-0.45,1.2],['skull',0.6,0.5,0.0,0.3,0.8]],
    },
    spread:2.8,
  },
  kn_survival:{
    dir:SRC+'kenney_survival-kit/',
    texture:SRC+'kenney_survival-kit/Textures/colormap.png',
    models:['bedroll','campfire-pit','workbench-anvil'],
    composites:{
      // Landmark (game units): fire pit, stores and a sign (the tents and totem are procedural, see propsLandmarks.ts)
      war_tent:[['campfire-pit',7,1.6,0,-0.6,0],['barrel',3.2,2.5,0,-1.4,0],['box',3,2.9,0,-0.3,0.5],['bedroll',3.6,-0.4,0,2.2,1.4],['signpost',4,-2.6,0,-1.8,0.4]],
    },
    spread:1,
  },
  kn_graveyard:{
    dir:SRC+'kenney_graveyard-kit/',
    texture:SRC+'kenney_graveyard-kit/Textures/colormap.png',
    models:['urn-round','urn-square','altar-stone','pillar-obelisk'],
    composites:{
      mausoleum:[['crypt-large',1,0,0,0,0],['crypt-large-roof',1,0,1.0,0,0],['crypt-large-door',1,0,0,1.2,0],['pillar-small',1,-0.55,0,1.35,0],['pillar-small',1,0.55,0,1.35,0]],
      // Landmark (game units): a tall monolith on a stone base between four short pillars
      monolith:[['altar-stone',3.0,0,0,0,0],['pillar-obelisk',3.6,0,1.45,0,0.4],['pillar-small',2.6,-2.1,0,-1.5,0],['pillar-small',2.0,2.1,0,-1.3,0],['pillar-small',2.3,-2.0,0,1.7,0],['pillar-small',1.7,2.1,0,1.6,0]],
    },
    spread:1,
  },
  kn_castle:{
    simplify:{'siege-trebuchet':0.6},
    dir:SRC+'kenney_castle-kit/',
    texture:SRC+'kenney_castle-kit/Textures/colormap.png',
    models:['siege-catapult','siege-ballista','siege-trebuchet'],
    spread:1,
  },
  kn_town:{
    simplify:{'fountain-round-detail':0.5},
    dir:SRC+'kenney_fantasy-town-kit/',
    texture:SRC+'kenney_fantasy-town-kit/Textures/colormap.png',
    models:['fountain-round-detail','fountain-square'],
    spread:1,
  },
  kk_forest:{
    dir:SRC+FOREST+'Assets/gltf/',
    texture:SRC+FOREST+'Textures/forest_texture.png',
    models:[
      'Tree_1_A_Color1','Tree_2_A_Color1','Tree_3_A_Color1','Tree_4_A_Color1','Tree_Bare_1_A_Color1','Tree_Bare_2_A_Color1',
      'Bush_2_A_Color1','Bush_3_A_Color1','Bush_4_A_Color1',
      'Rock_1_K_Color1','Rock_3_R_Color1','Rock_3_A_Color1',
    ],
    composites:{
      // Landmark (game units): standing stones in a ring (the tree is procedural, see propsLandmarks.ts)
      stone_ring:[['Rock_1_K_Color1',0.62,0.74,0,2.39,0.00],['Rock_1_K_Color1',0.72,2.50,0,0.04,1.70],['Rock_1_K_Color1',0.82,0.81,0,-2.37,3.40],['Rock_1_K_Color1',0.62,-2.00,0,-1.50,5.10],['Rock_1_K_Color1',0.72,-2.04,0,1.44,6.80]],
      cairn:[['Rock_1_K_Color1',1,0,0,0,0.3],['Rock_3_R_Color1',0.55,0.8,0,0.5,1.2],['Rock_3_A_Color1',1.4,-0.7,0,0.3,2.0],['Rock_1_A_Color1',1.5,-0.2,0,-0.9,0.4],['Rock_1_A_Color1',1.1,0.6,0,-0.7,2.2]],
    },
    spread:1,
  },
  kk_resource:{
    simplify:{Iron_Bars_Stack_Large:0.2,Copper_Bars_Stack_Large:0.2,Iron_Bars_Stack_Medium:0.35,Gold_Bars_Stack_Small:0.5,Wood_Log_Stack:0.3,Wood_Planks_Stack_Medium:0.6},
    dir:SRC+RES+'Assets/gltf/',
    texture:SRC+RES+'Textures/resource_bits_texture.png',
    models:['Iron_Bars_Stack_Large','Iron_Bars_Stack_Medium','Copper_Bars_Stack_Large','Gold_Bars_Stack_Small','Pallet_Wood_Covered_A','Pallet_Wood_Covered_B','Wood_Planks_Stack_Medium','Wood_Planks_Stack_Small','Wood_Log_Stack'],
    spread:1,
  },
  // atlas:true packs: the models carry their own 256 px colour maps and plain material colours; they are stacked into one atlas.
  q_fantasy:{
    simplify:{Bookcase_2:0.17,Cabinet:0.2,WeaponStand:0.4,Cauldron:0.4,Cage_Small:0.2,Workbench:0.5,Barrel_Holder:0.3,Table_Large:0.5,Vase_2:0.5,Vase_4:0.5,Anvil_Log:0.35,Chain_Coil:0.12,CandleStick_Triple:0.3,BookStand:0.4,Book_Stack_2:0.5},
    simplifyErr:{Bookcase_2:0.3,Cabinet:0.3},
    // medium-tier low-detail copies (propModels.ts, `med` variants)
    lods:{Bookcase_2_lo:['Bookcase_2',0.07,1.0,false]},
    dir:SRC+'quaternius_megakits/q_fantasy_props/',
    atlas:true,
    models:['Bookcase_2','Cabinet','WeaponStand','Cauldron','Cage_Small','Workbench','Book_Stack_1','Book_Stack_2','BookGroup_Small_1','BookGroup_Small_2','BookGroup_Small_3','Table_Large','Vase_2','Vase_4','Barrel_Holder','Bookcase_2_lo'],
    composites:{
      // Landmark (game units): the stores round the foundry's furnace (the furnace itself is procedural, see propsLandmarks.ts)
      foundry_works:[['Anvil_Log',1.5,-1.7,0,1.5,0.6],['Barrel_Holder',1.2,2.0,0,-1.2,0.2],['Chain_Coil',1.6,0.6,0,2.3,0.3],['Workbench',1.0,2.0,0,1.3,1.4]],
      // Landmark (game units): a ring of tall bookcases round a reading stand, open toward the camera
      rotunda:[['Bookcase_2',1.15,2.24,0,0.54,-1.8062],['Bookcase_2',1.15,1.96,0,-1.20,-1.0208],['Bookcase_2',1.15,0.54,0,-2.24,-0.2354],['Bookcase_2',1.15,-1.20,0,-1.96,0.5500],['Bookcase_2',1.15,-2.24,0,-0.54,1.3354],['Bookcase_2',1.15,-1.96,0,1.20,2.1208],['Bookcase_2',1.15,-0.54,0,2.24,2.9062],['BookStand',1.6,0,0,0,3.1416],['Book_Stack_1',1.6,0.9,0,0.4,0.5],['Book_Stack_2',1.6,-0.8,0,0.5,2.2]],
      cauldron_fire:[['Cauldron',1.9,0,0,0,0],['Chain_Coil',1.2,0.1,0,0.95,0.3],['Chain_Coil',1.0,-0.8,0,-0.5,1.4],['CandleStick_Triple',2.0,0.9,0,-0.5,0],['Cage_Small',1.0,-0.95,0,0.5,0.6]],
    },
    spread:1,
  },
  pp_qd:{
    simplify:{sword_mount:0.25,horse:0.5,pedestal2:0.4,column:0.5,column2:0.6,bricks:0.5},
    flat:{horse:[214,208,192],bricks:[158,154,140],column:[186,182,166],column2:[186,182,166]},
    dir:SRC,
    atlas:true,
    center:true,
    models:['sword_mount'],
    files:{sword_mount:'pp_qd_sword_mount/qd_sword_mount',horse:'pp_qd_horse_statue/qd_horse_statue',pedestal2:'pp_qd_pedestal2/qd_pedestal2',pedestal:'pp_qd_pedestal/qd_pedestal',column:'pp_qd_column/qd_column',column2:'pp_qd_column2/qd_column2',bricks:'pp_qd_bricks/qd_bricks'},
    composites:{
      // Landmark (game units): a pale horse on a stepped plinth between two broken columns
      statue_plinth:[['bricks',2.3,0,0,0,0],['pedestal2',0.62,0,1.0,0,0],['horse',0.52,0,2.4,0,0],['column',0.5,-2.2,0,0.3,0],['column2',0.4,2.2,0,-0.7,1]],
    },
    spread:1,
  },
};

const find=(dir,name,pack)=>{
  if(pack?.files?.[name])return SRC+pack.files[name]+'.glb';
  return [`${dir}${name}.gltf.glb`,`${dir}${name}.glb`,`${dir}${name}.gltf`].find(p=>fs.existsSync(p));
};
const srgb=c=>Math.round(255*(c<=0.0031308?12.92*c:1.055*Math.pow(c,1/2.4)-0.055));

async function buildPack(id,pack){
  const SPREAD=pack.spread??1;
  const doc=new Document();
  const buf=doc.createBuffer();
  const scene=doc.createScene(id);
  const names=[],trisOf={};
  const cache={};
  // atlas bookkeeping: materials seen (textures by hash, plain colours)
  const texImgs=[],texIdx=new Map(),colList=[],colIdx=new Map();
  const matOf=prim=>{
    const m=prim.getMaterial();const t=m?.getBaseColorTexture();
    if(t){const img=t.getImage(),h=crypto.createHash('md5').update(img).digest('hex');if(!texIdx.has(h)){texIdx.set(h,texImgs.length);texImgs.push(img);}return {t:texIdx.get(h)};}
    const c=(m?.getBaseColorFactor()??[0.8,0.8,0.8,1]).slice(0,3).map(srgb);const k=c.join(',');
    if(!colIdx.has(k)){colIdx.set(k,colList.length);colList.push(c);}
    return {c:colIdx.get(k)};
  };
  const geo=async name=>{
    if(cache[name])return cache[name];
    const lod=pack.lods?.[name];   // low-detail copy of another model: [source, share of triangles, error, lock borders]
    const file=find(pack.dir,lod?lod[0]:name,pack);
    if(!file)throw new Error(`${id}: missing source model ${name}`);
    const src=await io.read(file);
    const pos=[],nor=[],uv=[],idx=[],mk=[];
    for(const n of src.getRoot().listNodes()){
      const mesh=n.getMesh();if(!mesh)continue;
      const M=n.getWorldMatrix();
      // normal matrix = inverse transpose of the upper 3x3; props use uniform scales, so the 3x3 itself is enough (renormalised)
      for(const prim of mesh.listPrimitives()){
        const P=prim.getAttribute('POSITION'),N=prim.getAttribute('NORMAL'),T=prim.getAttribute('TEXCOORD_0');
        if(!P)throw new Error(`${name}: needs POSITION`);
        if(!T&&!pack.atlas)throw new Error(`${name}: needs TEXCOORD_0`);
        const mat=pack.atlas?matOf(prim):null;
        const base=pos.length/3,v=[0,0,0];
        for(let i=0;i<P.getCount();i++){
          P.getElement(i,v);
          pos.push(M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13],M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]);
          if(N){N.getElement(i,v);const x=M[0]*v[0]+M[4]*v[1]+M[8]*v[2],y=M[1]*v[0]+M[5]*v[1]+M[9]*v[2],z=M[2]*v[0]+M[6]*v[1]+M[10]*v[2],l=Math.hypot(x,y,z)||1;nor.push(x/l,y/l,z/l);}else nor.push(0,1,0);
          if(T){T.getElement(i,v);uv.push(v[0],v[1]);}else uv.push(0.5,0.5);
          mk.push(mat);
        }
        const I=prim.getIndices();
        if(I)for(let i=0;i<I.getCount();i++)idx.push(base+I.getScalar(i));else for(let i=0;i<P.getCount();i++)idx.push(base+i);
      }
    }
    if(pack.flat?.[name]){
      // one plain colour for the whole model (a dark atlas turned into pale stone)
      const c=pack.flat[name],k=c.join(',');
      if(!colIdx.has(k)){colIdx.set(k,colList.length);colList.push(c);}
      for(let i=0;i<mk.length;i++)mk[i]={c:colIdx.get(k)};
    }
    if(pack.atlas){
      // Tiling UVs (outside 0..1): move each triangle by whole texture repeats into 0..1 (its vertices are duplicated when
      // they differ), instead of clamping every vertex to the edge of the texture, which smears the edge pixels over the model.
      const ni=[];
      for(let t=0;t<idx.length;t+=3){
        const tri=[idx[t],idx[t+1],idx[t+2]];
        if(!tri.every(i=>mk[i].t!==undefined)){ni.push(...tri);continue;}
        const us=tri.map(i=>uv[i*2]),vs=tri.map(i=>uv[i*2+1]);
        const cu=Math.floor((us[0]+us[1]+us[2])/3),cv=Math.floor((vs[0]+vs[1]+vs[2])/3);
        if(!cu&&!cv){ni.push(...tri);continue;}
        for(const i of tri){const n=pos.length/3;pos.push(pos[i*3],pos[i*3+1],pos[i*3+2]);nor.push(nor[i*3],nor[i*3+1],nor[i*3+2]);uv.push(uv[i*2]-cu,uv[i*2+1]-cv);mk.push(mk[i]);ni.push(n);}
      }
      idx.length=0;for(const i of ni)idx.push(i);
    }
    const ratio=lod?lod[1]:pack.simplify?.[name];
    if(ratio&&idx.length>60){
      // keep that share of the triangles (vertices stay, so UVs and normals are untouched; unwelded seams are locked)
      const target=Math.max(36,Math.floor(idx.length*ratio/3)*3);
      const [out]=MeshoptSimplifier.simplify(new Uint32Array(idx),new Float32Array(pos),3,target,lod?lod[2]:pack.simplifyErr?.[name]??0.08,lod&&!lod[3]?[]:['LockBorder']);
      console.log(`  simplify ${id}/${name}: ${idx.length/3} -> ${out.length/3} tris`);
      idx.length=0;for(const i of out)idx.push(i);
      // drop the vertices no triangle uses any more
      const map=new Int32Array(pos.length/3).fill(-1);let n=0;const np=[],nn=[],nu=[],nm=[];
      for(let k=0;k<idx.length;k++){const v=idx[k];if(map[v]<0){map[v]=n++;np.push(pos[v*3],pos[v*3+1],pos[v*3+2]);nn.push(nor[v*3],nor[v*3+1],nor[v*3+2]);nu.push(uv[v*2],uv[v*2+1]);nm.push(mk[v]);}idx[k]=map[v];}
      pos.length=0;nor.length=0;uv.length=0;mk.length=0;
      for(const x of np)pos.push(x);for(const x of nn)nor.push(x);for(const x of nu)uv.push(x);for(const x of nm)mk.push(x);
    }
    if(pack.center){
      let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9,y0=1e9;
      for(let i=0;i<pos.length;i+=3){x0=Math.min(x0,pos[i]);x1=Math.max(x1,pos[i]);y0=Math.min(y0,pos[i+1]);z0=Math.min(z0,pos[i+2]);z1=Math.max(z1,pos[i+2]);}
      for(let i=0;i<pos.length;i+=3){pos[i]-=(x0+x1)/2;pos[i+1]-=y0;pos[i+2]-=(z0+z1)/2;}
    }
    return cache[name]={pos,nor,uv,idx,mk};
  };
  const entries=[...pack.models.map(m=>[m,[[m,1,0,0,0,0]]]),...Object.entries(pack.composites??{})];
  // load every source model first (the atlas needs to know all textures and colours before UVs are remapped)
  for(const [,parts] of entries)for(const [m] of parts)await geo(m);
  let atlas=null;
  if(pack.atlas){
    const TS=256,CS=16,y0=texImgs.length*TS,rows=Math.ceil(colList.length/16),H=y0+rows*CS;
    const layers=[];
    for(let k=0;k<texImgs.length;k++)layers.push({input:await sharp(Buffer.from(texImgs[k])).resize(TS,TS,{kernel:'nearest',fit:'fill'}).removeAlpha().png().toBuffer(),left:0,top:k*TS});
    for(let c=0;c<colList.length;c++){
      const [r,g,b]=colList[c];
      layers.push({input:{create:{width:CS,height:CS,channels:3,background:{r,g,b}}},left:(c%16)*CS,top:y0+Math.floor(c/16)*CS});
    }
    const png=await sharp({create:{width:TS,height:H,channels:3,background:{r:128,g:128,b:128}}}).composite(layers).png({palette:true,colors:256,compressionLevel:9,dither:0}).toBuffer();
    atlas={png,H,y0,TS,CS};
  } else atlas={png:await sharp(pack.texture).resize(256,256,{kernel:'nearest'}).png({palette:true,colors:128,compressionLevel:9}).toBuffer()};
  const tex=doc.createTexture(id).setImage(new Uint8Array(atlas.png)).setMimeType('image/png');
  const mat=doc.createMaterial(id).setBaseColorTexture(tex).setRoughnessFactor(1).setMetallicFactor(0).setDoubleSided(!!pack.doubleSided);
  const remap=(g,i)=>{
    if(!pack.atlas)return [g.uv[i*2],g.uv[i*2+1]];
    const mk=g.mk[i];let u=g.uv[i*2],v=g.uv[i*2+1];
    if(mk.t!==undefined){
      if(u<-0.01||u>1.01||v<-0.01||v>1.01)g.bad=(g.bad??0)+1;
      return [Math.min(1,Math.max(0,u)),(mk.t*atlas.TS+Math.min(1,Math.max(0,v))*atlas.TS)/atlas.H];
    }
    return [((mk.c%16)+0.5)*atlas.CS/atlas.TS,(atlas.y0+(Math.floor(mk.c/16)+0.5)*atlas.CS)/atlas.H];
  };
  for(const [name,parts] of entries){
    const pos=[],nor=[],uv=[],idx=[];
    for(const [m,s,tx,ty,tz,yaw] of parts){
      const g=await geo(m),base=pos.length/3,c=Math.cos(yaw),sn=Math.sin(yaw);
      for(let i=0;i<g.pos.length/3;i++){const x=g.pos[i*3]*s,y=g.pos[i*3+1]*s,z=g.pos[i*3+2]*s;pos.push(x*c+z*sn+tx*SPREAD,y+ty,-x*sn+z*c+tz*SPREAD);const nx=g.nor[i*3],nz=g.nor[i*3+2];nor.push(nx*c+nz*sn,g.nor[i*3+1],-nx*sn+nz*c);uv.push(...remap(g,i));}
      for(const i of g.idx)idx.push(base+i);
    }
    if(!pos.length)throw new Error(`${name}: no geometry`);
    const acc=(type,arr,Ctor)=>doc.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buf);
    const prim=doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION',acc('VEC3',pos,Float32Array)).setAttribute('NORMAL',acc('VEC3',nor,Float32Array)).setAttribute('TEXCOORD_0',acc('VEC2',uv,Float32Array))
      .setIndices(acc('SCALAR',idx,idx.length>65535?Uint32Array:Uint16Array));
    const node=doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
    scene.addChild(node);names.push(name);trisOf[name]=idx.length/3;
  }
  for(const [k,g] of Object.entries(cache))if(g.bad)console.warn(`${id}: ${k}: ${g.bad} vertices with UVs outside 0..1 (clamped into the atlas)`);
  await doc.transform(prune(),dedup(),quantize({quantizePosition:14,quantizeTexcoord:12,quantizeNormal:10}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.FILTER});
  fs.mkdirSync(OUT,{recursive:true});
  const out=OUT+id+'.glb';
  await io.write(out,doc);
  const bytes=fs.statSync(out).size;
  let tris=0;for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives())tris+=p.getIndices().getCount()/3;
  console.log(id,(bytes/1024).toFixed(0)+'KB',names.length,'models',Math.round(tris),'tris','atlas',atlas.H?`256x${atlas.H}`:'256x256',(atlas.png.length/1024).toFixed(0)+'KB png');
  return {url:`assets/props/${id}.glb`,bytes,models:names,tris:trisOf};
}

const only=process.argv.slice(2);
const mf=OUT+'manifest.json';
const manifest={packs:{}};
try{if(only.length)manifest.packs=JSON.parse(fs.readFileSync(mf,'utf8')).packs;}catch{}
for(const [id,pack] of Object.entries(PACKS)){if(only.length&&!only.includes(id))continue;manifest.packs[id]=await buildPack(id,pack);}
fs.writeFileSync(mf,JSON.stringify(manifest,null,2)+'\n');
console.log('total',(Object.values(manifest.packs).reduce((a,p)=>a+p.bytes,0)/1024).toFixed(0)+'KB');
