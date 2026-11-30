#!/usr/bin/env node
/* Fit a resonance mode table ([hz, tau, w, pull] x N) from one single cymbal hit (#116, #22).
   Engine-independent and deterministic: plain JS, no browser decoder, no recorded material
   other than the input WAV. The output is a candidate table; the engine does not read it yet.

   Usage:
     node tools/fit-modes.cjs <hit.wav> [--name NAME] [--out table.json]
     node tools/fit-modes.cjs <hit.wav> --check table.json   # regenerate and compare exactly */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

// Every constant that shapes the table is recorded in the output under "fit".
const FIT = Object.freeze({
  version: 'v1',
  count: 28,            // Modes in the table (the current engine uses 28).
  band: [380, 5600],    // The engine drives its modes through a 345 Hz HPF and a 5250 Hz LPF.
  skip: 0.08,           // Seconds after the onset before measuring (skip the stick contact).
  peakFrame: 32768,     // FFT size for peak frequencies (sub-Hz resolution after interpolation).
  decayFrame: 16384,    // FFT size for decay tracking (2.7 Hz bins at 44.1 kHz, so close pairs stay apart).
  hop: 0.05,            // Seconds between decay frames.
  span: 3.0,            // Longest decay window in seconds.
  minProminence: 6,     // dB above the local median within +-1/8 octave.
  minRatio: 1.0035,     // Closest allowed pair; the engine detunes each mode by about 0.35%.
  perThird: 3,          // At most this many modes per 1/3 octave, so the table spans the band.
  maxTau: 12,           // Seconds; a peak decaying slower than this is a steady tone (hum, noise), not a partial.
  tauRef: 0.5, tauExp: 0.5, tauRange: [0.25, 0.75],  // Model time constant from the measured decay.
  wMax: 0.47, wExp: 0.5, wMin: 0.05,                 // Excitation weight from the initial level.
  pullCenter: 1500, pullWidth: 0.9, pullFloor: 0.3,  // Stereo pitch-drift depth; not measurable.
});

function readWav(buf) {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = at => String.fromCharCode(...buf.subarray(at, at + 4));
  if (buf.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw Error('RIFF/WAVE required');
  let fmt = null, data = null;
  for (let a = 12; a + 8 <= buf.length;) {
    const id = tag(a), n = d.getUint32(a + 4, true), b = a + 8;
    if (n > buf.length - b) throw Error('truncated WAV');
    if (id === 'fmt ') {
      let coding = d.getUint16(b, true);
      if (coding === 65534 && n >= 40) coding = d.getUint16(b + 24, true);
      fmt = {coding, ch: d.getUint16(b + 2, true), rate: d.getUint32(b + 4, true), align: d.getUint16(b + 12, true), bits: d.getUint16(b + 14, true)};
    }
    if (id === 'data' && !data) data = {at: b, n};
    a = b + n + (n & 1);
  }
  if (!fmt || !data) throw Error('WAV has no audio');
  const {coding, ch, rate, align, bits} = fmt, w = bits / 8, frames = Math.floor(data.n / align);
  if (!((coding === 1 && [16, 24, 32].includes(bits)) || (coding === 3 && bits === 32))) throw Error('PCM 16/24/32 or float32 required');
  const read = at => coding === 3 ? d.getFloat32(at, true) : bits === 16 ? d.getInt16(at, true) / 32768 :
    bits === 24 ? ((d.getUint8(at) | d.getUint8(at + 1) << 8 | d.getUint8(at + 2) << 16) << 8 >> 8) / 8388608 : d.getInt32(at, true) / 2147483648;
  const channels = Array.from({length: ch}, (_, c) => Float64Array.from({length: frames}, (_, i) => read(data.at + i * align + c * w)));
  return {rate, channels};
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const step = -2 * Math.PI / size;
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k);
      for (let i = k; i < n; i += size) {
        const j = i + size / 2, r = c * re[j] - s * im[j], m = s * re[j] + c * im[j];
        re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m;
      }
    }
  }
}

