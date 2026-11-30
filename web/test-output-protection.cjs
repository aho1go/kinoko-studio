/* Deterministic stage tests; no browser, bundled audio or network. */
const fs=require('node:fs'), path=require('node:path'), a=require('node:assert/strict');
const source=['util','factory-modes','resonance','plate','sample'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
const d=new Function(source+'\nreturn {defaults,protectThreshold,resonanceStage,finalStrike,withOutputProtection,endDamping,stopTime,loadPlate,auditionRenderer};')();
const p={...d.defaults,amount:0,beats:.5,gain:0,sfzGain:0,sfz:1,finishMode:0};
const protect=x=>{
  if(Math.abs(x)<=.92)return x;
  const a=Math.abs(x)-.92;
  return Math.sign(x)*(.92+.078*a/(.078+a));
};
const toDb=ratio=>20*Math.log10(ratio);
const bank=[], stop=d.stopTime(p);
const vectors=[[.1,.4,-.85,2,0],[-.05,.25,-1.2,0,0]];
const dry=vectors.map(c=>Float32Array.from(c));
const wet=d.resonanceStage(bank,{dry,taps:[],stop},p,null,[]);
const oldIn=dry.map(c=>Float32Array.from(c,v=>v*1.96696));
const oldOut=oldIn.map(c=>Float32Array.from(c,protect));
a.deepEqual(wet.audio,oldOut,'guard arithmetic is unchanged, including Float32 write');
const inout=oldIn.flatMap((c,j)=>Array.from(c,(v,i)=>[Math.abs(v),Math.abs(oldOut[j][i])]));
a.equal(wet.resonanceProtection.exceeded,inout.filter(([x])=>x>.92).length);
a.equal(wet.resonanceProtection.maxReductionDb,toDb(Math.max(...inout.map(([x,y])=>y?x/y:1))));
const quiet=()=>[new Float32Array(2048),new Float32Array(2048)];
const almost=new Float32Array([(.92 - 1e-6) / 1.96696]);
a(Math.fround(almost[0]*1.96696)<.92);
const unprotected=d.resonanceStage(bank,{dry:[almost,almost.slice()],taps:[],stop},p,null,[]);
a.deepEqual(unprotected.resonanceProtection,{exceeded:0,maxReductionDb:0});
const data=quiet();data.forEach(ch=>ch.fill(.3));
const stage={...wet,audio:data};
a.equal(d.finalStrike(stage,p,null,[]),stage);
const hit=d.finalStrike(stage,p,{raw:Float32Array.from({length:4096},(_,i)=>i%2?.90:-.95)},[0]);
const amp=10**(7/20);
const smooth=x=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t);};
const expected=data.map((ch,c)=>Float32Array.from(ch,(v,i)=>{
 const x=v+Math.fround(c?.90:-.95)*amp*smooth((i+1)/48)*smooth((ch.length-i)/960);
 return protect(x);
}));
a.deepEqual(hit.audio,expected,'strong hit preserves old guard output for each sample');
let count=0,ratio=1;
for(let c=0;c<2;c++)for(let i=0;i<data[c].length;i++){
 const x=Math.abs(data[c][i]+Math.fround(c?.90:-.95)*amp*smooth((i+1)/48)*smooth((data[c].length-i)/960));
 if(x>.92){count++;ratio=Math.max(ratio,x/Math.abs(expected[c][i]));}
}
a.equal(hit.accentProtection.exceeded,count);
a(Math.abs(hit.accentProtection.maxReductionDb-toDb(ratio))<1e-12);
a.equal(hit.resonanceProtection,wet.resonanceProtection,'strong hit does not add or overwrite wet-stage telemetry');
a.equal(d.withOutputProtection(stage).outputProtection.accent,null,'strong hit absent');
const stopped=d.withOutputProtection(d.endDamping({...hit,stop:0},{...p,damp:2,sfz:0}));
const peak=Math.max(...stopped.audio.flatMap(ch=>Array.from(ch,Math.abs)));
a.equal(stopped.outputProtection.peak,peak);
a.equal(stopped.outputProtection.resonance,wet.resonanceProtection);
a.equal(stopped.outputProtection.accent,hit.accentProtection);
const bankFixture=d.loadPlate(fs.readFileSync(path.join(__dirname,'../assets-local/PlatePCM.bin')));
const render=d.auditionRenderer(), progress=[];
const base={...p,accentRes:0,sfz:0};
const before=render(bankFixture,base,bankFixture[2]);
const after=render(bankFixture,{...base,sfz:1},bankFixture[2],(...args)=>progress.push(args));
a(progress.some(([stage,value,cached])=>stage==='resonance'&&value===1&&cached));
a.equal(before.outputProtection.resonance,after.outputProtection.resonance,'wet cache carries unchanged resonance telemetry');
a.equal(before.outputProtection.accent,null);
a(after.outputProtection.accent!==null);
console.log('PASS output protection thresholds, both stages, bit-identical guard samples, wet-cache telemetry and post-damping peak');
