#!/usr/bin/env node
/* Render the same settings with the current resonance table and a candidate table, for listening (#116).
   Nothing here changes the engine: the candidate is passed as the bank's mode profile, the same hook
   the engine already uses for imported WAVs. Output WAVs stay local; do not commit them.

   Usage:
     node tools/compare-modes.cjs <Kinoko-Studio.html> <PlatePCM.bin (CWB2)> <candidate.json> <out-dir> */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {fitModes, readWav, FIT} = require('./fit-modes.cjs');

const [htmlFile, bankFile, candidateFile, outDir] = process.argv.slice(2);
if (!outDir) { console.error('usage: node tools/compare-modes.cjs <Kinoko-Studio.html> <PlatePCM.bin> <candidate.json> <out-dir>'); process.exit(2); }
const html = fs.readFileSync(htmlFile, 'utf8');
const source = html.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const {engines, version, util} = new Function(source + '\nreturn {engines:kinokoEngines,version:kinokoDefaultEngineVersion,util:typeof kinokoUtil==="undefined"?null:kinokoUtil};')();
const engine = engines[version];
const pack = (audio, bits) => util ? util.pack(audio, engine.RATE, bits) : engine.pack(audio, bits);
const candidate = JSON.parse(fs.readFileSync(candidateFile, 'utf8'));
const bankBytes = fs.readFileSync(bankFile);
if (bankBytes.toString('ascii', 0, 4) !== 'CWB2') throw Error('expected a CWB2 bank from tools/prepare-vcsl.py');

const current = engine.loadPlate(bankBytes);
const next = engine.loadPlate(bankBytes);
next.profile = candidate.modes.map(m => m.slice());
if (!current.profile) throw Error('this engine does not give the bank a profile; cannot compare');

// Measurement: how far each table's modes sit from the recording's own partials (cents).
const roll = bankBytes.subarray(8, 8 + bankBytes.readUInt32LE(4));
let partials;
for (let count = 200; !partials; count -= 10) {
  try { partials = fitModes(readWav(roll), {...FIT, count, perThird: 99}).map(x => x.mode[0]); } catch (e) { if (count <= 30) throw e; }
}
const cents = table => table.map(([hz]) => Math.min(...partials.map(p => Math.abs(1200 * Math.log2(hz / p)))));
const summary = label => table => { const c = cents(table).sort((a, b) => a - b); return `${label}: median ${c[c.length >> 1].toFixed(1)} cents, max ${c.at(-1).toFixed(1)} cents from the nearest decaying partial (${partials.length} found)`; };
console.log(summary('current')(current.profile));
console.log(summary('candidate')(next.profile) + ' (0 by construction: the candidate is made from these partials)');

const cases = [
  ['default-roll', {}],
  ['long-tail', {decay: 2, sampleTail: 1}],
  ['single-strike', {beats: 0, singleVelocity: 82}],
  ['final-accent', {sfz: 1, accentTail: 1}],
  ['slow-diminuendo', {bpm: 95, speedStart: 21, speedEnd: 9, strengthStart: 112, strengthEnd: 24, strengthAt: 5}],
];
fs.mkdirSync(outDir, {recursive: true});
const tag = path.basename(candidateFile).replace(/\.json$/, '');
const rms = audio => { let s = 0, n = 0; for (const ch of audio) for (const v of ch) { s += v * v; n++; } return Math.sqrt(s / n); };
const db = v => 20 * Math.log10(v);
const report = [];
for (const [name, patch] of cases) {
  const p = {...engine.defaults, ...patch};
  const a = engine.auditionRenderer()(current, p, current.accent ?? current[2]).audio;
  const b = engine.auditionRenderer()(next, p, next.accent ?? next[2]).audio;
  // A louder version tends to win a listening test, so B is written at A's overall level.
  // The raw level gap is reported: calibrating it is part of putting the table into the engine.
  const gap = db(rms(b) / rms(a)), gain = rms(a) / rms(b);
  fs.writeFileSync(path.join(outDir, `${name}.A-current.wav`), pack(a, 24));
  fs.writeFileSync(path.join(outDir, `${name}.B-${tag}.level-matched.wav`), pack(b.map(ch => ch.map(v => v * gain)), 24));
  report.push(`${name}: B is ${gap >= 0 ? '+' : ''}${gap.toFixed(1)} dB before level matching`);
}
fs.writeFileSync(path.join(outDir, 'README.txt'), [summary('current')(current.profile), summary('candidate')(next.profile), ...report, ''].join('\n'));
console.log(report.join('\n'));
console.log(`wrote ${cases.length * 2} WAVs (engine ${version}) to ${outDir}`);