// Power spectrum (summed over channels) of a Hann window starting at `start`.
function power(channels, start, n) {
  const out = new Float64Array(n / 2 + 1);
  for (const x of channels) {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    fft(re, im);
    for (let k = 0; k <= n / 2; k++) out[k] += re[k] * re[k] + im[k] * im[k];
  }
  return out;
}
const dB = p => 10 * Math.log10(p + 1e-30);
const median = a => { const s = Float64Array.from(a).sort(); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function onsetOf(channels) {
  let peak = 0;
  for (const x of channels) for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-4) throw Error('the hit is silent');
  const n = channels[0].length;
  for (let i = 0; i < n; i++) if (channels.some(x => Math.abs(x[i]) >= 0.1 * peak)) return i;
  return 0;
}

function fitModes(wav, fit = FIT) {
  const {rate, channels} = wav, onset = onsetOf(channels), start = onset + Math.round(fit.skip * rate);
  const n = fit.peakFrame, df = rate / n;
  if (channels[0].length < start + fit.decayFrame + Math.round(0.6 * rate)) throw Error('the hit is too short to fit');
  // 1. Candidate peaks: local maxima that stand out from the surrounding spectrum.
  const spec = Array.from(power(channels, start, n), dB);
  const lo = Math.ceil(fit.band[0] / df), hi = Math.floor(fit.band[1] / df);
  const peaks = [];
  for (let k = Math.max(lo, 4); k <= Math.min(hi, n / 2 - 4); k++) {
    let local = true;
    for (let j = 1; j <= 3 && local; j++) local = spec[k] > spec[k - j] && spec[k] >= spec[k + j];
    if (!local) continue;
    const w0 = Math.floor(k * 2 ** -0.125), w1 = Math.ceil(k * 2 ** 0.125);
    const prominence = spec[k] - median(spec.slice(w0, w1 + 1));
    if (prominence < fit.minProminence) continue;
    // Parabolic interpolation on the dB spectrum.
    const a = spec[k - 1], b = spec[k], c = spec[k + 1], shift = (a - c) / (2 * (a - 2 * b + c) || 1);
    peaks.push({hz: (k + Math.max(-0.5, Math.min(0.5, shift))) * df, prominence, level: b});
  }
  // 2. Decay of every candidate: least-squares line through its level over time.
  const m = fit.decayFrame, dm = rate / m, hop = Math.round(fit.hop * rate);
  const last = Math.min(channels[0].length - m, start + Math.round(fit.span * rate));
  const frames = [];
  for (let at = start; at <= last; at += hop) frames.push({t: (at - start) / rate, spec: power(channels, at, m)});
  for (const p of peaks) {
    const bin = Math.round(p.hz / dm), levels = frames.map(f => {
      let best = 0;
      for (let k = bin - 1; k <= bin + 1; k++) best = Math.max(best, f.spec[k] ?? 0);
      return dB(best);
    });
    // Use the frames until the partial has fallen 40 dB (or into the noise).
    const top = levels[0];
    let used = levels.findIndex(v => v < top - 40);
    if (used < 0) used = levels.length;
    used = Math.max(used, 4);
    let st = 0, sl = 0, stt = 0, stl = 0;
    for (let i = 0; i < used; i++) { const t = frames[i].t, l = levels[i]; st += t; sl += l; stt += t * t; stl += t * l; }
    const slope = (used * stl - st * sl) / (used * stt - st * st), intercept = (sl - slope * st) / used;
    p.measuredTau = slope < 0 ? 20 / Math.LN10 / -slope : Infinity;   // Amplitude time constant (s).
    p.initialDb = intercept;
  }
  // A cymbal partial dies away; a peak that does not fall is noise, hum or a neighbour's leakage.
  const partials = peaks.filter(p => p.measuredTau <= fit.maxTau);
  // 3. Choose: the strongest partial of each 1/3 octave, then the strongest of the rest,
  //    at most `perThird` per 1/3 octave (a cymbal has ~200 partials in this band).
  const chosen = [], third = hz => Math.floor(3 * Math.log2(hz / fit.band[0]));
  const byLevel = partials.slice().sort((x, y) => y.initialDb - x.initialDb || x.hz - y.hz);
  const fits = p => chosen.length < fit.count && chosen.filter(q => third(q.hz) === third(p.hz)).length < fit.perThird &&
    chosen.every(q => q !== p && Math.max(p.hz, q.hz) / Math.min(p.hz, q.hz) >= fit.minRatio);
  for (let b = 0; b <= third(fit.band[1]); b++) { const p = byLevel.find(q => third(q.hz) === b); if (p && fits(p)) chosen.push(p); }
  for (const p of byLevel) if (fits(p)) chosen.push(p);
  if (chosen.length < fit.count) throw Error(`only ${chosen.length} decaying partials in band; need ${fit.count}`);
  chosen.sort((x, y) => x.hz - y.hz);
  // 4. Map the measurements onto the engine's model parameters.
  const tauMid = median(chosen.map(p => p.measuredTau));
  const topDb = Math.max(...chosen.map(p => p.initialDb));
  const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
  const round = (v, d) => Number(v.toFixed(d));
  return chosen.map((p, i) => {
    const tau = clamp(fit.tauRef * Math.pow(p.measuredTau / tauMid, fit.tauExp), fit.tauRange);
    const w = Math.max(fit.wMin, fit.wMax * Math.pow(10, (p.initialDb - topDb) / 20 * fit.wExp));
    const octave = Math.log2(p.hz / fit.pullCenter);
    const pull = (i % 2 ? -1 : 1) * (fit.pullFloor + (1 - fit.pullFloor) * Math.exp(-octave * octave / (2 * fit.pullWidth ** 2)));
    return {mode: [round(p.hz, 1), round(tau, 3), round(w, 3), round(pull, 2)],
      measured: {tau: round(p.measuredTau, 3), initialDb: round(p.initialDb - topDb, 2), prominence: round(p.prominence, 2)}};
  });
}

