/* #166: the analysis re-run (inspectRender) observes the DSP without changing it.
   Deterministic synthetic inputs only, like test-engine-golden.cjs. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync(path.join(__dirname, 'out/Kinoko-Studio.html'), 'utf8');
const engineSource = html.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const workerSource = html.match(/<script type="text\/plain" id="renderWorker">([\s\S]*?)<\/script>/)[1];
const {engines, util, version} = new Function(engineSource + '\nreturn {engines:kinokoEngines,util:kinokoUtil,version:kinokoDefaultEngineVersion};')();
const engine = engines[version];
const bytes = fs.readFileSync(path.join(__dirname, '../assets-local/PlatePCM.bin'));
const bank = engine.loadPlate(bytes);
const f32 = audio => Buffer.from(util.pack(audio, engine.RATE, 32));
const rows = (trace, width) => {
  assert.equal(trace.data.length % width, 0);
  return Array.from({length: trace.data.length / width}, (_, i) => Array.from(trace.data.subarray(i * width, (i + 1) * width)));
};
const peak = audio => audio ? Math.max(...audio.map(ch => ch.reduce((m, v) => Math.max(m, Math.abs(v)), 0))) : 0;

const cases = [
  ['default-roll', {}],
  ['single-strike', {beats: 0, singleVelocity: 82}],
  ['final-accent', {sfz: 1, accentHPF: 130, accentLPF: 7200, accentTail: 1}],
  ['early-accent', {accentOn: 1, accentBeat: 0, accentTouch: 60, decay: 1.4}],
  ['choke', {damp: 2}],
  ['no-resonance', {amount: 0}],
];
for (const [name, patch] of cases) {
  const p = {...engine.defaults, ...patch};
  const renderer = engine.auditionRenderer(true);
  const generated = renderer(bank, p, bank[2]);
  const look = engine.inspectRender(bank, p, bank[2]);
  // The re-run is the same sound, to the bit, and leaves the renderer unchanged.
  assert(f32(look.audio).equals(f32(generated.audio)), name + ': inspection audio equals the generated audio');
  assert.deepEqual(look.outputProtection, generated.outputProtection, name + ': same protection');
  assert(f32(renderer(bank, p, bank[2]).audio).equals(f32(generated.audio)), name + ': rendering after inspection is unchanged');

  const single = engine.isSingle(p);
  const control = rows(look.control, 6), rolled = rows(look.rollTrace, 6);
  assert.deepEqual(look.control.fields, ['time', 'input', 'stored', 'releaseContrast', 'resonanceGain', 'highBoost']);
  assert.deepEqual(look.rollTrace.fields, ['time', 'bloom', 'shimmer', 'bandGain2', 'bandGain3', 'plateMotion']);
  if (p.amount > 0) {
    assert(control.length > 50, name + ': control signals recorded every 10 ms');
    assert(control.every(r => r.every(Number.isFinite)), name + ': finite control signals');
    assert(control.every((r, i) => i === 0 || r[0] > control[i - 1][0]), name + ': time increases');
    assert(Math.abs(control[1][0] - control[0][0] - 0.01) < 1e-6, name + ': 10 ms apart');
    assert(control.some(r => r[4] > 0), name + ': resonance gain is visible');
  } else assert.equal(control.length, 0, name + ': no resonance, no control signals');
  if (single) assert.equal(rolled.length, 0, name + ': a single strike has no roll trace');
  else {
    assert(rolled.length > 50 && rolled.every(r => r.every(Number.isFinite)), name + ': roll trace');
    assert(rolled.some(r => r[1] > 0), name + ': bloom moves during the roll');
  }

  const {roll, resonance, accent} = look.layers;
  assert(peak(roll) > 1e-3, name + ': roll layer');
  if (p.amount > 0) assert(peak(resonance) > 1e-4, name + ': resonance layer');
  else assert(peak(resonance) === 0, name + ': silent resonance layer without resonance');
  const accented = engine.accentFrames(p).length > 0;
  if (accented) assert(peak(accent) > 1e-3 && accent[0].length >= roll[0].length, name + ': accent layer');
  else assert.equal(accent, null, name + ': no accent layer without an accent');
  // Before the shared tail, protection and damping, the layers add up to the mix.
  if (!accented && !p.damp) {
    const i = Math.floor(0.4 * engine.RATE);
    assert(Math.abs(roll[0][i] + resonance[0][i] - generated.audio[0][i]) < 1e-5, name + ': layers add up during the roll');
  }
  console.log('PASS inspect', name, {control: control.length, roll: rolled.length});
}

// The offline Worker answers 'inspect' with the same audio checksum as its own 'render'.
const posted = [];
const context = vm.createContext({atob: s => Buffer.from(s, 'base64').toString('binary'), console,
  self: {postMessage: message => posted.push(message)}});
vm.runInContext(engineSource + '\n' + workerSource, context);
const bankClip = html.match(/const bankClip='([^']+)'/)[1];
const send = data => { posted.length = 0; context.self.onmessage({data}); return posted.filter(m => m.type !== 'progress'); };
assert.equal(send({type: 'init', bank: bankClip, engineVersion: version})[0].type, 'ready');
const p = {...engine.defaults, sfz: 1};
const [rendered] = send({type: 'render', id: 1, engineVersion: version, p});
const [inspected] = send({type: 'inspect', id: 2, engineVersion: version, p});
const fnv = bytes => { let h = 0x811c9dc5; for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h.toString(16).padStart(8, '0'); };
assert.equal(inspected.type, 'inspected');
assert.equal(inspected.checksum, fnv(rendered.pcm), 'the Worker re-run matches the generated PCM');
assert.equal(inspected.frames, rendered.audio[0].length);
for (const layer of ['roll', 'resonance', 'accent']) {
  const s = inspected.layers[layer];
  assert(s && s.data.length > 0 && s.cols > 0, layer + ' spectrum');
  assert.equal(s.cols, rendered.spectrum.cols, layer + ' spectrum shares the time grid of the main spectrogram');
}
assert(inspected.control.data.length > 0 && inspected.rollTrace.data.length > 0 && inspected.modalTrace);
assert.equal(inspected.pcm, undefined, 'the inspection does not send audio');
const [failed] = send({type: 'inspect', id: 3, engineVersion: '9.9', p});
assert.match(failed.error, /Unsupported DSP engine/);
console.log('PASS inspect worker: checksum matches render, layer spectra on the same grid');
