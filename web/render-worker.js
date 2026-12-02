/* Offline worker, built from the same synthesis code as the fallback. */
let source;
const sessions = new Map();
function getEngine(version) {
 if(typeof version!=='string'||!Object.hasOwn(kinokoEngines,version))throw Error('Unsupported DSP engine: '+version);
 return kinokoEngines[version];
}
const buildSession=(engine,bytes)=>({engine,builtin:engine.loadPlate(bytes),render:engine.auditionRenderer(true)});
function session(version) {
 const engine=getEngine(version);
 if(!source)throw Error('DSP Worker is not initialized');
 if(!sessions.has(version))sessions.set(version,buildSession(engine,source));
 return sessions.get(version);
}
// #166: the analysis re-run. Same inputs as 'render', but a fresh render that also records the
// inside of the DSP. The audio itself is not returned; its checksum lets the page confirm that
// it matches what was generated. Layer spectra use the same hop as the main spectrogram.
function checksum(bytes){
 let h=0x811c9dc5;
 for(let i=0;i<bytes.length;i++){h^=bytes[i];h=Math.imul(h,0x01000193)>>>0;}
 return h.toString(16).padStart(8,'0');
}
function inspect(m){
 const {engine,builtin}=session(m.engineVersion);
 const bank=m.external??builtin, accentBank=m.accent??builtin;
 const accent=m.same?bank[2]:accentBank.accent??accentBank[2];
 const progress=(stage,value)=>self.postMessage({id:m.id,type:'progress',stage,value});
 const r=engine.inspectRender(bank,m.p,accent,progress);
 const pcm=kinokoUtil.pack(r.audio,engine.RATE), hop=Math.max(960,Math.ceil((pcm.byteLength-44)/4/650));
 progress('analysis',0);
 const layers={};
 for(const [name,audio] of Object.entries(r.layers))
   layers[name]=audio?engine.spectrogram(kinokoUtil.pack(audio,engine.RATE),{hop}):null;
 progress('analysis',1);
 const transfer=[r.control.data.buffer,r.rollTrace.data.buffer,
   ...Object.values(layers).filter(Boolean).flatMap(x=>[x.data.buffer,x.spread.buffer])];
 self.postMessage({id:m.id,type:'inspected',engineVersion:m.engineVersion,checksum:checksum(pcm),frames:r.audio[0].length,
   stop:r.stop,control:r.control,rollTrace:r.rollTrace,modalTrace:r.modalTrace,layers},transfer);
}
self.onmessage=({data:m})=>{
 try{
   if(m.type==='init'){
     // Check both the version and its sample bank before replacing a valid session.
     const engine=getEngine(m.engineVersion);
     const bytes=Uint8Array.from(atob(m.bank),c=>c.charCodeAt(0));
     const initialized=buildSession(engine,bytes);
     source=bytes;
     sessions.clear();sessions.set(m.engineVersion,initialized);
     self.postMessage({type:'ready',engineVersion:m.engineVersion});
     return;
   }
   if(m.type==='inspect'){inspect(m);return;}
   if(m.type!=='render')return;
   const {engine,builtin,render}=session(m.engineVersion);
   const bank=m.external??builtin, accentBank=m.accent??builtin;
   const accent=m.same?bank[2]:accentBank.accent??accentBank[2];
   const progress=(stage,value,cached=false)=>self.postMessage({id:m.id,type:'progress',stage,value,cached});
   const r=render(bank,m.p,accent,progress), pcm=kinokoUtil.pack(r.audio,engine.RATE);
   progress('finish',1);
   progress('analysis',0);
   const spectrum=engine.spectrogram(pcm,{hop:Math.max(960,Math.ceil((pcm.byteLength-44)/4/650))});
   progress('analysis',1);
   // The renderer caches its own arrays; transfer only independent copies.
   const audio=r.audio.map(ch=>ch.slice());
   self.postMessage({id:m.id,engineVersion:m.engineVersion,pcm,audio,spectrum,outputProtection:r.outputProtection,stop:r.stop,highAt:r.highAt,tailJoin:r.tailJoin,modalTrace:r.modalTrace,strikeTrace:engine.strikeTrace(r,m.p)},[pcm.buffer,...audio.map(ch=>ch.buffer),spectrum.data.buffer,spectrum.spread.buffer]);
 }catch(e){
   if(m.type==='init')self.postMessage({type:'init-error',error:e.message});
   else self.postMessage({id:m.id,engineVersion:m.engineVersion,error:e.message});
 }
};
