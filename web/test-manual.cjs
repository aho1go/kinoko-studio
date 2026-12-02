const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict'),{Worker:Thread}=require('node:worker_threads');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'out/Kinoko-Studio.html'),'utf8');
a.match(src,/<title>Kinoko Studio · Suspended Cymbal Roll Designer · (?:Preview|v[0-9]+[.][0-9]+[.][0-9]+)<\/title>/, 'Kinoko window title');
a.match(src,/<h1><span class="wordmark-kinoko">Kinoko<\/span> <span class="wordmark-studio">Studio<\/span><\/h1>/, 'Kinoko product title');
a(src.includes('<p class="product-subtitle">Suspended Cymbal Roll Designer</p>'), 'product subtitle');
const displayedVersion=src.match(/<span class="build-version">(Preview|v[0-9]+[.][0-9]+[.][0-9]+)<\/span>/)?.[1];
a(displayedVersion&&src.includes(' · '+displayedVersion+'</title>'), 'visible badge and browser title match');
a(src.includes('rel="icon" type="image/png" href="data:image/png;base64,'), 'offline favicon');
a(src.includes('id="kinoko-mascot"'), 'playback mascot');
const ids=[...src.matchAll(/<[\w-]+[^<>]*?\bid="([^"]+)"/g)].map(m=>m[1]);
a.equal(ids.length,new Set(ids).size,'unique IDs');
a(src.indexOf('id="play"')<src.indexOf('id="score-controls"'));
a(src.indexOf('id="cymbal-settings"')<src.indexOf('class="tuning"'));
a.match(src,/<details class="primary-panel" id="play-settings" aria-labelledby="soundTitle" open>\s*<summary><h2 id="soundTitle">演奏を決める<\/h2><\/summary>/);
a.match(src,/<details class="primary-panel plate" id="plate-settings" aria-labelledby="sideTitle" open>\s*<summary><h2 id="sideTitle">マレットと打点<\/h2><\/summary>/);
a.doesNotMatch(src,/01[\s　]+PLAY|02[\s　]+CYMBAL/);
a(src.indexOf('id="quick-finish"')<src.indexOf('id="accent-filter"'));
a.match(src,/<details class="tuning" id="advanced-settings">\s*<summary>詳細調整<span id="advanced-count"/);
a(src.indexOf('</details>\n<section class="analysis"')>src.indexOf('id="panel-resonance"'));
a(src.includes('id="more" role="tabpanel"') && src.includes('id="accents" role="tabpanel"'));
const els={},files=[],urls=new Map();let uid=0,lastWorker=null,lastPayload=null,issued=0,finished=0,workMode=process.argv.includes('--worker');
const startupTest=process.argv.find(a=>a.startsWith('--startup='))?.split('=')[1];
const animationFrames=[];let stickyObserver,transportResizeObserver;
class El{
  constructor(type=''){this.type=type;this.attrs={};this.dataset={};this.style={setProperty(k,v){this[k]=v;}};this.handlers={};this.children=[];this.options=[];this.checked=false;this.value='';this.textContent='';this.hidden=false;this.duration=10;this.readyState=4;this.currentTime=0;this.paused=true;this.ended=false;this.playCount=0;}
  get firstElementChild(){return this.children[0];}
  set id(id){this._id=id;els[id]=this;}
  get id(){return this._id;}
  set innerHTML(s){this.internal={label:new El('label'),output:new El('output'),small:new El('small')};const k=s.includes('<select>')?'select':'input';this.internal[k]=new El(/type="range"/.test(s)?'range':k);}
  querySelector(k){return this.internal[k];}
  append(...nodes){for(const e of nodes){this.children.push(e);if(e.type==='option')this.options.push(e);}}
  remove(){}
  focus(){this.focused=true;}
  setPointerCapture(){}
  replaceChildren(...nodes){this.children=[];this.options=[];this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  removeAttribute(k){delete this.attrs[k];if(k==='src')this.src='';}
  load(){this.currentTime=0;}
  getBoundingClientRect(){return {width:800,height:300,left:0,top:0};}
  addEventListener(k,fn){(this.handlers[k]??=[]).push(fn);}
  removeEventListener(k,fn){this.handlers[k]=(this.handlers[k]??[]).filter(f=>f!==fn);}
  dispatchEvent(event){for(const f of this.handlers[event.type]??[])f({type:event.type,target:this});return true;}
  async emit(k,o={}){for(const f of this.handlers[k]??[])await f({type:k,target:this,...o});}
  getContext(){return {createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:(x)=>{this.pixelData=x.data;this.draws=(this.draws??0)+1;}};}
  click(){if(this.download)files.push({file:this.download,blob:urls.get(this.href)});return this.onclick?.();}
  // Native EventTarget calls all listeners synchronously. Do not await the
  // mascot's pause listener before dispatching the player's own listener.
  dispatchMedia(k){for(const f of this.handlers[k]??[])f({type:k,target:this});}
  pause(){const b=this.paused;this.paused=true;if(!b)this.dispatchMedia('pause');}
  play(){this.playCount++;this.ended=false;this.paused=false;this.dispatchMedia('play');this.dispatchMedia('playing');return Promise.resolve();}
}
const engineScript=src.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const workerTail=src.match(/<script type="text\/plain" id="renderWorker">([\s\S]*?)<\/script>/)[1];
a.equal((src.match(/const kinokoEngines=Object\.freeze/g)??[]).length,1,'the build embeds the shared registry once');
a(!workerTail.includes('function synthesize(dry,'),'Worker consumes the shared registry');
let engineRuns=0;
const progressLog=[];
class WebWorker{
 constructor(url){
  if(startupTest==='blocked')throw Error('Worker blocked');
  const shim=`const {parentPort}=require('node:worker_threads');global.self={postMessage:(m,t)=>parentPort.postMessage(m,t)};parentPort.on('message',data=>self.onmessage({data}));\n`;
  const blob=urls.get(url);
  a(blob,'application supplied Worker script');
  this.pending=blob.text().then(code=>{
   a.equal(code,engineScript+'\n'+workerTail);
   this.x=new Thread(shim+code,{eval:true});lastWorker=this;
  this.x.on('message',data=>{
   if(data.type==='progress'&&progressLog.length===0){
     const old=els.workerProgressLabel.textContent;
     this.onmessage?.({data:{type:'progress',id:data.id-1,stage:'analysis',value:.9}});
     a.equal(els.workerProgressLabel.textContent,old,'stale progress cannot replace the current job');
   }
   if(data.type==='progress')progressLog.push(data);else if(data.type!=='ready'){lastPayload=data;finished++;}this.onmessage?.({data});});
  this.x.on('error',e=>this.onerror?.(e));
  });
 }
 postMessage(m){if(m.type==='render')issued++;this.pending.then(()=>this.x.postMessage(m));}
 terminate(){this.pending.then(()=>this.x.terminate());}
}
const docEvents=new El();
const document={documentElement:new El('html'),addEventListener:(k,f)=>docEvents.addEventListener(k,f),body:new El('body'),getElementById:id=>els[id],createElement:k=>new El(k),createElementNS:(ns,k)=>new El(k)};
for(const m of src.matchAll(/<([\w-]+)[^<>]*?\bid="([^"]+)"/g)){const e=new El(m[1]);e.id=m[2];}
for(const k of ['source','sfz-source'])els[k].value='builtin';
Object.assign(els['monitor-volume'],{min:0,max:100,step:1,value:'100'});
els.player.volume=1;
els.fftChart.parentElement=new El('section');
els.layerFft.checked=true;els.workerProgress.hidden=true;
els.fftRange.value='80';els.engineSource.textContent=engineScript;els.renderWorker.textContent=workerTail;
const savedAdvancedOpen=process.argv.includes('--advanced-open'),blockedStorage=process.argv.includes('--advanced-storage-blocked');
const storage=new Map(savedAdvancedOpen?[['kinoko.advanced.open','1']]:[]);
const sessionStorage={
 getItem(k){if(blockedStorage)throw Error('storage denied');return storage.get(k)??null;},
 setItem(k,v){if(blockedStorage)throw Error('storage denied');storage.set(k,v);}
};
const themeKey='kinoko.theme',themeStore=new Map();
const localStorage={
 getItem:k=>themeStore.get(k)??null,
 setItem:(k,v)=>themeStore.set(k,v)
};
const ctx=vm.createContext({document,atob,Blob,Event,console,sessionStorage,localStorage,URL:{createObjectURL(blob){const u='blob:'+ ++uid;urls.set(u,blob);return u;},revokeObjectURL(){}},
 Image:class extends El{constructor(){super('img');}},matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}}),cancelAnimationFrame(){},
 IntersectionObserver:class{constructor(callback){this.callback=callback;}observe(target){this.target=target;stickyObserver=this;}},
 ResizeObserver:class{constructor(callback){this.callback=callback;}observe(target){if(target?.id==='transport'){this.target=target;transportResizeObserver=this;}}},Worker:workMode?WebWorker:undefined,requestAnimationFrame:f=>animationFrames.push(f),setTimeout:(f,d)=>setTimeout(f,d===8000?1:d),clearTimeout});
