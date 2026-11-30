// Fetch Mutopia Project MIDI (+ LilyPond source) for whole composer catalogues, keeping only pieces
// whose piece-info licence is Public Domain or CC-BY (no share-alike), and (optionally) only a given instrument.
//
// usage: node tools/music/mutopia_fetch.mjs <out dir> <instrument substring or ""> <ComposerId> [ComposerId ...]
//   ComposerId as Mutopia uses it, e.g. ChopinFF LisztF SchumannR GriegE BeethovenLv SchubertF.
// Writes <out>/<composer>/<file>.mid (+ .ly / -lys.zip) and appends one TSV row per piece to <out>/index.tsv:
//   composer, id, title, opus, instrument, licence (exact wording from the table), piece-info URL, files.
import fs from 'node:fs';
import path from 'node:path';

const [out, instrument, ...composers] = process.argv.slice(2);
const H = { 'User-Agent': 'Mozilla/5.0 (asset-fetch for an open-source game)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OK = /^(Public Domain|Creative Commons Attribution \d(\.\d)?)$/;
fs.mkdirSync(out, { recursive: true });
const indexFile = path.join(out, 'index.tsv');
if (!fs.existsSync(indexFile)) fs.writeFileSync(indexFile, 'composer\tid\ttitle\topus\tinstrument\tlicence\turl\tfiles\n');
const seenIds = new Set(fs.readFileSync(indexFile, 'utf8').split('\n').slice(1).map((l) => l.split('\t')[1]));

for (const c of composers) {
  let start = 0, kept = 0, skipped = 0;
  const seen = new Set();
  for (;;) {
    const h = await (await fetch(`https://www.mutopiaproject.org/cgibin/make-table.cgi?Composer=${c}&startat=${start}`, { headers: H })).text();
    const blocks = h.split(/<table[^>]*result/).slice(1);
    let n = 0;
    for (const b of blocks) {
      const id = (b.match(/piece-info\.cgi\?id=(\d+)/) || [])[1];
      if (!id || seen.has(id)) continue;
      seen.add(id); n++;
      const t = b.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      const lic = (t.match(/Public Domain|Creative Commons [A-Za-z-]+ [0-9.]+/) || ['?'])[0];
      const title = (t.match(/^>?\s*(.*?) by [A-Z]/) || [, t.slice(0, 60)])[1].trim();
      const instr = (t.match(/\bfor ([^0-9]+?) (?:\d{4}|ca\.|Baroque|Classical|Romantic|Modern|Renaissance)/) || [, ''])[1].trim();
      const opus = (t.match(/\b(Op\.? ?[\w.,\- ]+?|BWV \d+\w*|S\. ?\d+|D ?\d+|KV ?\d+)\s/) || [, ''])[1];
      if (!OK.test(lic) || (instrument && !instr.toLowerCase().includes(instrument.toLowerCase()))) { skipped++; continue; }
      if (seenIds.has(id)) continue;
      const links = [...b.matchAll(/href="(https:\/\/www\.mutopiaproject\.org\/ftp\/[^"]+\.(?:mid|ly|zip))"/g)].map((m) => m[1]).filter((u) => !/-pdf|-ps|\.ps|a4|let/i.test(u) || /\.mid$|\.ly$|lys\.zip$/.test(u));
      const mids = links.filter((u) => /\.mid$/.test(u) || /mids\.zip$/.test(u));
      if (!mids.length) { skipped++; continue; }
      const dir = path.join(out, c);
      fs.mkdirSync(dir, { recursive: true });
      const files = [];
      for (const u of links.filter((u) => /\.mid$|mids\.zip$|\.ly$|lys\.zip$/.test(u))) {
        const r = await fetch(u, { headers: H });
        if (r.status !== 200) continue;
        const f = path.join(dir, path.basename(u));
        fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
        files.push(path.basename(u));
        await sleep(150);
      }
      fs.appendFileSync(indexFile, [c, id, title, opus, instr, lic, `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${id}`, files.join(' ')].join('\t') + '\n');
      kept++;
    }
    if (n === 0) break;
    start += 10;
    await sleep(300);
  }
  console.log(`${c}: kept ${kept}, skipped ${skipped}`);
}
