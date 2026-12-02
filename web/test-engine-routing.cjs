/* Exercise exactly the registry and Worker source embedded in the offline HTML. */
const {readFileSync}=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const assert=require('node:assert/strict'), {createHash}=require('node:crypto');
const html=readFileSync(path.join(__dirname,'out/Kinoko-Studio.html'),'utf8');
const block=id=>html.match(new RegExp('<script type="text/plain" id="'+id+'">([\\s\\S]*?)</script>'))[1];
const messages=[];
// The shipped registry holds one engine. To keep version routing exercised, this test alone
// registers a dummy second version ("0.9": the real engine at half level) in its own copy.
const registryStart='const kinokoEngines=Object.freeze(';
assert.equal(block('engineSource').split(registryStart).length,2,'one engine registry in the HTML');
const withDummy=engines=>{
 const real=engines['1.0'];
 const dummy=Object.freeze({...real,version:'0.9',auditionRenderer:capture=>{
  const render=real.auditionRenderer(capture);
  return (...args)=>{const r=render(...args);return {...r,audio:r.audio.map(ch=>ch.map(v=>v*.5))};};
 }});
 return Object.freeze({...engines,'0.9':dummy});
};
const ctx=vm.createContext({atob,withDummy,self:{postMessage:m=>messages.push(m)}});
vm.runInContext(block('engineSource').replace(registryStart,'const kinokoEngines=withDummy(')+'\n'+block('renderWorker'),ctx);
const shipped=new Function(block('engineSource')+'\nreturn {engines:kinokoEngines,version:kinokoDefaultEngineVersion};')();
assert.deepEqual(Object.keys(shipped.engines),['1.0'],'the HTML ships exactly one DSP engine');
assert.equal(shipped.version,'1.0');
assert(Object.isFrozen(shipped.engines)&&Object.isFrozen(shipped.engines['1.0']));
const util=vm.runInContext('kinokoUtil',ctx);
const engine=vm.runInContext('kinokoEngines["1.0"]',ctx);
const current=vm.runInContext('kinokoEngines[kinokoDefaultEngineVersion]',ctx);
const dummy=vm.runInContext('kinokoEngines["0.9"]',ctx);
assert.equal(engine.version,'1.0');
assert.equal(current,engine,'the default is the shipped engine, not the test dummy');
assert.equal(dummy.version,'0.9');
assert.equal(vm.runInContext('typeof synthesize',ctx),'undefined');
assert(Object.isFrozen(engine));
const boundary='RATE START defaults limit filterCoefficients loadPlate externalWav isSingle accentFrames linkedFinish stopTime beatSec blendBounds handPositions rollSpeedTarget forceAt blendAtTime auditionRenderer strikeTrace spectrogram fftMarkers spreadBands midiPerformance bandSpectralSpread inspectRender version'.split(' ').sort();
assert(Object.isFrozen(util));
for(const version of [engine,dummy])assert.deepEqual(Object.keys(version).sort(),boundary);
assert.deepEqual(Object.keys(util).sort(),['clamp','colorSpec','pack','wavLabels','wavSample']);
// Derive the engine and UI file lists from build.py, so new DSP files and functions are covered.
const build=readFileSync(path.join(__dirname,'build.py'),'utf8');
const engineFiles=[...new Set([...build.match(/engine_sources = \{([\s\S]*?)\n\}/)[1].matchAll(/'([\w.-]+\.js)'/g)].map(m=>m[1]))];
const uiFiles=[...build.match(/^files = \{(.*)\}$/m)[1].matchAll(/'([\w.-]+\.js)'/g)].map(m=>m[1]);
assert(engineFiles.includes('resonance.js')&&uiFiles.includes('app.js')&&uiFiles.includes('render-worker.js'));
const privateNames=new Set();
for(const file of engineFiles){
 const src=readFileSync(path.join(__dirname,file),'utf8');
 // Output-shaping math must not depend on the version-independent helpers.
 assert(!/\bkinokoUtil\b/.test(src),file+' must not use kinokoUtil; DSP math stays inside each engine version');
 for(const m of src.matchAll(/^(?:async\s+)?function\s+([\w$]+)|^(?:const|let|var)\s+([\w$]+)/gm)){
  const name=m[1]??m[2];
  if(!boundary.includes(name))privateNames.add(name);
 }
}
assert(privateNames.has('synthesize')&&privateNames.has('curve')&&privateNames.size>=30,'private DSP names found');
for(const name of privateNames){
 assert.equal(vm.runInContext('typeof '+name,ctx),'undefined','private symbol must not escape: '+name);
 for(const file of uiFiles){
  const src=readFileSync(path.join(__dirname,file),'utf8');
  // A UI file may define and call its own helper of the same name (e.g. clamp); method calls like .filter( are not DSP calls.
  if(new RegExp('(?:function\\s+|(?:const|let|var)\\s+|[{,]\\s*)'+name+'\\b').test(src))continue;
  assert(!new RegExp('(?<![\\w$.])'+name+'\\s*\\(').test(src),file+' must not call private DSP: '+name);
 }
}
assert.throws(()=>util.pack([new Float32Array(4),new Float32Array(4)],24),e=>e.name==='RangeError'&&/sample rate/.test(e.message),'old pack(audio,bits) calls are rejected');

