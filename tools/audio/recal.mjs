// Re-derives src/audio/calibration.ts CAL from tools/audio/sfx-report.mjs output so every recipe's peak lands on its peakDb.
// usage: node tools/audio/sfx-report.mjs > report.txt && node tools/audio/recal.mjs report.txt   (prints the new CAL block; add --write to patch the file)
import fs from 'node:fs';
const [file, flag] = process.argv.slice(2);
const json = fs.readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('JSON '));
const rows = JSON.parse(json.slice(5));
const out = {};
for (const r of rows) {
  const err = r.targetPk - r.peakDb;
  out[r.id] = +(r.cal * 10 ** (err / 20)).toFixed(3);
}
const block = 'export const CAL: Partial<Record<SfxId, number>> = {\n' + Object.entries(out).map(([k, v]) => `  ${k}: ${v},`).join('\n') + '\n};';
const maxErr = Math.max(...rows.map((r) => Math.abs(r.targetPk - r.peakDb)));
console.error(`max |target - peak| = ${maxErr.toFixed(2)} dB`);
if (flag === '--write') {
  const p = new URL('../../src/audio/calibration.ts', import.meta.url);
  const s = fs.readFileSync(p, 'utf8');
  const a = s.indexOf('export const CAL');
  const b = s.indexOf('};', a) + 2;
  fs.writeFileSync(p, s.slice(0, a) + block + s.slice(b));
  console.error('calibration.ts updated');
} else console.log(block);
