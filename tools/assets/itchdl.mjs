// usage: node itchdl.mjs <user> <game> <outdir> <substring-of-file-name>
// Downloads a FREE itch.io upload by driving the real download page in headless Edge
// (the "No thanks, just take me to the downloads" path) and capturing the signed file URL.
// Check the asset's licence on its page before using what this fetches.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const [user, game, out, want = ''] = process.argv.slice(2);
const base = `https://${user}.itch.io/${game}`;
const b = await puppeteer.launch({ executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await b.newPage();
await p.goto(base, { waitUntil: 'networkidle2' });
const token = await p.evaluate(() => document.querySelector('meta[name="csrf_token"]')?.getAttribute('value'));
const r = await p.evaluate(async (base, t) => {
  const res = await fetch(base + '/download_url', { method: 'POST', body: new URLSearchParams({ csrf_token: t }), credentials: 'include' });
  return res.json();
}, base, token);
if (!r.url) { console.log('no download page', r); await b.close(); process.exit(1); }
await p.goto(r.url, { waitUntil: 'networkidle2' });
const ups = await p.evaluate(() => [...document.querySelectorAll('.upload')].map((u) => ({ id: u.querySelector('[data-upload_id]')?.getAttribute('data-upload_id'), name: u.querySelector('.name')?.getAttribute('title') })).filter((u) => u.id));
console.log('uploads:', ups.map((u) => u.name).join(' ; '));
fs.mkdirSync(out, { recursive: true });
for (const u of ups.filter((u) => u.name.includes(want))) {
  const url = await p.evaluate(async (base, id, t) => {
    const res = await fetch(`${base}/file/${id}?source=game_download&after_download_lightbox=1&as_props=1`, { method: 'POST', body: new URLSearchParams({ csrf_token: t }), credentials: 'include' });
    return (await res.json()).url;
  }, base, u.id, token);
  if (!url) { console.log('no file url', u.name); continue; }
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const buf = Buffer.from(await res.arrayBuffer());
  const file = out + '/' + u.name.replace(/[^\w.-]+/g, '_');
  fs.writeFileSync(file, buf);
  console.log(u.name, res.status, buf.length);
}
await b.close();