ctx.window=ctx;
document.currentScript={before:(script)=>{engineRuns++;vm.runInContext(script.textContent,ctx);}};
for(const m of src.matchAll(/<script>([\s\S]*?)<\/script>/g)){
 vm.runInContext(m[1],ctx);
 if(m[1].includes('const kinokoArt='))
   vm.runInContext('window.mountKinokoIcon=((mount)=>(root,audio,options)=>{window.readKinokoPerformance=options.performance;return mount(root,audio,options)})(window.mountKinokoIcon)',ctx);
}
a.equal(engineRuns,1);
const embedded=vm.runInContext('kinokoEngines[kinokoDefaultEngineVersion]',ctx);
a.equal(embedded.version,'1.0');
a.equal(vm.runInContext('typeof synthesize',ctx),'undefined','DSP internals are scoped to their engine');
vm.runInContext('const {RATE,spectrogram,bandSpectralSpread}=kinokoEngines[kinokoDefaultEngineVersion];const {wavSample}=kinokoUtil;const pack=(audio,bits)=>kinokoUtil.pack(audio,RATE,bits);',ctx);
// Independent signed PCM fixture, including opposing L/R, exact block
// boundaries, and an incomplete final block. Execute the bundled UI helper.
vm.runInContext(`{
 const l=Float32Array.from({length:385},(_,i)=>(i%127-63)/128),r=Float32Array.from(l,x=>-x);
 l[0]=-.9;r[0]=.875;l[128]=.75;r[128]=-.98;l[384]=-.8;r[384]=.9;
 const pcm=pack([l,r]),wave=waveformFromPcm(pcm);
 globalThis.waveUnit=[[0,1],[3,272],[128,256],[127,385],[384,385]].map(([a,b])=>{
  const out=Array.from(wave.range(a,b,new Int16Array(4))), expected=[];
  for(const chan of [l,r]){
   const v=Array.from(chan.subarray(a,b),x=>Math.round(x*32768));
   expected.push(Math.min(...v),Math.max(...v));
  }
  return {out,expected};
 });
}`,ctx);
for(const {out,expected} of ctx.waveUnit)a.equal(JSON.stringify(out),JSON.stringify(expected),'exact PCM peak bins, independent L/R');
function verifyWav(bytes,bits,frames){
 const b=Buffer.from(bytes), float=bits===32, offset=float?58:44;
 a.equal(b.toString('ascii',0,4),'RIFF');a.equal(b.readUInt32LE(4),b.length-8);
 a.equal(b.toString('ascii',8,16),'WAVEfmt ');
 a.equal(b.readUInt32LE(16),float?18:16);a.equal(b.readUInt16LE(20),float?3:1);
 a.equal(b.readUInt16LE(22),2);a.equal(b.readUInt32LE(24),48000);
 a.equal(b.readUInt32LE(28),48000*bits/4);a.equal(b.readUInt16LE(32),bits/4);
 a.equal(b.readUInt16LE(34),bits);
 if(float){
   a.equal(b.readUInt16LE(36),0);a.equal(b.toString('ascii',38,42),'fact');
   a.equal(b.readUInt32LE(42),4);a.equal(b.readUInt32LE(46),frames);
 }
 a.equal(b.toString('ascii',offset-8,offset-4),'data');
 a.equal(b.readUInt32LE(offset-4),frames*bits/4);a.equal(b.length,offset+frames*bits/4);
 return float?(i,c)=>b.readFloatLE(offset+i*8+c*4):(i,c)=>b.readIntLE(offset+i*bits/4+c*bits/8,bits/8);
}
const formatProbe=vm.runInContext(`(()=>{
 const audio=[Float32Array.of(0,1,-1,1e-5,-1e-6),Float32Array.of(-0,-1,1,-1e-5,1e-6)];
 const waveform=waveformPeaks(5,(i,c)=>wavSample(audio[c][i],24),24);
 return {audio, legacy:pack(audio), legacyExplicit:pack(audio,16), pcm24:pack(audio,24), float:pack(audio,32),
   range:Array.from(waveform.range(3,5,new Float32Array(4)))};
})()`,ctx);
a.deepEqual(Buffer.from(formatProbe.legacy),Buffer.from(formatProbe.legacyExplicit));
const unit16=verifyWav(formatProbe.legacy,16,5),unit24=verifyWav(formatProbe.pcm24,24,5),unit32=verifyWav(formatProbe.float,32,5);
a.deepEqual([unit16(1,0),unit16(1,1),unit16(3,0),unit16(4,0)],[32767,-32768,0,0]);
a.deepEqual([unit24(1,0),unit24(1,1),unit24(3,0),unit24(3,1),unit24(4,0),unit24(4,1)],[8388607,-8388608,84,-84,-8,8]);
a.deepEqual(Array.from(formatProbe.range),[-8,84,-84,8]);
for(let i=0;i<5;i++)for(let c=0;c<2;c++)a.equal(unit32(i,c),formatProbe.audio[c][i]);
// Fixtures go through the same FFT and PCM code embedded in the offline page.
vm.runInContext(`{
 const n=32768,mid=16;
 function probe(fn){
   const l=Float32Array.from({length:n},(_,i)=>fn(i));
   const r=Float32Array.from(l,x=>-x); // antiphase: must NOT cancel in power
   const s=spectrogram(pack([l,r]));
   return [0,1,2].map(b=>s.spread[b*s.cols+mid]);
 }
 const note=i=>Math.sin(2*Math.PI*114*i/4096);
 const line=probe(i=>.18*note(i)),quiet=probe(i=>.00006*note(i));
 const steadyNearGate=probe(i=>.0006*note(i));
 const none=probe(()=>0);
 let seed=5;
 const white=Float32Array.from({length:n},()=>{
   seed=(Math.imul(1664525,seed)+1013904223)>>>0;
   return 2*seed/4294967296-1;
 });
 const noise=probe(i=>.20*white[i]),quieterNoise=probe(i=>.08*white[i]);
 const uniform=bandSpectralSpread([1,1,1,1],0,4,.01),single=bandSpectralSpread([0,0,4,0],0,4,.01);
 globalThis.spreadProbe={line,quiet,steadyNearGate,none,noise,quieterNoise,uniform,single};
}`,ctx);
const probe=ctx.spreadProbe;
a(probe.line[1]<.30&&probe.line[1]>=0&&Number.isNaN(probe.line[0])&&Number.isNaN(probe.line[2]),'narrow line remains centered in the mid band');
a(probe.quiet.every(Number.isNaN)&&probe.none.every(Number.isNaN),'sub-threshold spectrum is blank, not maximally concentrated');
a(Math.abs(probe.steadyNearGate[1]-probe.line[1])<.005,'line spectral width is amplitude independent once audible');
a(probe.noise.every(v=>v>.84&&v<=1),'white broadband signal has high width in all bands');
a(probe.noise.every((v,i)=>Math.abs(v-probe.quieterNoise[i])<.0001),'compressing gain without reaching threshold does not change spread');
a.equal(probe.uniform,1);a.equal(probe.single,0);

