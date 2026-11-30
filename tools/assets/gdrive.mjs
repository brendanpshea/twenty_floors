// usage: node gdrive.mjs <public folder id> <out dir> [subfolder names to enter, comma list; default glTF,Textures]
// Downloads files from a PUBLIC Google Drive folder (as linked from quaternius.com pack pages).
// Top-level files are always taken; only the named subfolders are entered (recursively).
import fs from 'node:fs';
import path from 'node:path';
const [root, out, want = 'glTF,gltf,GLTF,Textures,textures'] = process.argv.slice(2);
const enter = new Set(want.split(','));
const H = { 'User-Agent': 'Mozilla/5.0' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function list(id) {
  const h = await (await fetch('https://drive.google.com/embeddedfolderview?id=' + id, { headers: H })).text();
  const items = [];
  for (const m of h.matchAll(/href="https:\/\/drive\.google\.com\/(drive\/folders|file\/d)\/([A-Za-z0-9_-]+)[^"]*"[\s\S]*?flip-entry-title">([^<]*)/g)) {
    items.push({ folder: m[1] === 'drive/folders', id: m[2], name: m[3].replace(/&amp;/g, '&').replace(/&#39;/g, "'") });
  }
  return items;
}
async function walk(id, dir, depth) {
  fs.mkdirSync(dir, { recursive: true });
  for (const it of await list(id)) {
    const p = path.join(dir, it.name.replace(/[<>:"|?*]/g, '_'));
    if (it.folder) { if (depth > 0 || enter.has(it.name)) await walk(it.id, p, depth + (enter.has(it.name) ? 1 : 0)); continue; }
    if (fs.existsSync(p)) continue;
    const r = await fetch(`https://drive.usercontent.google.com/download?id=${it.id}&export=download&confirm=t`, { headers: H });
    const b = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(p, b);
    console.log(r.status, b.length, p);
    await sleep(200);
  }
}
await walk(root, out, 0);
