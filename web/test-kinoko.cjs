const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const text=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const pending=new Map();let id=0, blobId=0;
const reduce=new EventTarget();reduce.matches=false;
const root={style:{},dataset:{},replaceChildren(...x){this.children=x;}};
const audio=new EventTarget();Object.assign(audio,{currentTime:0,paused:true,ended:false,src:'',pause(){
  if(this.paused)return;
  this.paused=true;this.dispatchEvent(new Event('pause'));
}});
const meter={'output-protection':{dataset:{}},'protection-state':{},
 'protection-reduction':{},'output-sample-peak':{}};
const v=vm.createContext({
 window:{},Image:class{style={}},matchMedia:()=>reduce,kinokoArt:{},
 requestAnimationFrame(fn){pending.set(++id,fn);return id},
 cancelAnimationFrame(i){pending.delete(i)},
 $(id){return {'player':audio,'kinoko-mascot':root,...meter}[id]},
 URL:{createObjectURL:()=>`blob:mock/${++blobId}`, revokeObjectURL(){}}
});
vm.runInContext(text('kinoko-player.js'),v);
v.mountKinokoIcon=v.window.mountKinokoIcon;
// Exercise the wiring used by the app, with a mocked local audio element.
const app=text('app.js');
const srcDeclarations=app.slice(app.indexOf('function showOutputProtection(result)'),app.indexOf('const fftView='));
const playerDeclaration=app.match(/^const player=\$\('player'\);$/m)[0]+'\n';
const mount=app.slice(app.indexOf("const mascot=$('kinoko-mascot');"),app.indexOf('let worker=null'));
const publish=app.slice(app.indexOf('function publish(r,s)'),app.indexOf('function installNext()'));
vm.runInContext(srcDeclarations+playerDeclaration+mount+publish,v);
const r=(hand,t)=>({blob:{},stop:2,strikeTrace:{normal:[{t,hand,effective:.75}],accents:[]}});
v.a=r(1,1);v.b=r(0,1);
v.a.outputProtection={resonance:{exceeded:0,maxReductionDb:0},accent:null,peak:.1};
v.b.outputProtection={resonance:{exceeded:12,maxReductionDb:2.5},accent:null,peak:.96};
v.fftView={set(){},enable(){}};
vm.runInContext('let nextAudio=null;setAudioSource(a,false)',v);
const emit=e=>audio.dispatchEvent(new Event(e));
const pose=()=>[root.dataset.pose,...[1,2,4].map(i=>Number.parseFloat(root.children[i].style.transform?.match(/rotate\((-?[\d.]+)/)?.[1]??'0'))];
const step=t=>{audio.currentTime=t;const funcs=[...pending.values()];pending.clear();funcs.forEach(f=>f());return pose()};
assert.equal(pose()[0],'rest');
assert.equal(meter['protection-state'].textContent,'出力保護：未作動');
audio.paused=false;emit('playing');
assert.deepEqual(step(1).slice(0,3),['playing',27.25,0]);
vm.runInContext('cache=b;publish(b,{p:{}})',v);
assert.deepEqual(step(1).slice(0,3),['playing',27.25,0],'a newly generated WAV is queued; show only the playing WAV');
assert.equal(meter['protection-state'].textContent,'出力保護：未作動','queued audio cannot change output protection');
const tiltA=step(1.06)[3];
vm.runInContext('setAudioSource(b,false)',v);
assert.equal(meter['protection-state'].textContent,'出力保護が作動');
audio.paused=false;emit('playing');
assert.deepEqual(step(1).slice(0,3),['playing',0,-27.25],'switch to B strike trace when B becomes the audio source');
assert(tiltA>step(1.06)[3],'right and left hits deflect the cymbal in opposite directions');
assert.equal(step(2.1)[0],'rest');
audio.currentTime=1;emit('seeking');assert.equal(pose()[0],'rest');emit('seeked');assert.equal(pose()[0],'playing');
reduce.matches=true;reduce.dispatchEvent(new Event('change'));assert.equal(pose()[0],'rest');
reduce.matches=false;reduce.dispatchEvent(new Event('change'));assert.equal(pose()[0],'playing');
audio.pause();assert.equal(pose()[0],'rest');assert.equal(pending.size,0);
audio.paused=false;emit('playing');audio.ended=true;emit('ended');assert.equal(pose()[0],'rest');assert.equal(pending.size,0);
console.log('PASS: audible render vs queued render, A/B directions, seek, tail, reduced motion, pause and end');

// Accent gets a single shared impact and an eased release; the following roll
// resumes its ordinary alternating strokes. These use only the renderer trace.
const use=(normal,accents=[],stop=4,more={})=>{
  v.next={blob:{},stop,strikeTrace:{normal,accents,...more}};
  vm.runInContext('setAudioSource(next,false)',v);
  audio.ended=false;audio.paused=false;emit('playing');
};
const p=(t,hand,effective=.9)=>({t,hand,effective});
use([], [{t:1,terminal:true}]);
assert.equal(step(.875)[0],'rest');
assert.equal(root.dataset.accent,'off');
assert.deepEqual(step(1).slice(0,3),['playing',-28,28],'both mallets strike together at the actual accent time');
assert(step(.945)[1]>8&&step(.945)[2]<-8,'both wind up before the drop');
const releasing=step(1.24);
assert(releasing[1]<-8&&releasing[1]>-28&&releasing[1]===-releasing[2],'both arms have the same eased recovery');
assert(step(1.45)[1]>releasing[1]);
assert.deepEqual(step(1.57).slice(0,3),['playing',0,0]);
assert.equal(root.dataset.sweat,'off','a loud accent alone is not a fast roll');
assert.equal(step(2.11)[0],'rest','no motion in the distant tail');
use([p(1.17,1,.8),p(1.28,0,.8)], [{t:1}]);
assert.deepEqual(step(1).slice(0,3),['playing',-28,28]);
assert.deepEqual(step(1.17).slice(0,3),['playing',28.4,0]);
assert.deepEqual(step(1.28).slice(0,3),['playing',0,-28.4]);
use([], [{t:1}],4);
assert.deepEqual(step(1).slice(0,3),['playing',-28,28],'a known accent also animates without regular strikes');

const rolling=(gap,v)=>Array.from({length:20},(_,i)=>p(.5+i*gap,i%2,v));
use(rolling(.055,.91));
step(1.0);assert.equal(root.dataset.sweat,'on','sufficiently strong AND fast');
step(1.0);assert.equal(root.children[5].style.visibility,'visible');
step(2.0);assert.equal(root.dataset.sweat,'off','no sweat in the audio-only tail');
step(.6);assert.equal(root.dataset.sweat,'off','seeking before threshold avoids stale state');
use(rolling(.055,.33));
step(1.0);assert.equal(root.dataset.sweat,'off','fast but quiet');
use(rolling(.13,.95));
step(1.5);assert.equal(root.dataset.sweat,'off','strong but slow');
use([p(1,null,1)]);
step(1.0);assert.equal(root.dataset.sweat,'off','single hit');
use(rolling(.055,.91));
step(1.0);audio.pause();assert.equal(root.dataset.sweat,'off');
audio.paused=false;emit('playing');step(1.0);
reduce.matches=true;reduce.dispatchEvent(new Event('change'));
assert.equal(root.dataset.pose,'rest');assert.equal(root.dataset.sweat,'off');assert.equal(root.dataset.accent,'off');
console.log('PASS: timed two-arm accent, eased recovery, roll resumption and strong-and-fast sweat');

const generating=value=>vm.runInContext('mascotRig.setGenerating('+value+')',v);
reduce.matches=false;reduce.dispatchEvent(new Event('change'));
audio.ended=false;audio.paused=true;emit('pause');
generating(true);
assert.equal(pose()[0],'generating');
assert.deepEqual(pose().slice(1),[0,0,0],'arms rest and CSS alone moves the cymbal');
assert.equal(root.dataset.sweat,'off');assert.equal(pending.size,0);
reduce.matches=true;reduce.dispatchEvent(new Event('change'));
assert.equal(pose()[0],'rest');
reduce.matches=false;reduce.dispatchEvent(new Event('change'));
assert.equal(pose()[0],'generating');
audio.paused=false;emit('playing');step(1);
assert.notEqual(pose()[0],'generating','replay takes precedence over generation');
audio.pause();
assert.equal(pose()[0],'generating');
generating(false);
assert.equal(pose()[0],'rest');assert.equal(pending.size,0);
console.log('PASS: generation pose, playback priority, paused generation, reduced motion and cleanup');