const bytes=readFileSync(path.join(__dirname,'../assets-local/PlatePCM.bin'));
const send=data=>ctx.self.onmessage({data});
send({type:'init',bank:bytes.toString('base64'),engineVersion:'5.0'});
assert.equal(messages.pop().type,'init-error');
send({id:0,type:'render',engineVersion:'1.0'});
assert.match(messages.pop().error,/not initialized/);
send({type:'init',bank:bytes.toString('base64'),engineVersion:'1.0'});
assert.equal(messages.pop().engineVersion,'1.0');
send({type:'init',bank:'AAAAAA==',engineVersion:'1.0'});
assert.equal(messages.pop().type,'init-error');
for(const version of ['2.0','__proto__',undefined]){
  send({id:0,type:'render',engineVersion:version});
  assert.match(messages.pop().error,/Unsupported DSP engine/);
}
const fixture = require('./engine-1.0.golden.json').cases['default-roll'];
send({id:1,type:'render',engineVersion:'1.0',p:engine.defaults});
const result=messages.pop();
assert.equal(result.engineVersion,'1.0');
assert.equal(result.audio[0].length,fixture.frames);
const hash=createHash('sha256').update(util.pack(result.audio,engine.RATE,32)).digest('hex');
assert.equal(hash,fixture.wavFloat32,'embedded Worker matches the frozen default WAV');
const fallback=engine.auditionRenderer(true)(engine.loadPlate(bytes),engine.defaults);
assert.deepEqual(Buffer.from(util.pack(fallback.audio,engine.RATE,16)),Buffer.from(result.pcm));
assert(result.spectrum.data.length&&result.strikeTrace.normal.length);
assert.equal(Buffer.from(engine.midiPerformance(engine.loadPlate(bytes),engine.defaults)).toString('ascii',0,4),'MThd');
// Routing between versions: each request is rendered by the engine it names, sessions are kept
// per version, and the default stays the shipped engine.
const realAudio=result.audio;
send({type:'init',bank:bytes.toString('base64'),engineVersion:'0.9'});
assert.equal(messages.pop().engineVersion,'0.9');
send({id:2,type:'render',engineVersion:'0.9',p:engine.defaults});
const half=messages.pop();
assert.equal(half.engineVersion,'0.9');
assert.deepEqual(half.audio,realAudio.map(ch=>ch.map(v=>v*.5)),'the 0.9 request used the 0.9 engine');
send({id:3,type:'render',engineVersion:'1.0',p:engine.defaults});
const again=messages.pop();
assert.equal(again.engineVersion,'1.0');
assert.deepEqual(again.audio,realAudio,'1.0 after 0.9 uses 1.0, from its own session');
assert.equal(createHash('sha256').update(util.pack(again.audio,engine.RATE,32)).digest('hex'),fixture.wavFloat32);
send({id:4,type:'render',engineVersion:'0.9',p:engine.defaults});
assert.deepEqual(messages.pop().audio,half.audio,'switching back keeps 0.9 separate');
console.log('PASS versioned Worker, fallback, WAV/FFT and MIDI routing');
