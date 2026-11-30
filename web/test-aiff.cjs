/* WAV and AIFF/AIFF-C import (#97): the same PCM must give bit-identical banks,
   and unsupported or compressed files must be refused with a clear reason.
   Deterministic synthetic audio only; no recordings. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const html = fs.readFileSync(path.join(__dirname, 'out/Kinoko-Studio.html'), 'utf8');
const engineSource = html.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const engines = new Function(engineSource + '\nreturn kinokoEngines;')();

// Integer PCM at the container width, so WAV and AIFF hold exactly the same values.
function tone(sr, frames, ch) {
  return Array.from({length: ch}, (_, c) => Float64Array.from({length: frames}, (_, i) => {
    const t = i / sr;
    return (.3 * Math.sin(2 * Math.PI * (597 + 40 * c) * t) * Math.exp(-t * 2)
      + .2 * Math.sin(2 * Math.PI * 6703 * t) * Math.exp(-t * 2.5)) * Math.min(1, i / 24);
  }));
}
function write(view, at, kind, value, little) {
  if (kind === 'f32') view.setFloat32(at, value, little);
  else if (kind === 16) view.setInt16(at, Math.round(value * 32767), little);
  else if (kind === 32) view.setInt32(at, Math.round(value * 2147483647), little);
  else {
    // 24-bit container; `kind` is the significant width (left-justified, low bits zero).
    const q = Math.round(value * (2 ** (kind - 1) - 1)) * 2 ** (24 - kind);
    const u = q & 0xffffff, bytes = [u >> 16 & 255, u >> 8 & 255, u & 255];
    (little ? bytes.reverse() : bytes).forEach((b, k) => view.setUint8(at + k, b));
  }
}
const width = kind => kind === 'f32' || kind === 32 ? 4 : kind === 16 ? 2 : 3;
function frames(audio, kind, little) {
  const ch = audio.length, n = audio[0].length, w = width(kind);
  const out = new DataView(new ArrayBuffer(n * ch * w));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) write(out, (i * ch + c) * w, kind, audio[c][i], little);
  return new Uint8Array(out.buffer);
}
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function u32(v, little) { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, v, little); return new Uint8Array(d.buffer); }
function u16(v, little) { const d = new DataView(new ArrayBuffer(2)); d.setUint16(0, v, little); return new Uint8Array(d.buffer); }
function chunk(id, body, little) {
  return concat([ascii(id), u32(body.length, little), body, body.length & 1 ? new Uint8Array(1) : new Uint8Array(0)]);
}
function wav(audio, sr, kind, extras = []) {
  const ch = audio.length, w = width(kind), float = kind === 'f32';
  const fmt = concat([u16(float ? 3 : 1, true), u16(ch, true), u32(sr, true), u32(sr * ch * w, true), u16(ch * w, true), u16(w * 8, true)]);
  const body = concat([ascii('WAVE'), chunk('fmt ', fmt, true), ...extras, chunk('data', frames(audio, kind, true), true)]);
  return concat([ascii('RIFF'), u32(body.length, true), body]);
}
function extended(sr) {
  const e = Math.floor(Math.log2(sr)), mant = BigInt(sr) << BigInt(63 - e);
  const out = new DataView(new ArrayBuffer(10));
  out.setUint16(0, e + 16383); out.setUint32(2, Number(mant >> 32n)); out.setUint32(6, Number(mant & 0xffffffffn));
  return new Uint8Array(out.buffer);
}
// opts: {type} makes AIFF-C; {size} sets COMM's sample size; {skip} sets SSND's offset.
function aiff(audio, sr, kind, opts = {}) {
  const ch = audio.length, n = audio[0].length, type = opts.type, little = type === 'sowt';
  const size = opts.size ?? (kind === 'f32' ? 32 : typeof kind === 'number' && kind < 24 && kind > 16 ? kind : width(kind) * 8);
  const comm = concat([u16(ch), u32(opts.frames ?? n), u16(size), extended(sr),
    ...(type ? [ascii(type), new Uint8Array([4]), ascii('test'), new Uint8Array(1)] : [])]);
  const skip = opts.skip ?? 0, data = frames(audio, kind, little);
  const ssnd = concat([u32(skip), u32(0), new Uint8Array(skip), data]);
  const chunks = [...(opts.before ?? []), ...(opts.noComm ? [] : [chunk('COMM', comm)]), chunk('SSND', ssnd)];
  const body = concat([ascii(type ? 'AIFC' : 'AIFF'), ...chunks]);
  return concat([ascii('FORM'), u32(body.length), body]);
}

function same(x, y, label) {
  assert.equal(x.length, y.length, label);
  for (let k = 0; k < x.length; k++) {
    for (const key of new Set([...Object.keys(x[k]), ...Object.keys(y[k])]))
      assert.deepStrictEqual(x[k][key], y[k][key], `${label}: layer ${k} ${key}`);
  }
  assert.deepStrictEqual(x.profile, y.profile, `${label}: profile`);
  assert.equal(x.external, y.external, label);
}

let count = 0;
for (const [version, engine] of Object.entries(engines)) {
  const read = bytes => engine.externalWav(bytes);
  const cases = [
    [48000, 2, 16, {}], [48000, 2, 24, {}], [48000, 2, 32, {}], [48000, 2, 'f32', {type: 'fl32'}],
    [44100, 1, 16, {}], [96000, 2, 24, {}], [48000, 2, 16, {type: 'sowt'}], [48000, 2, 24, {type: 'sowt'}],
    [48000, 2, 16, {type: 'NONE'}], [44100, 2, 16, {type: 'twos'}], [48000, 2, 24, {type: 'in24'}],
    [48000, 2, 32, {type: 'in32'}], [48000, 1, 'f32', {type: 'FL32'}], [48000, 2, 16, {skip: 6}],
  ];
  for (const [sr, ch, kind, opts] of cases) {
    const audio = tone(sr, Math.round(sr * .9), ch), label = `${version} ${sr} Hz ${ch} ch ${kind} ${opts.type ?? 'AIFF'}`;
    const fromWav = read(wav(audio, sr, kind)), fromAiff = read(aiff(audio, sr, kind, opts));
    same(fromAiff, fromWav, label);
    count++;
  }
  // A clip longer than 4 s keeps its recorded accent (accentRaw): WAV and AIFF must agree on it too.
  {
    const audio = tone(48000, 48000 * 6, 2);
    const fromAiff = read(aiff(audio, 48000, 24)), fromWav = read(wav(audio, 48000, 24));
    assert(fromWav[2].accentRaw && fromWav[2].accentRaw.length > 2 * 4 * 48000, `${version} long clip keeps accentRaw`);
    same(fromAiff, fromWav, `${version} 6 s clip with recorded accent`);
  }
  // 20-bit AIFF in a 24-bit container equals the same left-justified values as a 24-bit WAV.
  {
    const audio = tone(48000, 43200, 2);
    same(read(aiff(audio, 48000, 20)), read(wav(audio, 48000, 20)), `${version} 20-bit AIFF`);
  }
  // Unknown chunks before COMM and an odd-length chunk pad byte are skipped.
  {
    const audio = tone(48000, 43200, 2), extra = chunk('NAME', ascii('odd'));
    same(read(aiff(audio, 48000, 16, {before: [extra]})), read(wav(audio, 48000, 16)), `${version} extra chunk`);
  }
  // WAV results are unchanged by the refactor; the golden test covers the audio itself.
  {
    const audio = tone(48000, 43200, 2);
    same(read(wav(audio, 48000, 24, [chunk('LIST', ascii('INFOx'), true)])), read(wav(audio, 48000, 24)), `${version} WAV extra chunk`);
  }

  const errors = [
    ['truncated SSND', (() => { const b = aiff(tone(48000, 43200, 2), 48000, 16); return b.subarray(0, b.length - 100); })(), /AIFFが途中で切れています/],
    ['COMM frames beyond data', aiff(tone(48000, 43200, 2), 48000, 16, {frames: 50000}), /AIFFが途中で切れています/],
    ['no COMM', aiff(tone(48000, 43200, 2), 48000, 16, {noComm: true}), /AIFFの音声データがありません/],
    ['ulaw', aiff(tone(48000, 43200, 2), 48000, 16, {type: 'ulaw'}), /AIFF-Cの圧縮形式「ulaw」は読み込めません/],
    ['ima4', aiff(tone(48000, 43200, 2), 48000, 16, {type: 'ima4'}), /「ima4」/],
    ['binary type', aiff(tone(48000, 43200, 2), 48000, 16, {type: '\x01\x02\x03\x04'}), /「01020304」/],
    ['8-bit', aiff(tone(48000, 43200, 2), 48000, 16, {size: 8}), /PCM 16\/24\/32bitかfloat32 AIFF/],
    ['3 channels', aiff(tone(48000, 43200, 3), 48000, 16), /モノ／ステレオ.*AIFF/],
    ['7 kHz', aiff(tone(7000, 6300, 2), 7000, 16), /AIFFを選んでください/],
    ['MP3 with ID3', concat([ascii('ID3'), new Uint8Array(200)]), /^MP3などの圧縮音声は.*WAVかAIFFで書き出してください。$/],
    ['MP3 frame', concat([new Uint8Array([0xff, 0xfb, 0x90, 0x64]), new Uint8Array(200)]), /^MP3などの圧縮音声/],
    ['AAC ADTS', concat([new Uint8Array([0xff, 0xf1, 0x50, 0x80]), new Uint8Array(200)]), /^AACなどの圧縮音声/],
    ['M4A', concat([u32(32, false), ascii('ftypM4A '), new Uint8Array(200)]), /^M4A（AAC）などの圧縮音声/],
    ['Ogg', concat([ascii('OggS'), new Uint8Array(200)]), /^Oggなどの圧縮音声/],
    ['FLAC', concat([ascii('fLaC'), new Uint8Array(200)]), /^FLACは読み込めません。WAVかAIFFに変換してください。$/],
    ['CAF', concat([ascii('caff'), new Uint8Array(200)]), /^CAFは読み込めません/],
    ['unknown', new Uint8Array(200), /^WAV（RIFF\/WAVE）かAIFFを選んでください。$/],
    ['tiny', new Uint8Array(3), /^WAV（RIFF\/WAVE）かAIFFを選んでください。$/],
    ['truncated WAV', wav(tone(48000, 43200, 2), 48000, 16).subarray(0, 4000), /WAVが途中で切れています/],
    ['8-bit WAV', (() => { const b = wav(tone(48000, 43200, 2), 48000, 16); new DataView(b.buffer).setUint16(34, 8, true); return b; })(), /float32 WAVを選んでください/],
  ];
  for (const [label, bytes, message] of errors)
    assert.throws(() => read(bytes), error => message.test(error.message), `${version} ${label}`);
}
console.log(`PASS WAV/AIFF import: ${count / Object.keys(engines).length} format pairs per engine (${Object.keys(engines).join(', ')}), refusals for compressed and broken files`);