const el=id=>{a(els[id],id);return els[id];}, player=el('player'), canvas=el('fftCanvas');
const status=()=>el('status').textContent;
const inspectRow=key=>el('readoutRows').children.find(e=>e.attrs['data-readout']===key);
const inspectValues=key=>inspectRow(key).children[1].children.map(e=>e.textContent);
const mascot=el('kinoko-mascot');
a(src.includes('<span class="brand-name">Instrument Lab</span>'),'default CI build is not officially branded');
a(!src.includes('<span class="brand-mark"><img'),'default CI build has no official logo');
a(src.includes('id="output-license"'),'standalone output shows use rights');
a.equal(stickyObserver.target,el('transport-sentinel'));
for(const [isIntersecting,bottom,pinned] of [[false,110,'false'],[true,1,'false'],[false,-1,'true'],[true,1,'false']]){
  stickyObserver.callback([{isIntersecting,boundingClientRect:{bottom}}]);
  a.equal(el('transport').dataset.pinned,pinned);
}
transportResizeObserver.callback([{target:transportResizeObserver.target}]);
a.equal(el('studio-main').style['--transport-scroll-margin'],'310px');
a.equal(mascot.dataset.pose,'rest','initial still icon');
a.equal(mascot.children.length,6,'still, four packaged art layers and sweat overlay');
a(mascot.children.slice(0,5).every(el=>el.src.startsWith('data:image/png;base64,')), 'all mascot assets embedded');
a(mascot.children[5].src.startsWith('data:image/svg+xml,'),'sweat artwork is also offline');
const audible=()=>ctx.readKinokoPerformance();
const nap=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label){const end=Date.now()+40000;while(Date.now()<end){if(fn())return;await nap(20);}
 throw Error(label+'; status='+status());
}
async function control(k,v,event='input'){
 const e=el('control-'+k);if(e.attrs.role==='switch'||e.type==='input'&&typeof v==='boolean')e.checked=Boolean(v);else e.value=String(v);
 await e.emit(event);
}
const data=async()=>Buffer.from(await urls.get(player.src).arrayBuffer());
const names=()=>el('fftEvents').children.map(x=>x.children[0].textContent);

