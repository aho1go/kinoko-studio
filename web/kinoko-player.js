/* Kinoko Studio artwork rig. No audio processing or dependencies. */
(function(global){
'use strict';
global.mountKinokoIcon=function(root,audio,{images,performance=()=>null}={}){
 const names=['still','rightArm','leftArm','body','cymbal'];
 const art=Object.fromEntries(names.map(name=>{
   const img=new Image();img.alt='';img.draggable=false;img.src=images[name];
   Object.assign(img.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
   return [name,img];
 }));
 Object.assign(root.style,{position:'relative',aspectRatio:'1',isolation:'isolate',overflow:'hidden',background:'#f3dfd0'});
 const sweat=new Image();
 sweat.alt='';sweat.draggable=false;
 sweat.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path d="M128 139c.3-3 3-6.7 4-9.3 1.1 2.6 3.7 6.1 3.9 9.1.3 4.8-7.9 5.6-7.9.2z" fill="#74c9e5" stroke="#426c8c" stroke-width="1.3"/><path d="M130 139.4c0-.9.6-1.8 1-2.5" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="1.1"/></svg>');
 Object.assign(sweat.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',visibility:'hidden'});
 root.replaceChildren(art.still,art.rightArm,art.leftArm,art.body,art.cymbal,sweat);
 art.rightArm.style.transformOrigin='29.2% 74.4%';
 art.leftArm.style.transformOrigin='67.8% 74.4%';
 art.cymbal.className='kinoko-cymbal';
 art.cymbal.style.transformOrigin='49.6% 60.8%';
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 let raf=0, playing=false, generating=false, shown=null, previous=null, normal=[], accents=[], effort=[];
 const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
 const smooth=x=>(x=clamp(x,0,1),x*x*(3-2*x));
 const strength=e=>clamp(e.effective??e.v??.5,.16,1);
 const chronological=xs=>(xs??[]).filter(e=>Number.isFinite(e.t)).sort((a,b)=>a.t-b.t);
 function readTrace(trace){
   normal=chronological(trace?.normal);
   accents=chronological(trace?.accents).map(e=>{
     const next=normal.find(q=>q.t>e.t+.018);
     // Recover sooner when more strokes are scheduled; let a lone accent linger.
     return {...e,release:next?clamp(next.t-e.t,.06,.56):.56};
   });
   effort=[];
   const roll=normal.filter(e=>e.hand===0||e.hand===1);
   let i=0,sum=0;
   for(let j=0;j<roll.length;j++){
     const t=roll[j].t;
     sum+=strength(roll[j]);
     while(t-roll[i].t>.43)sum-=strength(roll[i++]);
     const n=j-i+1,span=t-roll[i].t,prior=effort[effort.length-1];
     const held=prior&&t-prior.last<=.17;
     // Compare actual stroke force and cadence, not the WAV's master output gain.
     if(n<5||span<=0||(n-1)/span<(held?12:14)||sum/n<(held?.63:.70))continue;
     if(held)prior.last=t;
     else effort.push({start:t,last:t});
   }
 }
 function sweatAt(t){
   for(const e of effort){
     if(t>=e.start&&t<=e.last+.23)
       return smooth((t-e.start)/.09)*(1-smooth((t-e.last-.06)/.17));
   }
   return 0;
 }
 function setSweat(amount){
   sweat.style.opacity=amount.toFixed(3);
   sweat.style.visibility=amount>.02?'visible':'hidden';
   root.dataset.sweat=amount>.02?'on':'off';
 }
 const setPose=pose=>{
   if(pose===shown)return;shown=pose;
   art.still.style.visibility=pose==='rest'?'visible':'hidden';
   for(const n of names.slice(1))art[n].style.visibility=pose==='rest'?'hidden':'visible';
   if(pose!=='playing'){
     setSweat(0);root.dataset.accent='off';
     for(const n of ['rightArm','leftArm','cymbal'])art[n].style.transform='';
   }
   root.dataset.pose=pose;
 };
 const resting=()=>{
   const audible=!audio.paused&&!audio.ended&&Boolean(performance());
   setPose(generating&&!reduce.matches&&!audible?'generating':'rest');
 };
 function animate(){
   raf=0;
   if(!playing||reduce.matches||audio.paused||audio.ended){resting();return;}
   const data=performance(), t=audio.currentTime, trace=data?.strikeTrace;
   if(!data){resting();raf=requestAnimationFrame(animate);return;}
   if(trace!==previous){
     previous=trace;
     readTrace(trace);
   }
   let lift=[0,0], sway=0, last=-Infinity;
   const hit=(e,hand,v)=>{
     const dt=t-e.t;
     if(dt<-.044||dt>1.1)return;
     if(dt>=0)last=Math.max(last,e.t);
     if(dt>=-.044&&dt<.11){
       const w=dt<0?1+dt/.044:Math.pow(Math.max(0,1-dt/.11),2);
       lift[hand]=Math.max(lift[hand],w*(10+23*v));
     }
     if(dt>=0)sway+=(hand===1?1:-1)*(.38+.77*v)*Math.exp(-dt*4.7)*Math.sin(dt*2*Math.PI*2.5);
   };
   if(trace&&!trace.reference){
     for(const e of normal)hit(e,e.hand===1?1:0,strength(e));
   }else if(Number.isFinite(data.stop)&&t<=data.stop){
     const ph=t*6*Math.PI;
     lift=[13*Math.max(0,-Math.sin(ph)),13*Math.max(0,Math.sin(ph))];
     sway=1.8*Math.sin(t*3*Math.PI);
     last=t;
   }
   let accent=0, accentAngle=0;
   for(const e of accents){
     const dt=t-e.t;
     if(dt<-.12||dt>1.1)continue;
     if(dt>=0){
       last=Math.max(last,e.t);
       sway+=.88*Math.exp(-dt*5)*Math.sin(dt*2*Math.PI*2.3);
     }
     const w=dt<0?smooth((dt+.12)/.04):1-smooth(dt/e.release);
     if(w>accent){
       accent=w;
       // Brief wind-up, a downstroke at the actual impact, then a slow lift.
       accentAngle=dt<0?14-42*smooth((dt+.034)/.034):-28;
     }
   }
   // Both mallets move down at impact. Ease back to independent roll strokes.
   if(accent>0)lift=lift.map(v=>v+(accentAngle-v)*accent);
   if(trace&&!trace.reference&&Number.isFinite(last))sway+=.9*Math.sin(t*2*Math.PI*1.65)*Math.exp(-(t-last)*5);
   const live=t-last<1.05||lift[0]>.15||lift[1]>.15;
   setPose(live?'playing':'rest');
   root.dataset.accent=accent>.02?'on':'off';
   setSweat(live&&trace&&!trace.reference?sweatAt(t):0);
   art.rightArm.style.transform='rotate('+lift[1].toFixed(3)+'deg)';
   art.leftArm.style.transform='rotate('+(-lift[0]).toFixed(3)+'deg)';
   art.cymbal.style.transform='rotate('+Math.max(-4,Math.min(4,sway*2.1)).toFixed(3)+'deg)';
   raf=requestAnimationFrame(animate);
 }
 function halt(){playing=false;cancelAnimationFrame(raf);raf=0;resting();}
 function start(){playing=true;if(!raf)animate();}
 const replay=()=>{if(playing&&!raf)animate();};
 const events={playing:start,pause:halt,ended:halt,emptied:halt,waiting:halt,seeking:halt,seeked:()=>{if(!audio.paused&&!audio.ended)start();}};
 for(const [name,fn] of Object.entries(events))audio.addEventListener(name,fn);
 function motionChange(){if(reduce.matches){cancelAnimationFrame(raf);raf=0;resting();} else if(playing)replay();else resting();}
 if(reduce.addEventListener)reduce.addEventListener('change',motionChange);
 else reduce.addListener?.(motionChange);
 resting();
 if(!audio.paused&&!audio.ended)start();
 return {setGenerating(value){generating=Boolean(value);if(shown!=='playing')resting();},detach(){generating=false;halt();for(const [name,fn] of Object.entries(events))audio.removeEventListener(name,fn);if(reduce.removeEventListener)reduce.removeEventListener('change',motionChange);else reduce.removeListener?.(motionChange);}};
};
})(window);
