/* Deterministic synthesized source; no recorded material or generated HTML required. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const d=new Function(['util','factory-modes','resonance','plate','sample','midi'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+
 '\nreturn {defaults,pack:(audio,bits)=>kinokoUtil.pack(audio,RATE,bits),externalWav,roll,auditionRenderer,stopTime,midiPerformance,RATE};')();
const n=Math.round(d.RATE*3.4);
const tone=Float32Array.from({length:n},(_,i)=>{
 const t=i/d.RATE;
 return .25*Math.sin(2*Math.PI*597*t)*Math.exp(-t*2)+.18*Math.sin(2*Math.PI*6703*t)*Math.exp(-t*2.5);
});
const bank=d.externalWav(d.pack([tone,tone]));
const p={...d.defaults,beats:1,amount:0};
assert.equal(p.sampleTail,0);
const enabled={...p,sampleTail:1};
const dryA=d.roll(bank,p),dryB=d.roll(bank,enabled);
const stop=Math.round(d.stopTime(p)*d.RATE);
assert.deepEqual(dryA.taps,dryB.taps,'tail must not add or move hits');
for(const i of [0,1]){
 assert.deepEqual(dryA.output[i].subarray(0,stop),dryB.output[i].subarray(0,stop),'pre-stop audio');
 assert(dryB.output[i].some((v,t)=>t>stop+d.RATE*.6&&Math.abs(v-dryA.output[i][t])>1e-6),'late audio follows the source');
}
const cache=d.auditionRenderer(),wav=q=>d.pack(cache(bank,q,bank[2]).audio);
const a=wav(p),b=wav(enabled);
assert.notDeepEqual(a,b,'enabling the option invalidates the cached dry render');
assert.deepEqual(a.subarray(0,44+4*stop),b.subarray(0,44+4*stop));
assert.deepEqual(a,wav(p),'disabling restores the original audio');
assert.deepEqual(d.midiPerformance(bank,p),d.midiPerformance(bank,enabled),'MIDI output unchanged');
const withoutTailField={...p}; delete withoutTailField.sampleTail;
assert.deepEqual(a,wav(withoutTailField));
for(const patch of [{damp:1},{damp:2},{beats:0}])
 assert.deepEqual(wav({...p,...patch}),wav({...enabled,...patch}),'choke and single-hit behavior unchanged');
console.log('PASS sample tail DSP, pre-stop samples, strike/MIDI identity, cache and choke.');
