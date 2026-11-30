// Prints the highest vertices of a model (native units), to place flame glows by hand: node tips.mjs <pack> <model> [n]
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {ROOT} from './paths.mjs';
await MeshoptDecoder.ready;
const [pack,name,n='12']=process.argv.slice(2);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(ROOT+`public/assets/props/${pack}.glb`);
const node=doc.getRoot().listNodes().find(x=>x.getName()===name);
const P=node.getMesh().listPrimitives()[0].getAttribute('POSITION');
const pts=[];const v=[0,0,0];for(let i=0;i<P.getCount();i++){P.getElement(i,v);pts.push([...v]);}
pts.sort((a,b)=>b[1]-a[1]);
console.log(pts.slice(0,+n).map(p=>p.map(x=>x.toFixed(2)).join(' ')).join('\n'));
