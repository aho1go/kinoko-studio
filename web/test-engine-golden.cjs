/* Audio regression baseline: deterministic synthetic inputs only. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

const html = fs.readFileSync(path.join(__dirname, 'out/Kinoko-Studio.html'), 'utf8');
const engineSource = html.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const {engines,util} = new Function(engineSource + '\nreturn {engines:kinokoEngines,util:kinokoUtil};')();
const versions = Object.keys(engines);
const assets = process.argv[2] ?? path.join(__dirname, '../assets-local');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bytes = fs.readFileSync(path.join(assets, 'PlatePCM.bin'));
for (const v of versions) {
const engine = engines[v];
const bank = engine.loadPlate(bytes);
const interleaved = bank[1].raw;
const external = engine.externalWav(Buffer.from(util.pack([0, 1].map(ch =>
  Float32Array.from({length: interleaved.length / 2}, (_, i) => interleaved[i * 2 + ch])),engine.RATE,24)));
const cases = [
  ['default-roll', {}],
  ['single-strike', {beats: 0, singleVelocity: 82}],
  ['final-accent', {sfz: 1, accentHPF: 130, accentLPF: 7200, accentTail: 1}],
  ['early-accent', {accentOn: 1, accentBeat: 0, accentTouch: 60, decay: 1.4}],
  ['external-roll-and-accent', {sfz: 1, sampleTail: 1}, external],
  ['soft-damp', {damp: 1}],
  ['choke', {damp: 2}],
  ['long-tail', {decay: 2, high: 12, sampleTail: 1}],
  ['slowing-diminuendo', {bpm: 95, speedStart: 21, speedEnd: 9, strengthStart: 112, strengthEnd: 24, strengthAt: 5, blendBegin: 1, blendReach: 6}],
  ['bell-and-mallet', {size: 23, cupSize: 37, wrap: 2, mallet: 1, malletCore: 80, ppPress: 55}]
];

const hashes = {};
for (const [name, patch, source = bank] of cases) {
  const p = {...engine.defaults, ...patch};
  const {audio, outputProtection} = engine.auditionRenderer()(source, p, source[2]);
  assert(audio.every(ch => ch.every(Number.isFinite)), name);
  assert(outputProtection.peak > 0.001, name + ' rendered silence');
  // Float WAV covers low-level changes below a 16-bit quantization step.
  hashes[name] = {frames: audio[0].length, wavFloat32: sha(Buffer.from(util.pack(audio,engine.RATE,32)))};
}
const actual = {engine: v, sampleRate: engine.RATE, bankSha256: sha(bytes), cases: hashes};
if (process.env.KINOKO_PRINT_GOLDEN === v || (v === '1.0' && process.env.KINOKO_PRINT_GOLDEN === '1')) {
  console.log(JSON.stringify(actual, null, 2));
} else {
  const expected = require('./engine-' + v + '.golden.json');
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    // The baseline is Linux CI (#103). Print the full actual values so an approved re-take
    // (VERSIONING.md: only before launch, with the owner's approval) can copy them from the CI log.
    console.error('::group::actual engine-' + v + '.golden.json\n' + JSON.stringify(actual, null, 2) + '\n::endgroup::');
  }
  assert.deepEqual(actual, expected, 'engine ' + v + ' output changed; do not update its baseline for a new sound');
  console.log('PASS engine ' + v + ' golden float WAV: ' + cases.length + ' cases');
}
}