async function generate(){
 const promise=el('refresh').click();
 await waitFor(()=>el('refresh').disabled,'generation started');
 await promise;
}
const curve=()=>el('filterCurve').attrs.d;
// Rows are built from innerHTML; find the label by the control it names.
const controlRowLabel=k=>{for(const root of Object.values(els))for(const row of root.children)if(row.internal?.label?.htmlFor==='control-'+k)return row.internal.label;};
async function presetLoad(preset){const e=el('preset-file');await e.emit('change',{target:{files:[new Blob([JSON.stringify(preset)])]}});}
(async()=>{
 const advanced=el('advanced-settings'), badge=el('advanced-count');
 const advancedCount=()=>badge.hidden?0:Number(badge.textContent.match(/(\d+)件/)?.[1]);
 a.equal(!!advanced.open,savedAdvancedOpen&&!blockedStorage,'initial advanced disclosure follows guarded session data');
 a.equal(advancedCount(),0,'initial settings match effective defaults');
 if(savedAdvancedOpen||blockedStorage){
   advanced.open=!advanced.open;await advanced.emit('toggle');
   a.equal(storage.get('kinoko.advanced.open'),savedAdvancedOpen&&!blockedStorage?'0':undefined);
   console.log('PASS restored/guarded advanced disclosure',{savedAdvancedOpen,blockedStorage});
   return;
 }
 if(startupTest){
   a(!player.src&&!el('refresh').disabled);a.equal(issued,0);
   if(startupTest==='before-ready')await control('beats',6);
   const userGeneration=startupTest==='manual'?el('refresh').click():null;
   for(let i=0;i<2;i++)for(const frame of animationFrames.splice(0))frame();
   if(startupTest==='busy-edit'){
     await waitFor(()=>issued===1,'startup generation started');
     await control('beats',6);
     await waitFor(()=>!el('refresh').disabled,'stale startup settles');
     a(!player.src);a.equal(player.playCount,0);
   }else if(startupTest==='on'){
     await waitFor(()=>!!player.src,'startup preview');
     a.equal(issued,1);a.equal(player.playCount,0);
     await control('beats',6);await nap(160);
     a.equal(issued,1);a(!el('refresh').disabled);a(!el('staleChart').hidden);
   }else if(userGeneration){
     await userGeneration;await waitFor(()=>!!player.src,'explicit user generation');
     a.equal(issued,1);a.equal(player.playCount,0);
   }else {
     await nap(450);a.equal(issued,0);a(!player.src);
     await generate();a(player.src);a.equal(player.playCount,0);
   }
   await lastWorker?.x.terminate();
   console.log('PASS startup preview',startupTest);
   return;
 }
 if(process.argv.includes('--output-protection')){
   const state=el('protection-state'),reduction=el('protection-reduction'),peak=el('output-sample-peak');
   async function chooseStrong(){
     const former=el('source').value;
     const n=8192,f=new Float32Array(n);
     for(let i=0;i<n;i++)f[i]=.95*Math.sin(2*Math.PI*i/42);
     const wav=vm.runInContext('pack',ctx)([f,f]);
     const file=new File([wav],'test-loud.wav',{type:'audio/wav'});
     await el('file').emit('change',{target:{files:[file]}});
     const strong=el('source').value;
     el('source').value=former;await el('source').emit('change');
     el('sfz-source').value=strong;await el('sfz-source').emit('change');
     await control('sfz',true);await control('gain',0);await control('sfzGain',0);
   }
   await control('beats',.5);await control('amount',0);await control('gain',-36);
   await generate();await waitFor(()=>state.textContent==='出力保護：未作動','quiet audition');
   a.match(reduction.textContent,/強打なし/);a.match(peak.textContent,/dBFS/);
   const prior=player.src;
   await chooseStrong();
   a.equal(state.textContent,'出力保護：未作動','draft does not change meter');
   await player.play();await generate();
   a.equal(player.src,prior);a.equal(state.textContent,'出力保護：未作動','queued render does not change meter');
   player.pause();a.notEqual(player.src,prior);
   a.equal(state.textContent,'出力保護が作動');a.match(reduction.textContent,/共鳴後 0.00 dB.*強打後 [1-9]/);
   if(workMode){
     const m=lastPayload.outputProtection;
     a(m.accent.exceeded>0&&m.resonance.exceeded===0);
     a(m.peak>.92&&m.peak<1);
   }
   el('compareB').click();
   a.equal(state.textContent,'出力保護：未生成');
   el('compareA').click();
   a.equal(state.textContent,'出力保護が作動');
   if(workMode)a.equal(issued,finished);
   await lastWorker?.x.terminate();
   console.log('PASS playback-aligned output protection, Worker or fallback, pending render and A/B',{worker:workMode});
   return;
 }
 if(process.argv.includes('--accent-source')){
   const rollSource=el('source'), accentSource=el('sfz-source'), accentLabel=()=>el('accentSourceStatus').textContent;
   a(!accentSource.disabled,'accent source can be selected before enabling an accent');
   a.match(accentLabel(),/強打なし.*内蔵の強打録音/);
   el('review-accent-source').click();
   a(el('advanced-settings').open&&!el('accents').hidden&&accentSource.focused,'source panel shortcut opens and focuses accent selector');
   const bank=fs.readFileSync(path.join(__dirname,'../assets-local/PlatePCM.bin'));
   const n=bank.readUInt32LE(4)*4, ref=fs.readFileSync(path.join(__dirname,'../assets-local/Reference.wav'));
   const fileAt=(layer,name)=>{
     const input=Buffer.from(ref);
     const off=8+layer*(n+4);
     bank.copy(input,44,off,off+n);
     return new File([input],name,{type:'audio/wav'});
   };
   const roll=fileAt(0,'ロール.wav'), dedicated=fileAt(1,'専用.wav');
   const upload=async file=>el('file').emit('change',{target:{files:[file]}});
   const choose=async (element,key)=>{element.value=key;await element.emit('change');};
   await upload(dedicated);const dedicatedKey=rollSource.value;
   await upload(roll);const rollKey=rollSource.value;
   a.notEqual(rollKey,dedicatedKey);
   a.equal(accentSource.value,'builtin','importing a roll WAV preserves built-in accent choice');
   a.match(el('rollAccentStatus').textContent,/強打の素材は変わりません.*内蔵の強打録音/);
   const preset=JSON.parse(fs.readFileSync(path.join(__dirname,'弱音比較-A.json'),'utf8'));
   Object.assign(preset.params,{beats:2,bpm:100,accentOn:1,accentBeat:.5,sfz:1,accentRes:0,finishMode:0,sfzGain:-9,accentTouch:0,accentTail:0});
   await presetLoad(preset);
   await choose(rollSource,rollKey);
   await generate();
   const builtinPcm=await data();
   await choose(accentSource,'same');
   a.match(accentLabel(),/次回生成の強打：ロールと同じ：ロール\.wav/);
   a((await data()).equals(builtinPcm),'choosing a source does not affect the previous WAV');
   await generate();const samePcm=await data();
   for(const {t,terminal} of audible().strikeTrace.accents){
      const offset=44+Math.round(t*48000)*4, end=offset+4800*4;
      a(!samePcm.subarray(offset,end).equals(builtinPcm.subarray(offset,end)),terminal?'final accent uses selected roll WAV':'in-roll accent uses selected roll WAV');
   }
   a.equal(audible().strikeTrace.accents.length,2);
   await choose(accentSource,rollKey);
   await generate();
   a((await data()).equals(samePcm),'explicitly choosing the same file is PCM-identical to following the roll');

   // Exercise A/B and the selected-file reference in a real downloaded preset.
   await choose(accentSource,'same');await generate();
   el('compareCopy').click();
   el('compareB').click();
   await choose(accentSource,dedicatedKey);
   await upload(roll);
   a.equal(accentSource.value,dedicatedKey,'roll upload preserves explicit dedicated accent');
   a.match(accentLabel(),/専用\.wav/);
   await generate();const dedicatedPcm=await data();
   a(!dedicatedPcm.equals(samePcm),'dedicated accent file changes exported PCM');
   el('preset-save').click();
   const saved=JSON.parse(await files.at(-1).blob.text());
   a.equal(saved.format,'OfficeAHO.KinokoStudio');a.equal(saved.version,7);
   a.equal(saved.rollSource.name,'ロール.wav');a.equal(saved.sfzSource.name,'専用.wav');
   el('compareA').click();a((await data()).equals(samePcm));a.match(accentLabel(),/ロールと同じ：ロール\.wav/);
   el('compareB').click();a((await data()).equals(dedicatedPcm));a.match(accentLabel(),/専用\.wav/);
   await presetLoad({...saved,sfzSource:{kind:'file',name:'missing.wav',signature:'1000:200:300'}});
   a.match(accentLabel(),/missing\.wav.*再読み込み/);a(el('refresh').disabled);
   await presetLoad(saved);a.equal(accentSource.value,dedicatedKey);
   a((await data()).equals(dedicatedPcm));a(el('refresh').disabled);
   if(workMode)a.equal(issued,finished);
   await lastWorker?.x.terminate();
   console.log('PASS accent WAV source selection, in-roll/final PCM, previous playback, A/B, preset and missing WAV',{worker:workMode});
   return;
 }
 await nap(340);
 // Opening, editing or restoring the detail disclosure is UI only.
 await control('beats',3);
 a.equal(advancedCount(),0,'shortening basic roll length does not claim advanced beat edits');
 await control('blendReach',12);
 a.equal(advancedCount(),0,'values clamped to the same effective beat remain equivalent');
 await control('blendReach',1);
 a.equal(advancedCount(),1,'effective blend change');
 await control('accentHPQ',2.3);
 a.equal(advancedCount(),1,'disabled filter Q does not count');
 await control('beats',0);
 a.equal(advancedCount(),0,'single strike does not count dormant roll controls');
 await control('singleVelocity',51);
 a.equal(advancedCount(),1,'valid for single strike');
 await control('beats',3);
 a.equal(advancedCount(),1,'dormant single strike velocity retained but not counted in roll');
 advanced.open=true;await advanced.emit('toggle');a.equal(storage.get('kinoko.advanced.open'),'1');
 advanced.open=false;await advanced.emit('toggle');a.equal(storage.get('kinoko.advanced.open'),'0');
 el('reset').click();el('preset-save').click();
 const presetData=JSON.parse(await files.at(-1).blob.text());
 for(const k of ['legacy','stopAt','blendAt','density','speedRamp']){
   a.equal(els['control-'+k],undefined,'retired UI');
   a(!(k in presetData.params),'retired fields are not exported');
 }
 const v1={...presetData,format:'OfficeAHO.SuspendedCymbalStudio',version:1,
    params:{...presetData.params,stopAt:50,blendAt:50,density:100}};
 for(const k of ['bpm','beats','damp','strengthStart','strengthEnd','strengthAt','blendBegin','blendReach',
    'linkedHands','leftStrike','rightStrike','handSpread','speedStart','speedEnd'])delete v1.params[k];
 await presetLoad(v1);
 a.match(el('presetStatus').textContent,/換算しました。音は旧版と同じにはなりません/);
 a.equal(Number(el('control-bpm').value),120);
 a.equal(Number(el('control-beats').value),3.5);
 a.equal(Number(el('control-blendReach').value),2);
 a(Number(el('control-speedEnd').value)>Number(el('control-speedStart').value));
 const legacy7={...presetData,params:{...presetData.params,legacy:1,stopAt:0,speedRamp:1,bpm:180}};
 await presetLoad(legacy7);
 a.match(el('presetStatus').textContent,/換算しました/);
 a.equal(Number(el('control-beats').value),0);
 a.equal(Number(el('control-bpm').value),120);
 await presetLoad({...legacy7,params:{...legacy7.params,stopAt:120}});
 a.match(el('presetStatus').textContent,/範囲外の設定: stopAt/);
 a.equal(Number(el('control-beats').value),0,'invalid legacy import is atomic');
 await presetLoad({...presetData,params:{...presetData.params,legacy:0,bpm:145,beats:8}});
 a.equal(el('presetStatus').textContent,'設定を読み込みました。');
 a.equal(Number(el('control-bpm').value),145);
 a.equal(Number(el('control-beats').value),8);
 await presetLoad(presetData);
 a.equal(presetData.format,'OfficeAHO.KinokoStudio');
 a.equal(presetData.version,7);
 // #160: presets record the DSP engine; older files without it are engine 1.0.
 a.equal(presetData.engine,'1.0','saved presets name their DSP engine');
 const {engine:_omitted,...noEngine}=presetData;
 await presetLoad({...noEngine,params:{...noEngine.params,bpm:150}});
 a.equal(el('presetStatus').textContent,'設定を読み込みました。','a file without engine loads as 1.0');
 a.equal(Number(el('control-bpm').value),150);
 await presetLoad({...presetData,engine:'9.9',params:{...presetData.params,bpm:90}});
 a.match(el('presetStatus').textContent,/DSP エンジン 9\.9 で作られています。.*（1\.0）では鳴らせないため、読み込みを止めました/);
 a.equal(Number(el('control-bpm').value),150,'an unknown engine changes nothing');
 for(const bad of [1,'1','1.0.0','v1.0',null,'01.0','toString','__proto__'])
   {await presetLoad({...presetData,engine:bad});a.match(el('presetStatus').textContent,/読み込めません/,'engine '+String(bad));}
 await presetLoad(presetData);
 for(const [suffix,format,version,press] of [
   ['A','OfficeAHO.SuspendedCymbalStudio',6,0],['B','OfficeAHO.KinokoStudio',7,65]
 ]){
   const sample=JSON.parse(fs.readFileSync(path.join(__dirname,'弱音比較-'+suffix+'.json'),'utf8'));
   a.equal(sample.format,format);a.equal(sample.version,version);
   await presetLoad(sample);
   a.equal(el('presetStatus').textContent,'設定を読み込みました。');
   a.equal(Number(el('control-ppPress').value),press);
   a.equal(el('control-sampleTail').checked,false);
 }
 await presetLoad({...presetData,format:'Other.Product'});
 a.match(el('presetStatus').textContent,/対応するStudioプリセットではありません/);
 a.equal(Number(el('control-ppPress').value),65,'rejecting another format does not change settings');
 // Issue #74 (plan 2): a loaded preset becomes the comparison baseline.
 const tabBadge=i=>el(['tab-roll','tab-accent','tab-resonance'][i]).children.find(c=>c.className==='tab-count');
 const tabCount=i=>{const b=tabBadge(i);return !b||b.hidden?0:Number(b.children[0].textContent);};
 await presetLoad({...presetData,params:{...presetData.params,decay:1.5}});
 a.equal(advancedCount(),0,'a loaded preset is its own baseline');
 a(!advanced.open,'import does not reveal advanced controls');
 await control('decay',1);
 a.equal(advancedCount(),1,'returning to the default differs from the loaded value');
 a.match(badge.textContent,/^読み込んだ設定から変更 1件$/);
 a.equal(tabCount(2),1,'resonance tab shows its own count');
 a.equal(tabCount(0)+tabCount(1)+tabCount(2),advancedCount(),'tab counts add up to the collapsed count');
 const decayLabel=controlRowLabel('decay');
 a.equal(decayLabel.dataset.changed,'true','changed row label is marked');
 a.match(decayLabel.title,/^読み込んだ値：1\.50×$/);
 await control('decay',1.5);
 a.equal(advancedCount(),0,'restoring the loaded value clears the mark');
 a.equal(decayLabel.dataset.changed,'false');
 a.equal(tabCount(2),0);
 await control('decay',1.2);
 el('compareB').click();a.equal(advancedCount(),0,'B draft has its own baseline');
 el('compareA').click();a.equal(advancedCount(),1,'switching back restores A count and baseline');
 a.match(badge.textContent,/^読み込んだ設定から変更/);
 el('reset').click();a.equal(advancedCount(),0,'reset updates collapsed count');
 await control('decay',1.5);
 a.match(badge.textContent,/^既定値と異なる設定 1件$/,'after reset the defaults are the baseline again');
 a.match(controlRowLabel('decay').title,/^既定値：1\.00×$/);
 await control('bpm',100);
 a.equal(controlRowLabel('bpm').dataset.changed,'true','basic controls are marked too');
 a.equal(advancedCount(),1,'basic controls do not enter the advanced count');
 el('reset').click();
 a.equal(controlRowLabel('decay').dataset.changed,'false');a.equal(controlRowLabel('bpm').dataset.changed,'false');
 a.equal(issued,0);a(!player.src);a(el('play').disabled);a(!el('refresh').disabled);
 a(!el('more').hidden&&el('accents').hidden&&el('panel-resonance').hidden);
 advanced.open=true;await advanced.emit('toggle');
 await el('tab-accent').emit('click');
 a(el('more').hidden&&!el('accents').hidden&&el('panel-resonance').hidden);
 a.equal(el('tab-accent').attrs['aria-selected'],'true');
 a.equal(el('tab-roll').tabIndex,-1);
 let stopped=false;
 await el('tab-accent').emit('keydown',{key:'ArrowRight',preventDefault(){stopped=true;}});
 a(stopped&&el('tab-resonance').focused);
 a(!el('panel-resonance').hidden&&el('accents').hidden);
 await el('tab-resonance').emit('keydown',{key:'Home',preventDefault(){}});
 a(!el('more').hidden&&el('panel-resonance').hidden);
 a.equal(el('main-output').children[0].internal.input.id,'control-gain');
 a.equal(el('res-controls').children[0].internal.input.id,'control-decay');
 a.equal(el('quick-tone').children.length,1);
 a(!player.src&&issued===0,'tabs did not render audio');
 const init=curve();a(init.match(/ 40\.33/g)?.length===149);
 await control('sfz',1,'change');
 await control('accentHPF',400);
 await control('accentLPF',820);
 const lowQ=curve();
 await control('accentHPQ',2.3);
 a.notEqual(lowQ,curve());a.notEqual(init,curve());
 a(el('filterCaption').textContent.includes('2.300'));
 const dial=el('accent-filter').children[2].children.find(node=>node.className==='knob-wrap').children[0];
 a.equal(dial.className,'knob');
 await dial.emit('pointerdown',{button:0,pointerId:1,clientX:25,clientY:45});
 await dial.emit('pointermove',{pointerId:1,clientX:25,clientY:25});
 await dial.emit('pointerup',{pointerId:1});
 a(Number(el('control-accentHPQ').value)>2.3);a(el('filterCaption').textContent.includes('2.862'));
 const q=el('control-accentHPQ'),hp=el('control-accentHPF');
 a.match(el('default-accentHPQ').textContent,/工場既定値：0.707/);
 a.equal(q.attrs['aria-keyshortcuts'],'Delete Backspace');
 a(dial.children[1].children[0].attrs.d.includes('A19 19 0 1 1'));
 const preventDefault=()=>{};
 await dial.emit('dblclick',{timeStamp:500,preventDefault});
 a.equal(Number(q.value),.707);a(el('filterCaption').textContent.includes('0.707'));
 await control('accentHPQ',3);
 await q.emit('keydown',{key:'Backspace',preventDefault});a.equal(Number(q.value),.707);
 await control('accentHPQ',3);
 for(const timeStamp of [800,920]){
   const tap={pointerType:'touch',pointerId:1,button:0,clientX:25,clientY:25,timeStamp,preventDefault};
   await dial.emit('pointerdown',tap);await dial.emit('pointerup',{...tap,timeStamp:timeStamp+20});
 }
 a.equal(Number(q.value),.707);
 await control('accentHPQ',3);
 await hp.emit('keydown',{key:'Delete',preventDefault});
 a.equal(Number(hp.value),0);a(q.disabled);
 await q.emit('keydown',{key:'Delete',preventDefault});
 a.equal(Number(q.value),3,'disabled dial does not reset');
 await control('accentHPF',400);
 await control('accentHPQ',2.862);

 await nap(340);
 a.equal(issued,0);a.equal(canvas.draws,undefined);
 await generate();
 a(player.src);a(canvas.draws>0);a.equal(player.playCount,0);a(el('refresh').disabled);
 a.match(src,/<audio id="player" preload="metadata" hidden aria-hidden="true"><\/audio>/);
 const monitor=el('monitor-volume'),auditionSource=player.src,issuedAtMonitor=issued,unmonitored=await data();
 a(!monitor.disabled);a.equal(monitor.attrs['aria-valuetext'],'100%');
 a.equal(player.volume,1);a.equal(player.muted,false);
 monitor.value='55';await monitor.emit('input');
 a.equal(player.volume,.55);a.equal(monitor.attrs['aria-valuetext'],'55%');
 monitor.value='0';await monitor.emit('change');a.equal(player.muted,true);a.equal(player.volume,0);
 await monitor.emit('keydown',{key:'Delete',preventDefault(){}});
 a.equal(player.volume,1);a.equal(player.muted,false);
 a.equal(player.src,auditionSource);a.equal(issued,issuedAtMonitor);
 a.deepEqual(await data(),unmonitored,'monitor volume never alters the WAV blob');
 a(el('refresh').disabled,'volume is not a generation parameter');

 const theme=el('theme-mode'),paintCount=canvas.draws,themeSource=player.src,themeJobs=issued;
 a.equal(theme.value,'auto');
 a.equal(document.documentElement.dataset.theme,'dark');
 theme.value='light';await theme.emit('change');
 a.equal(document.documentElement.dataset.theme,'light');
 a.equal(themeStore.get(themeKey),'light');
 a.equal(canvas.draws,paintCount+1,'theme repaints FFT canvas');
 a.equal(player.src,themeSource);a.equal(issued,themeJobs);
 theme.value='dark';await theme.emit('change');
 a.equal(document.documentElement.dataset.theme,'dark');
 a.equal(canvas.draws,paintCount+2);
 const overview=el('transportOverview'), overviewTracks=el('transportOverviewTracks'), overviewSeek=el('transportOverviewSeek');
 const tiny=el('transportOverviewSvg'), head=el('transportOverviewHead'), state=el('transportOverviewState');
 a.equal(overview.hidden,false);a.equal(overviewSeek.disabled,false);
 a.deepEqual(overviewTracks.children.slice(0,3).map(n=>n.attrs['data-kind']),['rms','left','right']);
 a(overviewTracks.children.some(n=>n.attrs['data-kind']==='accent'));
 const summary=overviewTracks.children.map(n=>n.attrs.d).join(' ');
 await tiny.emit('click',{clientX:200});a.equal(player.currentTime,Number(overviewSeek.max)*.25);
 a.equal(Number(head.attrs.x1),100);
 await el('zoomIn').emit('click');
 a.equal(summary,overviewTracks.children.map(n=>n.attrs.d).join(' '));
 const window=el('zoomLabel').textContent;
 await tiny.emit('click',{clientX:700});
 a.equal(window,el('zoomLabel').textContent,'overview seek does not change the FFT zoom window');
 overviewSeek.value='1.5';await overviewSeek.emit('input');a.equal(player.currentTime,1.5);
 player.currentTime=2;await player.emit('timeupdate');a.equal(overviewSeek.value,'2');
 await control('gain',-8);
 a.equal(overview.attrs['data-stale'],'true');a.equal(state.textContent,'前回の結果');
 await control('gain',-7);
 a.equal(overview.attrs['data-stale'],'false');
 await el('zoomAll').emit('click');player.currentTime=0;await player.emit('timeupdate');

 a(names().some(x=>x.includes('最後の強打')));
 a(el('workerProgress').hidden);
 if(workMode){
   const stage=new Map();
   for(const q of progressLog.filter(q=>q.id===lastPayload.id)){
     const previous=stage.get(q.stage)??[];
     a(q.value>=(previous.at(-1)??0),'stage progress never goes backward');
     stage.set(q.stage,[...previous,q.value]);
   }
   a.deepEqual([...stage.keys()],['roll','resonance','finish','analysis']);
   for(const values of stage.values())a.equal(values.at(-1),1);
   a(stage.get('roll').some(x=>x>0&&x<1));
   a(stage.get('resonance').some(x=>x>0&&x<1));
 }else a.equal(progressLog.length,0);
 const modes=el('modeSelect'), ct=issued, wave=player.src, fft=el('layerFft'), modal=el('layerModes'), rms=el('layerRms');
 const check=async(el,on)=>{el.checked=on;await el.emit('change');};
 a(!el('fftControls').hidden&&el('modeChoice').hidden&&el('rmsControls').hidden);
 a(!els.modeInspectTime&&!els.envelope);
 for(let k=0;k<8;k++){
   await check(fft,!!(k&1));await check(modal,!!(k&2));await check(rms,!!(k&4));
   a.equal(el('fftChart').attrs['data-fft'],String(!!(k&1)));
   a.equal(el('fftControls').hidden,!(k&1));
   a.equal(el('modeChoice').hidden,!(k&2));
   a.equal(el('rmsControls').hidden,!(k&4));
   a.equal(!!el('modeTracks').children.length,!!(k&2));
   a.equal(!!el('rmsTrack').children.length,!!(k&4));
 }
 const strikes=el('layerStrikes'),lane=el('strikeTrack'),strikeArea=el('strikeHitArea');
 a(strikeArea.hidden&&el('strikeLegend').hidden);
 await check(strikes,true);
 a(!strikeArea.hidden&&!el('strikeLegend').hidden);
 for(const c of ['var(--left-ink)','var(--right-ink)'])a(lane.children.some(ch=>ch.attrs.stroke===c));
 a(lane.children.some(ch=>ch.attrs.fill==='var(--accent-end)'));
 if(workMode){
   const {strikeTrace:st,spectrum:sp,stop,engineVersion}=lastPayload;
   a.equal(engineVersion,embedded.version,'Worker returned the requested DSP version');
   a(st.normal.length>10);
   a.equal(st.normal[0].hand,0);a.equal(st.normal[1].hand,1);
   a(Math.abs(st.normal[0].t-.17)<1/48000);
   a(st.normal.every(q=>q.t<stop-.042+1e-8));
   a.deepEqual(st.accents.map(q=>[q.t,q.terminal]),[[stop,true]]);
   const q=st.normal[2];
   const pointer={clientX:55+695*q.t/sp.duration,clientY:238};
   await strikeArea.emit('pointermove',pointer);
   a.match(inspectValues('strike').join(' '),/Roll Blend.*ms/);
   a.equal(el('inspectHead').attrs.y2,'254');
   await strikeArea.emit('click',pointer);a(Math.abs(player.currentTime-q.t)<1e-7);
   const firstStrike=lane.children.find(ch=>ch.attrs.stroke==='var(--left-ink)').attrs.d.match(/v-([\d.]+)/);
   a(Number(firstStrike[1])>8,'taller strike bar');
   const baseRaster=parseFloat(canvas.style.width), src=player.src, sameJobs=issued;
   await el('zoomIn').emit('click');
   a.match(el('zoomLabel').textContent,/2.0×/);a(parseFloat(canvas.style.width)>baseRaster*1.99);
   a(Math.abs(Number(el('inspectHead').attrs.x1)-pointer.clientX)<1e-6,'zoom keeps cursor anchor');
   await strikeArea.emit('click',pointer);
   a(Math.abs(player.currentTime-q.t)<1e-7,'seek target stays anchored after zoom');
   let wheelSeen=0;
   await el('fftChart').emit('wheel',{...pointer,deltaY:-1,altKey:false,preventDefault(){wheelSeen++;}});
   a.equal(wheelSeen,0);
   await el('fftChart').emit('wheel',{...pointer,deltaY:-1,altKey:true,preventDefault(){wheelSeen++;}});
   a.equal(wheelSeen,1);a.match(el('zoomLabel').textContent,/2.5×/);
   a(Math.abs(Number(el('inspectHead').attrs.x1)-pointer.clientX)<1e-6);
   const range=el('zoomLabel').textContent;
   await el('zoomNext').emit('click');
   a.notEqual(el('zoomLabel').textContent,range);
   a.match(canvas.style.clipPath,/inset/);
   await el('zoomOut').emit('click');
   a.match(el('zoomLabel').textContent,/1.3×/);
   const stopMark=el('fftEvents').children.map(li=>li.children[0]).find(button=>button.textContent.includes('最後の強打'));
   await el('zoomAll').emit('click');
   await strikeArea.emit('pointermove',pointer);
   for(let j=0;j<3;j++)await el('zoomIn').emit('click');
   a(parseFloat(el('zoomLabel').textContent.split('〜')[1])<stop);
   await stopMark.emit('click');
   a(Math.abs(player.currentTime-stop)<1e-7);
   a.equal(el('playhead').attrs.visibility,'visible');
   a.match(el('zoomLabel').textContent,/8.0×/);
   await el('zoomAll').emit('click');
   a.match(el('zoomLabel').textContent,/全体/);a(el('zoomOut').disabled);
   a.equal(issued,sameJobs);a.equal(player.src,src);

 }
 await check(strikes,false);a(!lane.children.length&&strikeArea.hidden);
 a.equal(modes.options.length,29);
 const hovering={clientX:300,clientY:120};
 await canvas.emit('pointermove',hovering);
 a.equal(el('readoutRows').hidden,false);
 a.equal(inspectRow('fft').children[0].textContent,'FFT');
 a.equal(inspectRow('fft').children[0].className,'legend-fft');
 a.match(inspectValues('fft')[1],/dBFS/);
 a.match(inspectValues('mode').join(' '),/減衰 τ.*相対/);
 a.match(inspectValues('rms')[0],/dBFS/);
 const fftNode=inspectRow('fft'),valueNode=fftNode.children[1].children[1],beforeValue=valueNode.textContent;
 await canvas.emit('pointermove',{clientX:358,clientY:91});
 a.equal(inspectRow('fft'),fftNode,'hover reuses the labeled row');
 a.equal(fftNode.children[1].children[1],valueNode,'hover reuses numeric grid cell');
 a.notEqual(valueNode.textContent,beforeValue);
 await canvas.emit('pointermove',hovering);
 a.equal(el('inspectHead').attrs.visibility,'visible');
 modes.value='14';await modes.emit('change');a.equal(inspectValues('mode')[0],'M15');
 a(el('modeTracks').children.some(ch=>ch.attrs.stroke==='var(--mode2-ink)'));
 a(el('modeTracks').children.some(ch=>ch.attrs.stroke==='var(--graph)'));
 const initialRms=el('rmsTrack').children[1].attrs.d;
 el('rmsRange').value='120';await el('rmsRange').emit('change');
 a.notEqual(el('rmsTrack').children[1].attrs.d,initialRms);
 await canvas.emit('click',hovering);
 a(player.currentTime>0);
 a.equal(el('playhead').attrs.x1,el('inspectHead').attrs.x1);
 if(workMode){
   const tr=lastPayload.modalTrace;
   a.equal(tr.notes,28);
   a.equal(tr.data.length,tr.columns*tr.notes*5);
   a(tr.peak>0&&tr.hop%32===0);
   const p=tr.data;
   a(p.every(Number.isFinite));
   // Independent RMS calculation from the exported PCM bin read by the cursor.
   const spec=lastPayload.spectrum, t=(300-55)/(800-55-50)*spec.duration;
   const hop=Math.round(spec.hopMs*48), begin=Math.floor(t*48000/hop)*hop;
   const wav=await data();
   let sum=0;
   for(let i=begin;i<begin+hop;i++)sum+=wav.readInt16LE(44+i*4)**2+wav.readInt16LE(46+i*4)**2;
   a.equal(inspectValues('rms')[0],(10*Math.log10(sum/(2*hop*32768**2))).toFixed(1)+' dBFS');
 }
 const spreadLayer=el('layerSpread'),spreadLane=el('spreadTrack'),spreadArea=el('spreadHitArea');
 const shades=()=>spreadLane.children.filter(n=>n.attrs['data-spread-bin']!==undefined).map(n=>n.attrs.d).join('');
 a(spreadArea.hidden&&el('spreadLegend').hidden);
 await check(spreadLayer,true);
 a(!spreadArea.hidden&&!el('spreadLegend').hidden);
 a.deepEqual(spreadLane.children.slice(-3).map(n=>n.textContent),['高','中','低']);
 a(shades().includes('M'),'spread draws observable audio');
 const mouseSpread={clientX:340,clientY:Number.parseFloat(spreadArea.style.top)+7};
 await spreadArea.emit('pointermove',mouseSpread);
 a.match(inspectValues('spread').join(' / '),/^高 .+ \/ 中 .+ \/ 低 /);
 await spreadArea.emit('click',mouseSpread);
 a.equal(el('playhead').attrs.x1,el('inspectHead').attrs.x1);
 const firstSpread=shades();
 await el('zoomIn').emit('click');
 a.notEqual(shades(),firstSpread,'spread is clipped to current zoom interval');
 await el('zoomAll').emit('click');
 await check(spreadLayer,false);
 a(spreadArea.hidden&&!spreadLane.children.length);
 const waveLayer=el('layerWave'),waveLane=el('waveTrack'),waveArea=el('waveHitArea');
 const pathWave=ch=>waveLane.children.find(n=>n.attrs['data-channel']===ch)?.attrs.d;
 a(waveArea.hidden);
 await el('zoomAll').emit('click');await check(waveLayer,true);
 a(!waveArea.hidden&&!el('waveLegend').hidden);
 a.equal(waveLane.attrs['data-wave-resolution'],'peaks');
 a(pathWave('L')?.includes('V')&&pathWave('R')?.includes('V'));
 const wavPointer={clientX:395,clientY:Number.parseFloat(waveArea.style.top)+8};
 await waveArea.emit('pointermove',wavPointer);
 const wav=await data(),frames=(wav.length-44)/4;
 const begin=Math.ceil(340*frames/695),end=Math.ceil(341*frames/695),extrema=[];
 for(const offset of [44,46]){
   const samples=Array.from({length:end-begin},(_,i)=>wav.readInt16LE(offset+(begin+i)*4));
   extrema.push([Math.min(...samples),Math.max(...samples)]);
 }
 a.deepEqual(inspectValues('wave').slice(1),['L 最小 '+extrema[0][0],'L 最大 '+extrema[0][1],'R 最小 '+extrema[1][0],'R 最大 '+extrema[1][1]],'readout matches the exported PCM');
 await waveArea.emit('click',wavPointer);
 a(Math.abs(player.currentTime-340/695*frames/48000)<1e-7,'wave lane seeks along shared time axis');
 a.equal(el('playhead').attrs.x1,el('inspectHead').attrs.x1);
 for(let j=0;j<12&&waveLane.attrs['data-wave-resolution']!=='samples';j++)await el('zoomIn').emit('click');
 a.equal(waveLane.attrs['data-wave-resolution'],'samples');
 a(pathWave('L').includes('L')&&!pathWave('L').includes('V'));
 a.match(inspectValues('wave')[0],/^サンプル /);
 a.match(inspectValues('wave')[1],/^L -?\d+$/);a.equal(inspectValues('wave')[2],'');
 a.match(inspectValues('wave')[3],/^R -?\d+$/);a.equal(inspectValues('wave')[4],'');
 await check(waveLayer,false);
 a(waveArea.hidden&&!waveLane.children.length);
 await el('zoomAll').emit('click');await check(waveLayer,true);
 a.equal(issued,ct);a.equal(player.src,wave);
 const prior=player.src, oldRms=el('rmsTrack').children[1].attrs.d;
 await control('beats',3.5);
 a(!el('staleChart').hidden);
 await nap(340);
 a.equal(player.src,prior);a.equal(el('rmsTrack').children[1].attrs.d,oldRms);
 a.equal(workMode?issued:0,workMode?1:0);a(!el('refresh').disabled);a(el('save').disabled);
 el('play').click();a.equal(player.playCount,1);a.equal(player.src,prior);
 await check(spreadLayer,true);
 const priorMotion=audible(),priorWave=pathWave('L'),priorSpread=shades();
 await generate();a.equal(player.src,prior);a.equal(player.playCount,1);
 a.equal(shades(),priorSpread,'queued render cannot redraw the spread of the audible result');
 a.equal(pathWave('L'),priorWave,'queued render cannot redraw the waveform of the audible result');
 a.match(el('staleChart').textContent,/再生中の音/);
 a(el('save').disabled,'queued render must not export a different waveform than the chart');
 const queuedFiles=files.length;el('save').click();a.equal(files.length,queuedFiles);
 a.equal(audible(),priorMotion,'mascot follows the audio actually playing, not the queued render');
 player.pause();a.notEqual(player.src,prior);a(el('refresh').disabled);
 a.notEqual(shades(),priorSpread,'paused player installs the queued spread');
 a.notEqual(pathWave('L'),priorWave,'paused player installs the queued waveform');
 a.notEqual(audible(),priorMotion,'paused player loads queued telemetry with the queued WAV');
 a.equal(mascot.dataset.pose,'rest','mascot rests on pause');
 a(names().some(x=>x.includes('3.5拍：打ち止め')));
 a(el('staleChart').hidden);
 await check(spreadLayer,false);
 const old=player.src, count=issued;
 const provided=JSON.parse(fs.readFileSync(path.join(__dirname,'弱音比較-A.json'),'utf8'));
 provided.params.sfz=1;
 provided.params.accentTail=0;
 await presetLoad(provided);await nap(340);
 a.equal(issued,count);a.equal(player.src,old);
 await generate();
 const original=await data();
 a.equal(original.toString('ascii',0,4),'RIFF');
 a(original.length>44);
 if(workMode){
   const before=lastPayload.modalTrace.data;
   await control('accentTail',true);
   await generate();
   a.deepEqual(lastPayload.modalTrace.data,before,'trace remains available on wet-cache hit');
   await presetLoad(provided);await generate();
 }
 const current=player.src;
 await control('accentHPF',1000);await control('accentLPF',700);
 a(el('refresh').disabled);a(status().includes('LPFより低い'));a.equal(player.src,current);
 await presetLoad({...provided,rollSource:{kind:'file',name:'test.wav',signature:'1000:200:300'}});
 a(el('refresh').disabled);a(status().includes('素材を選び直し'));a.equal(player.src,current);
 el('source').value='builtin';await el('source').emit('change');
 a(el('refresh').disabled,'unchanged audio after replacement back to rendered source');
 const bank=fs.readFileSync(path.join(__dirname,'../assets-local/PlatePCM.bin'));
 const input=Buffer.from(fs.readFileSync(path.join(__dirname,'../assets-local/Reference.wav')));
 // Use one synthetic sounding layer; Reference.wav itself is intentionally silent.
 bank.copy(input,44,8,8+bank.readUInt32LE(4)*4);
 const file=new File([input],'Synthetic-strike.wav',{type:'audio/wav'});
 await el('file').emit('change',{target:{files:[file]}});
 a(!el('refresh').disabled);
 await generate();a(!original.equals(await data()));
 {
   // #97: the same 16-bit PCM as AIFF goes through the same picker and renders identical audio.
   const wavSource=el('source').value, fromWav=await data();
   a.equal(input.readUInt16LE(34),16);a.equal(input.toString('ascii',36,40),'data');
   const pcm=input.subarray(44,44+input.readUInt32LE(40)),ch=input.readUInt16LE(22),sr=input.readUInt32LE(24);
   const be=Buffer.alloc(pcm.length);for(let i=0;i<pcm.length;i+=2)be.writeInt16BE(pcm.readInt16LE(i),i);
   const e=Math.floor(Math.log2(sr)),comm=Buffer.alloc(18);
   comm.writeUInt16BE(ch,0);comm.writeUInt32BE(pcm.length/(2*ch),2);comm.writeUInt16BE(16,6);
   comm.writeUInt16BE(e+16383,8);comm.writeUInt32BE(sr*2**(31-e),10);
   const head=(id,n)=>{const b=Buffer.alloc(8);b.write(id,0,'ascii');b.writeUInt32BE(n,4);return b;};
   const body=Buffer.concat([Buffer.from('AIFF'),head('COMM',18),comm,head('SSND',8+be.length),Buffer.alloc(8),be]);
   const aif=new File([Buffer.concat([head('FORM',body.length),body])],'Synthetic-strike.aif',{type:'audio/aiff'});
   await el('file').emit('change',{target:{files:[aif]}});
   a.notEqual(el('source').value,wavSource,'AIFF is added as its own source');
   a.equal(el('source').options.at(-1).textContent,'Synthetic-strike.aif');
   await generate();a((await data()).equals(fromWav),'AIFF and WAV of the same PCM render the same audio');
   const mp3=new File([Buffer.concat([Buffer.from('ID3'),Buffer.alloc(400)])],'roll.mp3',{type:'audio/mpeg'});
   await el('file').emit('change',{target:{files:[mp3]}});
   a.match(el('sourceStatus').textContent,/読み込めなかったファイル: roll\.mp3: MP3などの圧縮音声は.*WAVかAIFFで書き出してください/);
   el('source').value=wavSource;await el('source').emit('change');
 }
 if(workMode){
   await control('beats',16);
   const first=issued, previous=player.src;
   const countPlayback=player.playCount;
   const job=el('refresh').click();
   a.equal(issued,first+1);
   await control('beats',1);
   await job;await nap(340);
   a.equal(issued,first+1,'no superseding automatic job');
   a.equal(player.src,previous);a(!el('refresh').disabled);a.equal(player.playCount,countPlayback);
   await generate();a.notEqual(player.src,previous);
 }
 await control('amount',0);await generate();
 await check(modal,true);await canvas.emit('pointermove',hovering);
 a.equal(inspectValues('mode')[0],'信号なし');
 a(!el('modeTracks').children.length&&modes.disabled);
 await check(modal,false);
 await control('amount',72);
 const before=player.playCount, src0=player.src;
 await control('beats',5);
 await el('refresh').click();
 a.notEqual(player.src,src0);a.equal(player.playCount,before);
 await el('play').click();a.equal(player.playCount,before+1);
 a(el('play').textContent.includes('一時停止'));
 let consumed=0;
 const key=(e,target={tagName:'BODY'})=>docEvents.emit('keydown',{target,preventDefault(){consumed++;},...e});
 await key({code:'Space',key:' '},{tagName:'INPUT',type:'range'});
 a.equal(consumed,0);a.equal(player.paused,false);
 await key({code:'Space',key:' '});
 a.equal(consumed,1);a.equal(player.paused,true);
 await key({code:'Space',key:' '});
 a.equal(consumed,2);a.equal(player.playCount,before+2);
 player.pause();
 await control('beats',4);
 await key({key:'Enter',metaKey:true,ctrlKey:false},{tagName:'INPUT',type:'number'});
 a.equal(consumed,2);
 await key({key:'Enter',metaKey:true,ctrlKey:false});
 a.equal(consumed,3);
 await waitFor(()=>status().includes('生成しました'),'shortcut generation');
 a.equal(player.playCount,before+2,'shortcut generates without auto-play');
 el('save').click();
 a.equal(files.at(-1).file,'Kinoko-Studio.wav');
 a((await data()).equals(Buffer.from(await files.at(-1).blob.arrayBuffer())));
 const beforeFormats=player.src,formatJobs=issued,selector=el('wav-format');
 const legacy=await data(), frameCount=(legacy.length-44)/4, legacySample=verifyWav(legacy,16,frameCount);
 const encodings={};
 for(const bits of [24,32]){
   selector.value=String(bits);await selector.emit('change');
   a.match(el('wave-format').textContent,new RegExp(String(bits)+'-bit'));
   a.equal(el('refresh').disabled,true);a.equal(player.src,beforeFormats);a.equal(issued,formatJobs);
   el('save').click();const downloaded=Buffer.from(await files.at(-1).blob.arrayBuffer());
   encodings[bits]=verifyWav(downloaded,bits,frameCount);
 }
 for(let i=0;i<frameCount;i+=59)for(let c=0;c<2;c++){
   const x=encodings[32](i,c);
   a.equal(legacySample(i,c),Math.max(-32768,Math.min(32767,Math.round(x*32768)))|0);
   a.equal(encodings[24](i,c),Math.max(-8388608,Math.min(8388607,Math.round(x*8388608)))|0);
 }
 selector.value='16';await selector.emit('change');
 const slotA=el('compareA'),slotB=el('compareB'),copy=el('compareCopy');
 a.equal(slotA.attrs['aria-pressed'],'true');
 const pcmA=await data(),bpmA=el('control-bpm').value, abJobs=issued, abA=audible();
 const tA=.73;player.currentTime=tA;
 await el('zoomIn').emit('click');const zoomBefore=el('zoomLabel').textContent;
 slotB.click();a(!player.src&&el('play').disabled);
 slotA.click();a((await data()).equals(pcmA));
 player.currentTime=tA;
 copy.click();
 a.equal(slotB.attrs['data-state'],'ready');
 slotB.click();a.equal(player.currentTime,tA);
 a.equal(slotB.attrs['aria-pressed'],'true');a.equal(issued,abJobs);
 a.equal(el('refresh').disabled,true);a((await data()).equals(pcmA));
 await control('ppPress',62);
 await control('speedEnd',7);
 a.equal(slotB.attrs['data-state'],'dirty');
 a.equal(slotA.attrs['data-state'],'ready');
 await generate();
 const pcmB=await data(),abB=audible();
 await check(spreadLayer,true);
 a.notEqual(abB.strikeTrace.normal.length,abA.strikeTrace.normal.length,'A/B test uses two different strike schedules');
 player.currentTime=tA;await player.play();
 await el('zoomIn').emit('click');const movingZoom=el('zoomLabel').textContent;
 const jobsBeforeSwitch=issued,waveB=pathWave('L'),spreadB=shades();
 slotA.click();
 a.equal(player.currentTime,tA);a(!player.paused);
 a.equal(el('zoomLabel').textContent,movingZoom);
 a((await data()).equals(pcmA));
 a.equal(audible(),abA,'animation uses active A telemetry');
 a.notEqual(pathWave('L'),waveB,'A/B switch updates the waveform');
 a.notEqual(shades(),spreadB,'A/B switch updates the spectral spread from the selected PCM');
 a.equal(el('control-bpm').value,bpmA);a.equal(Number(el('control-ppPress').value),0);
 slotB.click();
 a.equal(player.currentTime,tA);a(!player.paused);a.equal(issued,jobsBeforeSwitch);
 a.equal(Number(el('control-ppPress').value),62);
 a((await data()).equals(pcmB));
 a.equal(audible(),abB,'animation uses active B telemetry');
 a.equal(pathWave('L'),waveB,'restored B waveform has the same zoom and PCM');
 a.equal(shades(),spreadB,'restored B spectral spread has the same zoom and PCM');
 player.pause();
 if(workMode){
   a(progressLog.some(q=>q.stage==='roll'&&q.cached&&q.value===1),'dry cache emits completion');
   a.equal(issued,finished,'progress events are not render results');
 }
 await lastWorker?.x.terminate();
 console.log('PASS manual generation, filter response / knob, source/preset, previous playback, synthetic fixture and stale work:',{issued,finished});
})().catch(async e=>{console.error(e);await lastWorker?.x.terminate();process.exitCode=1;});
