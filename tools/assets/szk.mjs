// Prints the native size of source models: node szk.mjs <folder under assets-src> <name...>
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import fs from 'node:fs';
import {SRC} from './paths.mjs';
const [dir,...names]=process.argv.slice(2);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
for(const n of names){
  const base=SRC+dir+'/'+n;const doc=await io.read(['.glb','.gltf.glb','.gltf'].map(e=>base+e).find(p=>fs.existsSync(p)));
  const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];let tris=0;
  for(const nd of doc.getRoot().listNodes()){
    const m=nd.getMesh();if(!m)continue;
    const W=nd.getWorldMatrix();
    for(const p of m.listPrimitives()){
      const a=p.getAttribute('POSITION');tris+=a.getCount()/3;
      const v=[0,0,0];
      for(let i=0;i<a.getCount();i++){a.getElement(i,v);for(let k=0;k<3;k++){const x=W[k]*v[0]+W[4+k]*v[1]+W[8+k]*v[2]+W[12+k];mn[k]=Math.min(mn[k],x);mx[k]=Math.max(mx[k],x);}}
    }
  }
  console.log(n.padEnd(22),mx.map((v,i)=>(v-mn[i]).toFixed(2)).join('x'),'min',mn.map(v=>v.toFixed(2)).join(','),'tris~',Math.round(tris));
}
