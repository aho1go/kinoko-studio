/* Smoke test with tools/fixture.py-generated assets, no browser or recordings. */
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const here=__dirname, assets=process.argv[2]??path.join(here,'../assets-local');
const d=new Function(['util','factory-modes','resonance','plate','sample','midi'].map(f=>fs.readFileSync(path.join(here,f+'.js'),'utf8')).join('\n')+
 '\nreturn {defaults,loadPlate,auditionRenderer,articulation,accentFrames,midiPerformance,RATE};')();
const bank=d.loadPlate(fs.readFileSync(path.join(assets,'PlatePCM.bin')));
const make=d.auditionRenderer();
const base={...d.defaults,beats:2,strengthStart:10,strengthEnd:124,strengthAt:2,blendReach:2};
assert.equal(d.articulation({...base,malletCore:100},.15).core,0);
assert.equal(d.articulation({...base,ppPress:100},.85).press,0);
const r=make(bank,base,bank[2]).audio[0];
for(const patch of [{ppPress:85},{malletCore:95},{wrap:1},{cupSize:42}]){
 const next=make(bank,{...base,...patch},bank[2]).audio[0];
 assert.equal(next.length,r.length);
 assert(next.every(Number.isFinite));
 assert(next.some((x,i)=>Math.abs(x-r[i])>1e-7));
}
const head={...base,accentOn:1,accentBeat:0};
assert.equal(d.accentFrames(head)[0],Math.round(.17*d.RATE));
assert.equal(Buffer.from(d.midiPerformance(bank,head)).subarray(0,4).toString(),'MThd');
console.log('Articulation, bell, zero-beat accent and MIDI smoke test passed.');
