/* Accuracy and determinism of tools/fit-modes.cjs on a synthetic hit with known partials (#116).
   No recordings: the signal is generated here from fixed values and a seeded noise source. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {FIT, readWav, fitModes, table, compare} = require('./fit-modes.cjs');

const rate = 44100, seconds = 4.5, n = Math.round(rate * seconds);
let seed = 12345;
const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };

// 40 partials over the band, irregularly spaced like a cymbal, with known decay and level.
const truth = Array.from({length: 40}, (_, i) => {
  const hz = 400 * Math.pow(5400 / 400, (i + 0.5 * ((i * 7) % 5) / 5) / 40);
  return {hz, tau: 0.6 + 2.4 * (((i * 11) % 13) / 12), amp: 0.02 + 0.06 * (((i * 5) % 9) / 8)};
});
const hum = 1000.7;   // A steady tone that never decays: must not be taken as a partial.
function hit() {
  const channels = [new Float64Array(n), new Float64Array(n)], onset = Math.round(0.25 * rate);
  for (let i = onset; i < n; i++) {
    const t = (i - onset) / rate;
    for (let c = 0; c < 2; c++) {
      let v = 0.002 * noise() + 0.004 * Math.sin(2 * Math.PI * hum * i / rate);
      for (const [k, p] of truth.entries()) v += p.amp * Math.exp(-t / p.tau) * Math.sin(2 * Math.PI * p.hz * t + k + c * 0.3);
      channels[c][i] = v;
    }
  }
  for (let i = Math.round(0.24 * rate); i < onset; i++) channels[0][i] = channels[1][i] = 0.0005 * noise();
  return channels;
}
function wav(channels) {
  const frames = channels[0].length, buf = Buffer.alloc(44 + frames * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + frames * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) for (let c = 0; c < 2; c++)
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767))), 44 + i * 4 + c * 2);
  return buf;
}

const bytes = wav(hit());
const fitted = fitModes(readWav(bytes));
assert.equal(fitted.length, FIT.count);
const hzs = fitted.map(x => x.mode[0]);
assert.deepEqual(hzs, hzs.slice().sort((a, b) => a - b), 'modes are sorted by frequency');
for (const {mode: [hz, tau, w, pull], measured} of fitted) {
  const near = truth.reduce((a, b) => Math.abs(b.hz - hz) < Math.abs(a.hz - hz) ? b : a);
  assert(Math.abs(hz / near.hz - 1) < 0.002, `${hz} Hz is within 0.2% of a true partial (${near.hz.toFixed(1)} Hz)`);
  assert(Math.abs(measured.tau / near.tau - 1) < 0.12, `${hz} Hz decay ${measured.tau}s vs true ${near.tau.toFixed(3)}s`);
  assert(Math.abs(hz - hum) > 3, 'the steady hum is not a partial');
  assert(tau >= FIT.tauRange[0] && tau <= FIT.tauRange[1] && w >= FIT.wMin && w <= FIT.wMax && Math.abs(pull) <= 1);
}
// Louder true partials get larger weights.
const louder = fitted.slice().sort((a, b) => b.measured.initialDb - a.measured.initialDb);
const ampOf = hz => truth.reduce((a, b) => Math.abs(b.hz - hz) < Math.abs(a.hz - hz) ? b : a).amp;
assert(ampOf(louder[0].mode[0]) > ampOf(louder.at(-1).mode[0]), 'weights follow the partial levels');
// The table spans the band: the lowest and highest 1/3 octaves that hold partials are both used.
assert(hzs[0] < 520 && hzs.at(-1) > 4300, `table spans the band (${hzs[0]}–${hzs.at(-1)} Hz)`);
// Pull alternates in sign.
fitted.forEach((x, i) => assert.equal(Math.sign(x.mode[3]), i % 2 ? -1 : 1));

// Deterministic: the same bytes give the same table, and --check accepts it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-modes-'));
try {
  const file = path.join(dir, 'synthetic-hit.wav'), out = path.join(dir, 'table.json');
  fs.writeFileSync(file, bytes);
  assert.deepEqual(table(file, 'synthetic'), table(file, 'synthetic'));
  const tool = path.join(__dirname, 'fit-modes.cjs');
  execFileSync(process.execPath, [tool, file, '--name', 'synthetic', '--out', out]);
  const saved = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(saved.source.file, 'synthetic-hit.wav');
  assert.match(saved.source.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(saved.fit, JSON.parse(JSON.stringify(FIT)));
  execFileSync(process.execPath, [tool, file, '--name', 'synthetic', '--check', out]);
  fs.writeFileSync(out, fs.readFileSync(out, 'utf8').replace(/"modes": \[\n  \[\n   ([0-9.]+)/, (m, v) => m.replace(v, String(Number(v) + 1))));
  assert.throws(() => execFileSync(process.execPath, [tool, file, '--name', 'synthetic', '--check', out], {stdio: 'pipe'}), 'a changed table fails --check');
} finally { fs.rmSync(dir, {recursive: true, force: true}); }

// --check tolerates one unit in the last stored digit (cross-CPU Math.*), and nothing more.
assert.equal(compare({modes: [[412.1, 0.75]]}, {modes: [[412.2, 0.749]]}), null);
assert.match(compare({modes: [[412.1, 0.75]]}, {modes: [[412.3, 0.75]]}), /412\.3 vs 412\.1/);
assert.match(compare({modes: [[1]]}, {modes: [[1], [2]]}), /keys/);
assert.match(compare({name: 'a'}, {name: 'b'}), /b vs a/);

// Refusals.
assert.throws(() => fitModes(readWav(wav([new Float64Array(rate * 3), new Float64Array(rate * 3)]))), /silent/);
assert.throws(() => fitModes(readWav(wav(hit().map(x => x.subarray(0, Math.round(rate * 0.6)))))), /too short/);
assert.throws(() => readWav(Buffer.from('ID3' + '\0'.repeat(100))), /RIFF\/WAVE/);
console.log(`PASS fit-modes: ${FIT.count} of ${truth.length} synthetic partials within 0.2% / 12% decay, hum rejected, deterministic, --check`);
