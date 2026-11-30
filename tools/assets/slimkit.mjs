// usage: node slimkit.mjs <src dir of .gltf> <out dir> [maxTexture=512]
// Packs each .gltf (with external .bin/.png) into one .glb with only the base-colour
// texture kept and resized, normal/ORM/emissive maps dropped, unused data pruned.
// For triaging large PBR kits (Quaternius MegaKits) into game-sized candidates.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
const [src, out, max = '512'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
fs.mkdirSync(out, { recursive: true });
let total = 0, n = 0;
for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.gltf'))) {
  const doc = await io.read(path.join(src, f));
  for (const m of doc.getRoot().listMaterials()) {
    m.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null);
    m.setMetallicFactor(0).setRoughnessFactor(1);
  }
  await doc.transform(prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', quality: 85, resize: [+max, +max] }));
  const o = path.join(out, f.replace(/\.gltf$/, '.glb'));
  await io.write(o, doc);
  total += fs.statSync(o).size; n++;
}
console.log(`${n} models, ${(total / 1e6).toFixed(1)} MB -> ${out}`);
