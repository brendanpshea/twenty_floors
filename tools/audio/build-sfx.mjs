// Builds public/assets/sfx/*.ogg from assets-src/sfx (git-ignored, see assets-src/INCOMING.md) per src/audio/sfxSamples.json.
// Each clip: leading silence trimmed, cut to `max` seconds, 2 ms fade in, fade out over the last 40 ms (or 15 % of the clip),
// mono, peak-normalised to -1 dBFS, opus 56 kbps in ogg. Needs ffmpeg. usage: node tools/audio/build-sfx.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const table = JSON.parse(fs.readFileSync(path.join(root, 'src/audio/sfxSamples.json'), 'utf8'));
const outDir = path.join(root, 'public/assets/sfx');
fs.mkdirSync(outDir, { recursive: true });
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

let total = 0;
const report = [];
for (const [group, ids] of Object.entries(table)) {
  if (group.startsWith('_')) continue;
  for (const [id, e] of Object.entries(ids)) {
    for (const f of e.files) {
      const src = path.join(root, 'assets-src/sfx', f.src);
      const out = path.join(outDir, f.out + '.ogg');
      // pass 1: trim + cut, measure peak
      const trim = `silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,atrim=0:${f.max},asetpts=PTS-STARTPTS`;
      const probe = ff(['-i', src, '-ac', '1', '-af', `${trim},volumedetect`, '-f', 'null', '-']);
      const m = /max_volume: (-?[\d.]+) dB/.exec(probe);
      const peak = m ? Number(m[1]) : 0;
      const tm = [...probe.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();
      const dur = Math.min(f.max, tm ? Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3]) : f.max);
      const fo = Math.max(0.02, Math.min(0.12, dur * 0.2));
      const af = `${trim},volume=${(-1 - peak).toFixed(2)}dB,afade=t=in:d=0.002,afade=t=out:st=${Math.max(0, dur - fo).toFixed(3)}:d=${fo.toFixed(3)}`;
      ff(['-i', src, '-ac', '1', '-ar', '48000', '-af', af, '-c:a', 'libopus', '-b:a', '56k', '-application', 'audio', out]);
      const size = fs.statSync(out).size;
      total += size;
      report.push(`${group}/${id}\t${f.out}.ogg\t${dur.toFixed(2)}s\t${size} B`);
    }
  }
}
console.log(report.join('\n'));
console.log(`total ${total} B (${(total / 1024).toFixed(1)} KB), ${report.length} files`);
