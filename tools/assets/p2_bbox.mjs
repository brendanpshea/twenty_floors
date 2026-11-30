// node p2_bbox.mjs <pack> [node...]  : bbox (native units) of the shipped pack nodes
import fs from 'node:fs';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {ROOT} from './paths.mjs';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [pack,...want]=process.argv.slice(2);
const doc=await io.read(ROOT+'public/assets/props/'+pack+'.glb');
for(const n of doc.getRoot().listNodes()){
  if(want.length&&!want.includes(n.getName()))continue;
  const m=n.getMesh();if(!m)continue;
  const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];let tris=0;
  for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION');tris+=p.getIndices().getCount()/3;const v=[0,0,0],W=n.getWorldMatrix();for(let i=0;i<a.getCount();i++){a.getElement(i,v);for(let k=0;k<3;k++){const x=W[k]*v[0]+W[4+k]*v[1]+W[8+k]*v[2]+W[12+k];mn[k]=Math.min(mn[k],x);mx[k]=Math.max(mx[k],x);}}}
  console.log(pack.padEnd(12),n.getName().padEnd(26),'size',mx.map((v,i)=>(v-mn[i]).toFixed(2)).join(' x '),'| y',mn[1].toFixed(2),mx[1].toFixed(2),'tris',tris);
}
