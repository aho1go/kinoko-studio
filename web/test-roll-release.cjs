/* The natural roll release (#9) and the recorded accent, without shipping recorded material.
   The reference "without the release" is the same engine source with diffuseRollTail stubbed out. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sources=['util','factory-modes','resonance','plate','sample','spectrogram','midi'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
const api='\nreturn {defaults,RATE,externalWav,auditionRenderer,midiPerformance,util:kinokoUtil};';
const next=new Function(sources+api)();
const old=new Function(sources+'\ndiffuseRollTail=function(){};'+api)();
const util=next.util,rate=next.RATE;
const make=ch=>Float32Array.from({length:Math.round(rate*3.86)},(_,i)=>{
  const t=i/rate,b=ch*.117;
  return .22*Math.sin(2*Math.PI*597*t+b)*Math.exp(-1.8*t)+
    .22*Math.sin(2*Math.PI*6713*t+b)*Math.exp(-2.1*t)+
    .12*Math.sin(2*Math.PI*8947*t+1.7*b)*Math.exp(-2.8*t)+
    .04*Math.sin(2*Math.PI*14141*t+2.3*b)*Math.exp(-2.6*t);
});
const bank=next.externalWav(util.pack([make(0),make(1)],rate,24));
const f0=old.auditionRenderer(true),f1=next.auditionRenderer(true);
const changed=(a,b,from,to)=>a.some((channel,c)=>channel.subarray(from,to).some((v,i)=>v!==b[c][from+i]));
const equal=(a,b,from,to)=>assert(!changed(a,b,from,to));
function pair(patch){
  const p={...old.defaults,...patch},a=f0(bank,p,bank[2]),b=f1(bank,p,bank[2]);
  assert.equal(a.stop,b.stop);
  assert.equal(a.audio[0].length,b.audio[0].length);
  assert.deepEqual(a.taps,b.taps);
  assert.deepEqual(a.modalTrace,b.modalTrace);
  assert.deepEqual(old.midiPerformance(bank,p),next.midiPerformance(bank,p));
  assert(b.audio.every(c=>c.every(x=>Number.isFinite(x)&&Math.abs(x)<1)));
  equal(a.audio,b.audio,0,Math.round((a.stop+.32)*rate));
  return {a,b,p,at:Math.round(a.stop*rate)};
}
const normal=pair({decay:1.25});
assert(changed(normal.a.audio,normal.b.audio,normal.at+Math.round(.75*rate),normal.at+2*rate),'the release adds the diffuse roll tail');
assert.equal(normal.a.highAt,normal.b.highAt);
for(const patch of [{beats:0},{damp:1,sfz:1,accentTail:1},{damp:2,sfz:1,accentTail:1},{beats:.5,bpm:240,sfz:0}]){
  const {a,b}=pair(patch);
  equal(a.audio,b.audio,0,a.audio[0].length);
}
assert.equal(next.defaults.accentTail,1);
const on=pair({sfz:1,accentTail:1,decay:2});
const off=f1(bank,{...on.p,accentTail:0},bank[2]);
assert.equal(off.tailJoin,null);
assert.equal(typeof on.b.tailJoin,'number');
const end=Math.round(on.b.tailJoin*rate);
equal(off.audio,on.b.audio,0,end-Math.round(.13*rate));
assert(changed(off.audio,on.b.audio,end,end+rate));
assert(!changed(off.audio,on.b.audio,end+Math.round(3.31*rate),on.b.audio[0].length));
console.log('PASS natural release vs the same engine without it, accent switch/crossfade, attack/single/damping and MIDI identity');

// Keep an imported strike's recorded decay without changing the roll samples.
const sustained=Float32Array.from({length:Math.round(rate*8)},(_,i)=>{
  const t=i/rate;
  return .4*Math.sin(2*Math.PI*597*t)*Math.exp(-t*.63);
});
const bytes=util.pack([sustained,sustained],rate,24);
// A clip without the recorded accent tail, as an imported clip was before the release change.
const fullBank=next.externalWav(bytes),shortBank=[0,1,2].map(i=>{const {accentRaw,accentLimited,...clip}=fullBank[i];return clip;});
assert.equal(shortBank[2].accentRaw,undefined);
assert.equal(fullBank[2].accentRaw.length/2,8*rate-1);
assert.deepEqual(fullBank[2].raw,shortBank[2].raw);
assert.deepEqual(fullBank[2].f,shortBank[2].f);
const longP={...next.defaults,beats:1,decay:1,sfz:1};
const shortAccented=f1(fullBank,longP,shortBank[2]);
const longAccented=f1(fullBank,longP,fullBank[2]);
assert.deepEqual(longAccented.taps,shortAccented.taps);
assert.equal(longAccented.tailJoin,null);
assert.equal(longAccented.audio[0].length,
  Math.round(longAccented.stop*rate)+fullBank[2].accentRaw.length/2);
equal(shortAccented.audio,longAccented.audio,0,Math.round((longAccented.stop+3.8)*rate));
assert(longAccented.audio[0].subarray(shortAccented.audio[0].length).some(x=>Math.abs(x)>1e-4));
const muted=f1(fullBank,{...longP,damp:2},fullBank[2]);
assert.equal(muted.audio[0].length,Math.ceil((muted.stop+1)*rate));
assert(!muted.audio[0].subarray(Math.ceil((muted.stop+.07)*rate)).some(Boolean));
console.log('PASS imported long accents retain the recording, without changing roll data or choke duration');