// Exact structure, and numbers equal up to one unit in the stored last digit: Math.* results may
// differ in the last bit between CPUs (#103), which can flip a rounding boundary.
function compare(expected, actual, at = '') {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const digits = (String(expected).split('.')[1] ?? '').length;
    return Math.abs(expected - actual) <= 1.01 * 10 ** -digits ? null : `${at}: ${actual} vs ${expected}`;
  }
  if (Array.isArray(expected) !== Array.isArray(actual) || typeof expected !== typeof actual) return `${at}: type`;
  if (expected && typeof expected === 'object') {
    const keys = Object.keys(expected);
    if (keys.join() !== Object.keys(actual).join() || (Array.isArray(expected) && expected.length !== actual.length)) return `${at}: keys`;
    for (const k of keys) { const r = compare(expected[k], actual[k], `${at}/${k}`); if (r) return r; }
    return null;
  }
  return expected === actual ? null : `${at}: ${actual} vs ${expected}`;
}

function table(file, name) {
  const buf = fs.readFileSync(file), fitted = fitModes(readWav(buf));
  return {
    name, tool: 'tools/fit-modes.cjs', fit: FIT,
    source: {file: path.basename(file), sha256: createHash('sha256').update(buf).digest('hex')},
    modes: fitted.map(x => x.mode),
    measured: fitted.map(x => x.measured),
  };
}

if (require.main === module) {
  const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
  const name = opt('--name'), out = opt('--out'), check = opt('--check');
  if (args.length !== 1) { console.error('usage: node tools/fit-modes.cjs <hit.wav> [--name NAME] [--out FILE | --check FILE]'); process.exit(2); }
  const result = table(args[0], name ?? path.basename(args[0], '.wav'));
  const text = JSON.stringify(result, null, 1) + '\n';
  if (check) {
    const problem = compare(JSON.parse(fs.readFileSync(check, 'utf8')), JSON.parse(text));
    if (problem) { console.error(`${check} does not match a fresh fit of ${args[0]}: ${problem}`); process.exit(1); }
    console.log(`PASS ${check} matches a fresh fit of ${path.basename(args[0])}`);
  } else if (out) fs.writeFileSync(out, text);
  else process.stdout.write(text);
}
module.exports = {FIT, readWav, fitModes, table, compare};
