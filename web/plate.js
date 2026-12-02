/* Browser port of the WAV plate v0.5 (48 kHz audition engine). */
const START=.17, DEFAULT_TAIL_SECONDS=6.25;
const defaults={
  bpm:120, beats:7, strengthStart:30, strengthEnd:92, strengthAt:6, blendBegin:0, blendReach:7, damp:0,
  sfz:0, finishMode:1, finishGap:42, finishRock:38, sfzGain:-9, accentOn:0, accentBeat:1.5, accentRes:35, linkedPitch:1, accentHPF:0, accentLPF:0, accentHPQ:.707, accentLPQ:.707, singleVelocity:96, decay:1, size:20, position:0, linkedHands:1, leftStrike:-72, rightStrike:72, handSpread:72, drift:63, deep:28, amount:72, high:0,
  ring:76, ringEnd:76, speedStart:10.7, speedEnd:16.8, tone:72, coupling:30, body:68, swell:48, variation:66,
  width:46, memory:55, contact:62, rocking:34, gain:-7, mallet:0, wrap:0, malletCore:0, ppPress:0, cupSize:0, accentTouch:0, accentTail:1, sampleTail:0
};
const lerp=(a,b,t)=>a+(b-a)*t;
const limit=(v,a,b)=>Math.min(b,Math.max(a,v));
const sc=(a,b,v)=>curve((v-a)/(b-a));
const exactDryKeys=['size','position','linkedHands','leftStrike','rightStrike','handSpread','ring','ringEnd','speedStart','speedEnd','tone','coupling','body','swell','variation','width','memory','contact','rocking','gain','mallet','wrap','malletCore','ppPress','cupSize'];
function loadCwb1(buf){
  const d=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  if(d.getUint32(0,false)!==0x43574231)throw Error('bad CWB1');
  let a=4;
  return Array.from({length:3},()=>{
    const n=d.getUint32(a,true);a+=4;
    if(n<48001||n>480000||a+4*n>buf.byteLength)throw Error('invalid sample data');
    const raw=new Float32Array(n*2);
    for(let i=0;i<n*2;i++,a+=2)raw[i]=d.getInt16(a,true)/32768;
    return bandPartition(raw);
  });
}
// CWB2 holds the original VCSL WAVs; CWB1 is the synthetic test fixture.
function loadPlate(buf){
  const d=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  if(d.byteLength<4||d.getUint32(0,false)!==0x43574232)return loadCwb1(buf);
  // The same external-WAV decoder used when auditioning the samples individually.
  // Every tap of the roll uses mp. The separate fff sample is only for an accent.
  let at=4;
  function take(){
    if(at+4>d.byteLength)throw Error('invalid CWB2 length');
    const n=d.getUint32(at,true);at+=4;
    if(n<44||n>d.byteLength-at)throw Error('invalid CWB2 WAV');
    const wav=buf.subarray(at,at+n);at+=n;
    return wav;
  }
  const roll=take(), ff=take();
  if(at!==d.byteLength)throw Error('unexpected bytes after CWB2');
  const bank=externalWav(roll);
  bank.accent=externalWav(ff)[2];
  return bank;
}
function bandPartition(raw){
    const n=raw.length/2;
    const filters=[700,1700,4100].map(hz=>{
      const s=raw.slice();
      for(let pass=0;pass<2;pass++){
        const lp=filter(hz);
        for(let k=0;k<n;k++){const i=2*(pass?n-1-k:k);s[i]=lp(s[i],0);s[i+1]=lp(s[i+1],1);}
      }return s;
    });
    const f=new Float32Array(n*8);
    for(let i=0;i<raw.length;i++){
      const j=((i>>1)*8)+(i%2);
      f[j]=filters[0][i];f[j+2]=filters[1][i]-filters[0][i];
      f[j+4]=filters[2][i]-filters[1][i];f[j+6]=raw[i]-filters[2][i];
    }
    return {n,f,raw};
}
const beatSec=p=>60/p.bpm;
const isSingle=p=>p.beats===0;
const stopTime=p=>START+p.beats*beatSec(p);
const renderFrames=p=>Math.ceil((stopTime(p)+(p.damp===2&&!isSingle(p)?1.0:p.damp===1&&!isSingle(p)?2.0:DEFAULT_TAIL_SECONDS*Math.max(1,p.decay)))*RATE);
const blendBounds=p=>[START+Math.min(p.beats,p.blendBegin)*beatSec(p),START+Math.min(p.beats,Math.max(p.blendBegin,p.blendReach))*beatSec(p)];
const strengthTime=p=>START+Math.min(p.beats,p.strengthAt)*beatSec(p);
function forceAt(p,time){
  const end=strengthTime(p);
  return lerp(p.strengthStart,p.strengthEnd,end<=START?1:limit((time-START)/(end-START),0,1))/127;
}
function blendAtTime(p,time){
  if(isSingle(p))return p.ring/100;
  const [a,b]=blendBounds(p);
  return lerp(p.ring,p.ringEnd,time<a?0:b<=a?1:curve((time-a)/(b-a)))/100;
}
const platePlaybackRate=p=>Math.pow(20/p.size,.42);
function handPositions(p){
  if(!p.linkedHands)return [p.leftStrike/100,p.rightStrike/100];
  const c=p.position/100, d=Math.min(p.handSpread/100,1-Math.abs(c));
  return [c-d,c+d];
}
function rollSpeedTarget(p,time){
  const end=stopTime(p)-START;
  if(end<=0)return p.speedEnd;
  return lerp(p.speedStart,p.speedEnd,limit((time-START)/end,0,1));
}
// Wrap coefficients and bell response are musical approximations, not measured constants.
const wrapProfiles=[
  {attack:1,offset:0,cut:1,damp:1,low:1,mid:1,coreStart:.61,coreEnd:.99},
  {attack:.79,offset:-.047,cut:1.19,damp:.73,low:.96,mid:1.15,coreStart:.56,coreEnd:.95},
  {attack:1.22,offset:.025,cut:.80,damp:1.35,low:1.13,mid:.96,coreStart:.73,coreEnd:1.08}
];
function articulation(p,v){
  const m=wrapProfiles[p.wrap??0];
  return {m,press:(p.ppPress??0)/100*(1-sc(.18,.58,v)),core:Math.pow(sc(m.coreStart,m.coreEnd,v)*(p.malletCore??0)/100,2)};
}
function bellColor(p,pos){
  const c=(p.cupSize??0)/50,k=.24+.76*(1-Math.abs(pos));
  return [1-.24*c*k,1+.18*c*k,1+.23*c*k,1-.17*c*k];
}
function roll(bank,p,eventsOnly=false,progress,look=null){
  const f=RATE, dt=1/f, dur0=stopTime(p), n=eventsOnly?Math.round(dur0*f):renderFrames(p), output=Array.from({length:2},()=>new Float32Array(n));
  const tone=p.tone/100,variation=p.variation/100,width=p.width/100,
    coupling=p.coupling/100,memory=p.memory/100,contact=p.contact/100,rock=p.rocking/100,body=p.body/100,swell=p.swell/100;
  const speed=platePlaybackRate(p), hard=p.mallet/2, timed=handPositions(p);
  const steady=Math.pow(10,p.gain/20), impulseD=Math.exp(-.002/(.15+.46*memory));
  const ca=1-Math.exp(-dt/.0045);
  const dampCoeffs=[.007,.014,.029,.073],shineCoeffs=[0,.07,.36,.49];
  let tilt=0,tv=0,impact=0,phase=1,timing=1,bloom=0,rollStep=0;
  let motionGain=0,motionStep=0;
  const motion=[{x:0,v:0},{x:0,v:0}], bandGain=new Float64Array([1,1,1,1]),bandStep=new Float64Array(4);
  // Preserve the existing roll, only letting the very last regular hits ring out
  // from their own recordings after stop. Choke playback is unchanged.
  const keepSampleTail=!!p.sampleTail&&!p.damp&&!eventsOnly;
  const voices=[],pending=[],taps=[];
  let rng=0x5e7c9ea3;
  const rand=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return (rng&0xffffff)/16777216};
  function strike(pos, vel, at, hand){
    const ring=blendAtTime(p,at*dt);
    const v=limit(vel-.024*pos*tv*rock,.005,1.15);
    const {m,press,core}=articulation(p,v), bell=bellColor(p,pos);
    tv=limit(tv+3.3*pos*v*rock,-10,10);
    for(const w of voices)for(let j=0;j<4;j++)w.target[j]*=1-contact*(1-.35*hard)*(.42+.58*(1-Math.min(v,1)))*dampCoeffs[j]*(j>=2?m.damp*(1+.55*press):1)*(1-.30*core);
    impact=Math.min(9,impact+.62*v*v);
    motion[0].v=limit(motion[0].v+v*(2.8+2.3*pos),-7,7);
    motion[1].v=limit(motion[1].v+v*(-1.2+3.1*pos),-7,7);
    const layer=v+.07*variation*(rand()-.5)<.48?0:v<.72?1:2;
    const clip=bank[layer],start=limit(lerp(.36,lerp(.65,.50,hard),ring)+m.offset-.018*core-(.075+.068*hard)*v+.37*variation*(rand()-.5),.10,.88);
    const dur=lerp(.40,1.42,ring)+.16*Math.min(v,1),from=Math.floor(start*f)*(clip.external?Math.min(1,(clip.real/f)*.8):1);
    const offset=Math.floor(from);
    let sum=0;
    for(let j=0;j<64;j++){
      const at=Math.min(clip.n-1,offset+1300+j*81)*8;
      for(let c=0;c<2;c++){const x=clip.f[at+c]+clip.f[at+2+c]+clip.f[at+4+c]+clip.f[at+6+c];sum+=x*x;}
    }
    const amp=.068*Math.pow(v,1.50)/Math.max(.015,Math.sqrt(sum/128))*(clip.external?clip.strength:1);
    const bright=limit(.36+.47*v+.008+(.18*hard)+.06*Math.abs(pos),.1,1.25);
    const pan=.10*width*pos;
    const soft=1-sc(.48,.99,v);
    const extra=Math.max(0,(tone-1)/.60);
    const baseCut=lerp(870,13500,Math.pow(Math.min(v,1),1.75))*(1+.30*hard)*Math.pow(.37,extra*soft);
    const cut=Math.min(.43*f,(baseCut*m.cut+core*Math.max(0,13200-baseCut*m.cut))*(1-.53*press));
    voices.push({
      file:clip.f,max:clip.n-1,cur:offset,age:0,dur:Math.min((clip.n-1-offset)/(f*speed),dur),amp,
      late:keepSampleTail&&at*dt>=dur0-.25, realEnd:Math.min(clip.n-1,clip.real??clip.n-1),
      attack:lerp(lerp(.019,.007,hard),lerp(.093,.051,hard),ring)*(1-.26*Math.min(v,1))*m.attack*(1+.43*press)*(1-.56*core),release:lerp(.087,.36,ring),
      pan:[1-pan,1+pan],colour:[m.low*(1+.28*press)*bell[0],(.79+.22*bright)*bell[1],(.42+.71*bright)*m.mid*bell[2],(.16+.92*bright)*bell[3]],
      core,transient:core>0?clip.raw:null,transientTime:0,
      lp1:new Float64Array(8),lp2:new Float64Array(8),touch:[1,1,1,1],target:[1,1,1,1],
      dry:1-Math.min(1,tone)*soft,lk:1-Math.exp(-2*Math.PI*cut*dt),
      decay:1,lowDecay:1,tau:lerp(.13,.86,ring), advance:0, lowAdvance:0
    });
    const w=voices[voices.length-1];w.advance=Math.exp(-dt/w.tau);w.lowAdvance=Math.exp(-dt/(1.85*w.tau));
    taps.push({t:at*dt,p:pos,blend:ring,v:vel,effective:v,hand});
  }
  const frame=new Float64Array(8),texture=new Float64Array(8);
  let sustain=1;
  const cutoffFrame=Math.round(dur0*f);
  const linked=linkedFinish(p);
  const lastRegularFrame=cutoffFrame-(linked?Math.round(p.finishGap*f/1000):0);
  const finishing=linked&&p.finishRock>0&&!eventsOnly;
  const finishBody=finishing?new Float32Array(Math.min(Math.max(0,n-cutoffFrame),Math.round(f*3))):null;
  let nextProgress=12000;
  progress?.(0);
  for(let i=0;i<n;i++){
    const t=i*dt;
    if(i>=lastRegularFrame&&pending.length)pending.length=0;
    if(finishing&&i===cutoffFrame){
      const push=p.finishRock/100*Math.pow(10,(p.sfzGain+9)/32),pos=p.position/100;
      // Move the same plate already ringing, without starting a new oscillator.
      tv=limit(tv+push*(pos<0?-1:1)*(1.7+2.8*Math.abs(pos)),-10,10);
      impact=Math.min(9,impact+.64*push);
      motion[0].v=limit(motion[0].v+push*(3.4+1.8*pos),-7,7);
      motion[1].v=limit(motion[1].v-push*(1.2-2.1*pos),-7,7);
    }
    if(i>=Math.round(START*f)&&i<lastRegularFrame){
      if(phase>=1){
        phase-=1;
        const hand=rollStep++%2,pos=timed[hand],vel=forceAt(p,t);
        const delay=Math.floor(f*limit(tilt*pos*rock*.019,0,.012));
        if(delay>1)pending.push({i:i+delay-1,pos,vel,hand});else strike(pos,vel,i,hand);
        timing=1+.055*(rand()-.5);
      }
      phase+=rollSpeedTarget(p,t)*timing*dt;
    }
    for(let j=0;j<pending.length;j++)if(i>=pending[j].i){
      const a=pending.splice(j--,1)[0];strike(a.pos,a.vel,i,a.hand);
    }
    const stretch=p.decay===1||t<=dur0?1:lerp(1,p.decay,sc(0,.115,t-dur0));
    if(p.decay<1&&t>dur0)sustain*=Math.exp(-dt*sc(0,.095,t-dur0)*(1/p.decay-1)*3.75);
    frame.fill(0);texture.fill(0);
    for(let q=0;q<voices.length;q++){
      const w=voices[q], extend=w.late&&i>=cutoffFrame&&w.cur<w.realEnd;
      if(w.cur>=w.max || (w.age>=w.dur&&!extend)){voices.splice(q--,1);continue;}
      const i0=Math.floor(w.cur),a=w.cur-i0;
      let envelope=sc(0,w.release,w.dur-w.age);
      if(extend){
        const sourceEnv=sc(0,.24,(w.realEnd-w.cur)/(f*speed));
        const mix=.9*sc(0,.22,(i-cutoffFrame)*dt);
        envelope+=mix*Math.max(0,sourceEnv-envelope);
      }
      const k=w.amp*sc(0,w.attack,w.age)*envelope;
      for(let j=0;j<4;j++){
        w.touch[j]+=ca*(w.target[j]-w.touch[j]);
        const decay=lerp(w.decay,w.lowDecay,j===0?body:j===1?.26*body:0);
        const power=k*decay*w.colour[j]*w.touch[j];
        for(let c=0;c<2;c++){
          const h=2*j+c,x=lerp(w.file[8*i0+h],w.file[8*(i0+1)+h],a);
          w.lp1[h]+=w.lk*(x-w.lp1[h]);w.lp2[h]+=w.lk*(w.lp1[h]-w.lp2[h]);
          const lev=power*w.pan[c];frame[h]+=lev*lerp(w.lp2[h],x,w.dry);
          if(j>=1)texture[h]+=lev*(x-.45*w.lp2[h]);
        }
      }
      // Blend only a few milliseconds of the same sample's natural attack, never a repeated ff overlay.
      if(w.transient&&w.transientTime<.019){
        const i=Math.floor(w.transientTime*f*speed)*2;
        if(i+1<w.transient.length){
          const envelope=curve(w.transientTime/.0016)*(1-sc(.005,.019,w.transientTime));
          const g=.14*w.core*Math.min(1,w.amp)*envelope;
          frame[6]+=g*w.transient[i];frame[7]+=g*w.transient[i+1];
        }
        w.transientTime+=dt;
      }
      const age=dt/(stretch>1?stretch:1);
      w.cur+=speed;w.age+=age;
      w.decay*=age===dt?w.advance:Math.exp(-age/w.tau);
      w.lowDecay*=age===dt?w.lowAdvance:Math.exp(-age/(1.85*w.tau));
    }
    const shine=coupling*bloom*bloom;motionGain+=motionStep;
    if(finishBody&&i>=cutoffFrame&&i-cutoffFrame<finishBody.length){
      const t=(i-cutoffFrame)*dt, limitIn=curve(t/.055), limitOut=curve((finishBody.length-(i-cutoffFrame))/(.28*f));
      finishBody[i-cutoffFrame]=limit((.6*motionGain+.22*tilt)*p.finishRock/100*limitIn*limitOut,-.28,.28);
    }
    let left=0,right=0;
    for(let j=0;j<4;j++){
      bandGain[j]+=bandStep[j];
      const bw=j===0?(1+.55*body)*(1+motionGain):j===1?(1+.165*body)*(1+.38*motionGain):1;
      left+=frame[j*2]*bandGain[j]*bw+texture[j*2]*shine*shineCoeffs[j];
      right+=frame[j*2+1]*bandGain[j]*bw+texture[j*2+1]*shine*shineCoeffs[j];
    }
    output[0][i]=left*steady*sustain;output[1][i]=right*steady*sustain;
    if(i%96===95){
      if(progress&&i+1===nextProgress){progress((i+1)/n);nextProgress+=12000;}
      impact*=impulseD;tv=limit(tv+(-225*tilt-5*tv)*.002,-10,10);tilt=limit(tilt+tv*.002,-1,1);
      const b=sc(.45+.105*(p.cupSize??0)/50,1.55+.105*(p.cupSize??0)/50,impact);
      bloom+=(1-Math.exp(-.002/(b>bloom?.105:.16+.55*memory)))*(b-bloom);
      for(let j=0;j<4;j++)bandStep[j]=.17*((j===2?1+.18*coupling*bloom:j===3?1+.12*coupling*bloom:1)-bandGain[j])/96;
      for(let j=0;j<2;j++){
        const m=motion[j],w=2*Math.PI*(j===0?2.3:4.7);
        m.v+=(-w*w*m.x-(j===0?3.1:4.4)*m.v)*.002;m.x+=m.v*.002;
      }
      const wave=.45*swell*limit(5.8*motion[0].x+5.1*motion[1].x,-1,1)*(.22+.78*sc(.14,1.1,impact));
      motionStep=(wave-motionGain)/96;
      // #166: observation only. Time, bloom, Roll Shimmer, upper band gains and plate motion, every 10 ms.
      if(look&&(i+1)%480===0)look.roll.push((i+1)*dt,bloom,coupling*bloom*bloom,bandGain[2],bandGain[3],motionGain);
    }
  }
  return {output,taps,finishBody};
}
function singleStrike(bank,p){
  const strength=p.singleVelocity/127, i0=Math.round(START*RATE);
  const clip=bank[strength<.48?0:strength<.72?1:2];
  const x=clip.raw, n=clip.real??x.length/2;
  const speed=platePlaybackRate(p);
  const out=Array.from({length:2},()=>new Float32Array(renderFrames(p)));
  const v=Math.pow(strength,.9)*Math.pow(10,(p.gain+7)/20)*.43;
  const hardness=p.mallet/2, p0=p.position/100;
  const soften=1-sc(.42,.98,strength);
  const extra=Math.max(0,(p.tone-100)/60);
  const {m,press,core}=articulation(p,strength), bell=bellColor(p,p0);
  const cut0=lerp(1650,14700,strength)*(1+.25*hardness)*Math.pow(.45,extra*soften);
  const cut=limit((cut0*m.cut+core*Math.max(0,14500-cut0*m.cut))*(1-.50*press),400,20000);
  const lp=filter(cut),wet0=(1-.36*hardness)*Math.min(1,p.tone/100)*(.30+.70*soften);
  const wet=limit((wet0+(1-wet0)*.75*press)*(1-.58*core),0,1);
  const extraBody=bell[0]*m.low*(1+.22*press)-1, mid=p.wrap||p.cupSize?filter(2900):null;
  const midGain=(m.mid-1)*.52+(bell[2]-1)*.7; const rampIn=40*m.attack*(1+3.7*press)*(1-.47*core);
  const pan=.10*p.width/100*p0;
  const body=filter(700), bodyGain=(p.body-68)/140;
  for(let i=0;i0+i<out[0].length;i++){
    const q=i*speed,k=Math.floor(q);
    if(k+1>=n)break;
    const beta=q-k, ramp=curve((i+1)/rampIn)*curve((n-q)/720);
    const short=p.decay<1?Math.exp(-i/RATE*(1/p.decay-1)*1.6):1;
    for(let c=0;c<2;c++){
      const dry=lerp(x[2*k+c],x[2*k+2+c],beta);
      const low=body(dry,c);
      const voice=lerp(dry,lp(dry,c),wet)+(bodyGain+extraBody)*low+(mid?midGain*(mid(dry,c)-low):0);
      out[c][i0+i]=v*ramp*short*(c===0?1-pan:1+pan)*voice;
    }
  }
  return {dry:out,taps:[{t:i0/RATE,p:p0,v:strength,effective:strength,hand:null}],stop:START};
}
function dryStage(bank,p,progress,look=null){
  if(isSingle(p)){progress?.(0);return singleStrike(bank,p);}
  const r=roll(bank,p,false,progress,look);
  return {dry:r.output,taps:r.taps,stop:stopTime(p),finishBody:r.finishBody};
}
// Accent timing is expressed in frames so coincident end and in-roll accents are one hit.
function accentFrames(p){
  if(isSingle(p))return [];
  const end=Math.round(stopTime(p)*RATE), frames=new Set();
  if(p.sfz)frames.add(end);
  if(p.accentOn&&p.accentBeat<=p.beats)frames.add(Math.round((START+p.accentBeat*beatSec(p))*RATE));
  return [...frames].sort((a,b)=>a-b);
}
function linkedFinish(p){
  return !!p.finishMode&&accentFrames(p).includes(Math.round(stopTime(p)*RATE));
}
// Render a filtered ff clip from its onset. Only a short piece drives the modal bank;
// leave the recorded tail in the direct path instead of exciting the modes twice.
function forAccent(p,clip,max,cb){
  if(!clip?.raw)return;
  const raw=clip.raw, sourceLength=clip.real??raw.length/2, speed=platePlaybackRate(p);
  const len=Math.ceil(sourceLength/speed),n=Math.min(len,max);
  const amp=Math.pow(10,p.sfzGain/20)*Math.pow(10,(p.gain+7)/20);
  const hi=p.accentHPF>0?filter(p.accentHPF,true,p.accentHPQ??.707):null;
  const lo=p.accentLPF>0?filter(p.accentLPF,false,p.accentLPQ??.707):null;
  for(let i=0;i<n;i++){
    const g=amp*curve((i+1)/48)*curve((n-i)/960);
    const q=i*speed,j=Math.floor(q),a=q-j;
    for(let c=0;c<2;c++){
      let strike=speed===1?raw[2*i+c]:lerp(raw[2*j+c],j+1<sourceLength?raw[2*j+2+c]:0,a);
      if(hi)strike=hi(strike,c);
      if(lo)strike=lo(strike,c);
      cb(i,c,strike*g);
    }
  }
}
function addAccentExcitation(dry,p,clip,frames=accentFrames(p)){
  if(!frames.length||!p.accentRes||!p.amount||!clip?.raw)return dry;
  const input=dry.map(ch=>ch.slice());
  const duration=Math.round(.105*RATE), send=p.accentRes/100;
  for(const frame of frames)forAccent(p,clip,Math.min(input[0].length-frame,duration),(i,c,x)=>{
    input[c][frame+i]+=send*x*(1-curve((i/RATE-.018)/.087));
  });
  return input;
}
const protectThreshold=.92;
function applyOutputGuard(ch,i,v){
  const a=Math.abs(v)-protectThreshold;
  ch[i]=Math.sign(v)*(protectThreshold+.078*a/(.078+a));
  return Math.abs(v)/Math.abs(ch[i]);
}
const protectionStage=(exceeded,ratio)=>({exceeded,maxReductionDb:20*Math.log10(ratio)});
// Sample peak of the final floating-point result, after both guards, optional
// tail continuation and damping. It is neither a true-peak estimate nor a dB sum.
function withOutputProtection(r){
  let peak=0;
  for(const ch of r.audio)for(let i=0;i<ch.length;i++)peak=Math.max(peak,Math.abs(ch[i]));
  return {...r,outputProtection:{resonance:r.resonanceProtection,
    accent:r.accentProtection??null,peak}};
}
function resonanceStage(bank,stage,p,clip,frames=accentFrames(p),capture=false,progress,look=null){
  const {dry,taps,stop}=stage;
  const analysis={highAt:null,capture,control:look?look.control:null};
  const wet=synthesize(addAccentExcitation(dry,p,clip,frames),p.drift/100,p.deep/100,p.amount/100,p.high,null,p.decay,p.size,stop,bank.profile,p.amount>0?analysis:null,!!p.linkedPitch,p.cupSize??0,progress);
  const mixed=mixAudio(dry,wet,1.96696);
  if(look)look.layers={roll:dry,resonance:wet,gain:1.96696};
  diffuseRollTail(dry,mixed,p,stop);
  if(p.decay<1){
    for(let i=Math.round(stop*RATE);i<mixed[0].length;i++){
      const t=i/RATE-stop;
      const m=Math.exp(-t*sc(0,.18,t)*(1/p.decay-1)*1.6);
      for(let c=0;c<2;c++)mixed[c][i]*=m;
    }
  }
  // A soft guard protects extreme combinations only.
  let exceeded=0,ratio=1;
  for(const ch of mixed)for(let i=0;i<ch.length;i++)if(Math.abs(ch[i])>protectThreshold){
    exceeded++;
    ratio=Math.max(ratio,applyOutputGuard(ch,i,ch[i]));
  }
  return {audio:mixed,dry,taps,stop,highAt:analysis.highAt,modalTrace:analysis.trace??null,finishBody:stage.finishBody,
    resonanceProtection:protectionStage(exceeded,ratio)};
}

// Reconstruct only the quiet broad-band finish of the final sample. This is a
// level/slope-matched continuation, not a simulation of physical turbulence.
function continueAccent(p,clip,frame,out){
  if(!p.accentTail||p.damp||!clip?.raw)return null;
  const f=RATE,raw=clip.raw,real=clip.real??raw.length/2,speed=platePlaybackRate(p);
  const end=Math.ceil(real/speed), after=out[0].length-frame-end;
  if(end<1.2*f||after<.25*f)return null;
  const cross=Math.round(.13*f);
  const duration=limit(1.65*p.decay,.8,3.6);
  const n=Math.min(after,Math.round(f*duration)), fadeOut=.42*f;
  const avg=Math.round(.20*f), earlier=Math.round(.52*f);
  const anchor=end-Math.round(.039*f), start=anchor-earlier-avg-Math.round(.045*f);
  const filters=(lo,hi)=>{
    const a=filter(lo,true), b=filter(lo,true), c=filter(hi), d=filter(hi);
    return (x,k)=>d(c(b(a(x,k),k),k),k);
  };
  const bands=[[1700,3950],[3950,6100],[6100,8700],[8700,11700],[11700,15900]];
  const inputHP=p.accentHPF>0?filter(p.accentHPF,true,p.accentHPQ??.707):null;
  const inputLP=p.accentLPF>0?filter(p.accentLPF,false,p.accentLPQ??.707):null;
  const analysis=bands.map(([a,b])=>({f:filters(a,b),prior:[0,0],recent:[0,0],window:[new Float32Array(anchor-start),new Float32Array(anchor-start)]}));
  for(let i=start;i<anchor;i++){
    const q=i*speed,k=Math.floor(q),fpart=q-k;
    for(let c=0;c<2;c++){
      let x=lerp(raw[k*2+c],raw[Math.min(k+1,real-1)*2+c],fpart);
      if(inputHP)x=inputHP(x,c);if(inputLP)x=inputLP(x,c);
      for(const b of analysis){const y=b.f(x,c);b.window[c][i-start]=y;
        if(i>=anchor-avg)b.recent[c]+=y*y;
        else if(i>=anchor-earlier-avg&&i<anchor-earlier)b.prior[c]+=y*y;
      }
    }
  }
  const scale=Math.pow(10,p.sfzGain/20)*Math.pow(10,(p.gain+7)/20);
  let used=false;
  const grain=Math.round(.30*f), hop=Math.round(.19*f), overlap=grain-hop;
  // Retain narrow resonances and stereo relations in the original recording.
  // Stagger overlapping pieces of only the quiet late tail, not any new hit.
  const capture=anchor-start;
  const slots=[0,.83,.33,1,.55,.19,.70,.42].map(x=>Math.round(x*(capture-grain)));
  for(const v of analysis){
    const gain=[0,0], roll=[0,0], gains=slots.map(offset=>v.window.map(ch=>{
      let sq=0;
      for(let i=0;i<grain;i++)sq+=ch[offset+i]*ch[offset+i];
      return Math.sqrt(sq/grain);
    }));
    for(let c=0;c<2;c++){
      const a=Math.sqrt(v.recent[c]/avg)*scale,b=Math.sqrt(v.prior[c]/avg)*scale;
      if(a<2e-6||a>.014||b<1e-6)continue;
      const dbs=limit(20*Math.log10(b/a)/(earlier/f),5,30);
      const slope=Math.max(4,dbs/Math.sqrt(Math.max(.5,p.decay)));
      gain[c]=a*Math.pow(10,-slope*((avg*.5+end-anchor)/f)/20);
      roll[c]=Math.pow(10,-slope/(20*f));
      used=true;
    }
    if(!gain[0]&&!gain[1])continue;
    for(let i=-cross;i<n;i++){
      const t=i+cross, g0=Math.floor(t/hop), j=t-g0*hop, slot=g0%slots.length;
      const last=(slot+slots.length-1)%slots.length;
      const blend=(i<0?curve((i+cross)/cross):1)*curve((n-i)/fadeOut);
      const a=g0>0?curve(j/overlap):1;
      for(let c=0;c<2;c++){
        if(i>=0)gain[c]*=roll[c];
        const f=v.window[c], cur=f[slots[slot]+j]/Math.max(gains[slot][c],1e-6);
        const prev=a<1?f[slots[last]+hop+j]/Math.max(gains[last][c],1e-6):0;
        out[c][frame+end+i]+=blend*(.70*gain[c])*(cur*a+prev*(1-a));
      }
    }
  }
  return used?(frame+end)/f:null;
}
function finalStrike(r,p,clip,frames=accentFrames(p)){
  if(!frames.length||!clip?.raw)return r;
  // The roll/mode buffers keep their original length. Only the direct recording
  // can extend the output; leave intentional mutes and historical DSP alone.
  const recorded=clip.accentRaw;
  if(recorded)clip={raw:recorded,real:recorded.length/2};
  const extend=recorded&&(!p.damp||isSingle(p));
  const n=extend?Math.max(r.audio[0].length,frames[frames.length-1]+Math.ceil(clip.real/platePlaybackRate(p))):r.audio[0].length;
  const out=r.audio.map(ch=>{
    if(n===ch.length)return ch.slice();
    const result=new Float32Array(n);result.set(ch);return result;
  });
  let tailJoin=null,exceeded=0,ratio=1;
  for(const frame of frames){
    const shared=frame===Math.round(r.stop*RATE)?r.finishBody:null;
    const low=shared?filter(720):null;
    const follow=p.accentTouch>0&&frame<Math.round(r.stop*RATE)?r.taps.filter(t=>t.t>frame/RATE+.025):[];
    let loss=0,hit=0;
    const next=follow.map(t=>({i:Math.round(t.t*RATE)-frame,g:(p.accentTouch/100)*(p.contact/100)*(.012+.038*(1-t.v))}));
    const smooth=1-Math.exp(-1/(RATE*.022));let target=0;
    const split=next.length?filter(1250):null;
    forAccent(p,clip,out[0].length-frame,(i,c,x)=>{
      if(split){
        if(c===0){while(hit<next.length&&next[hit].i<=i)target+=next[hit++].g;loss+=smooth*(Math.min(.80,target)-loss);}
        const low=split(x,c);
        x-=loss*(x-.72*low);
      }
      if(low&&i<shared.length)x+=shared[i]*low(x,c);
      const index=frame+i,v=out[c][index]+x;
      if(Math.abs(v)>protectThreshold){exceeded++;ratio=Math.max(ratio,applyOutputGuard(out[c],index,v));}
      else out[c][index]=v;
    });
  }
  const terminal=Math.round(r.stop*RATE);
  if(!recorded&&frames.includes(terminal))tailJoin=continueAccent(p,clip,terminal,out);
  return {...r,audio:out,tailJoin,accentProtection:protectionStage(exceeded,ratio),accentOnsets:frames.filter(f=>f>=0&&f<out[0].length)};
}
// Metadata from the completed render.
function strikeTrace(r,p){
  const terminal=Math.round(r.stop*RATE);
  return {normal:r.taps,
    accents:(r.accentOnsets??[]).map(frame=>({t:frame/RATE,terminal:frame===terminal,gain:p.sfzGain}))};
}

function endDamping(r,p){
  if(!p.damp||isSingle(p))return r;
  const start=Math.round(r.stop*RATE), fade=(p.damp===2?.045:.75)*RATE;
  // Keep the strike itself audible if an optional final hit was requested.
  const lead=accentFrames(p).includes(start)?Math.round(.018*RATE):0, end=start+lead+fade;
  const audio=r.audio.map(x=>{
    const y=x.slice();
    for(let i=start+lead;i<Math.min(end,y.length);i++)y[i]*=1-curve((i-start-lead)/fade);
    y.fill(0,Math.min(y.length,Math.ceil(end)));
    return y;
  });
  return {...r,audio,highAt:r.highAt!==null&&r.highAt<end/RATE?r.highAt:null};
}
function auditionRenderer(capture=false){
  let dryKey='',wetKey='',dry=null,wet=null,dryBank=null,wetClip=null;
  return (bank,p,clip,progress)=>{
    const key=JSON.stringify([p.decay,isSingle(p)?p.singleVelocity:null,p.bpm,p.beats,p.strengthStart,p.strengthEnd,p.strengthAt,p.blendBegin,p.blendReach,p.damp,Boolean(p.sampleTail),p.accentTouch??0,linkedFinish(p)?[p.finishGap,p.finishRock,p.sfzGain]:null,...exactDryKeys.map(k=>p[k])]);
    if(dryBank!==bank||key!==dryKey||!dry){
      dry=dryStage(bank,p,progress?v=>progress('roll',v):undefined);dryBank=bank;dryKey=key;wet=null;
      progress?.('roll',1);
    }else progress?.('roll',1,true);
    const frames=accentFrames(p), send=p.accentRes&&p.amount&&frames.length;
    const wkey=JSON.stringify([p.drift,p.deep,p.amount,p.high,p.linkedPitch,p.cupSize??0,
      send?[frames,p.accentRes,p.sfzGain,p.accentHPF,p.accentLPF,p.accentHPQ,p.accentLPQ]:null]);
    const usedClip=send?clip:null;
    if(wkey!==wetKey||!wet||wetClip!==usedClip){
      wet=resonanceStage(bank,dry,p,clip,frames,capture,progress?v=>progress('resonance',v):undefined);
      wetKey=wkey;wetClip=usedClip;progress?.('resonance',1);
    }else progress?.('resonance',1,true);
    progress?.('finish',0);
    return withOutputProtection(endDamping(finalStrike(wet,p,clip,frames),p));
  };
}
// #166: re-run the same render from scratch, only to look inside it. The inputs and the code
// path are those of auditionRenderer (no cache), so `audio` equals the generated audio exactly.
// The recorded signals and layers are copies or observations; none of them changes the sound.
function inspectRender(bank,p,clip,progress){
  const look={roll:[],control:[],layers:null};
  const frames=accentFrames(p);
  const stage=dryStage(bank,p,progress?v=>progress('roll',v):undefined,look);
  const wet=resonanceStage(bank,stage,p,clip,frames,true,progress?v=>progress('resonance',v):undefined,look);
  const struck=finalStrike(wet,p,clip,frames);
  const r=withOutputProtection(endDamping(struck,p));
  const scale=(x,g)=>x.map(ch=>Float32Array.from(ch,v=>g*v));
  const layers={
    roll:look.layers?scale(look.layers.roll,look.layers.gain):stage.dry.map(ch=>ch.slice()),
    resonance:look.layers?scale(look.layers.resonance,look.layers.gain):null,
    // What the strong-strike stage added, before damping; null without an accent.
    accent:struck.audio===wet.audio?null:struck.audio.map((ch,c)=>Float32Array.from(ch,(v,i)=>v-(wet.audio[c][i]??0)))
  };
  return {audio:r.audio,stop:r.stop,outputProtection:r.outputProtection,modalTrace:r.modalTrace,
    control:{fields:['time','input','stored','releaseContrast','resonanceGain','highBoost'],data:Float32Array.from(look.control)},
    rollTrace:{fields:['time','bloom','shimmer','bandGain2','bandGain3','plateMotion'],data:Float32Array.from(look.roll)},
    layers};
}
// The natural release (#9) extends the diffuse component of the actual roll,
// not the strong-strike WAV or the modal oscillators. No new noise generator.
function diffuseRollTail(dry,mixed,p,stop){
  if(isSingle(p)||p.damp)return;
  const origin=Math.round(stop*RATE),len=dry[0].length,step=Math.round(.23*RATE),grain=2*step;
  const maxEnd=Math.min(len-origin,Math.round(4*Math.min(2,p.decay)*RATE));
  if(origin<grain||maxEnd<=0)return;
  const onset=Math.round(.32*RATE),width=Math.round(.33*RATE);
  if(maxEnd<=onset)return;
  const anchorFrom=origin+Math.round(.10*RATE),anchorTo=Math.min(len,origin+Math.round(.34*RATE));
  if(anchorTo<=anchorFrom)return;
  const preFrom=Math.max(0,origin-Math.round(1.35*RATE));
  const preLen=origin-preFrom;
  const edge=Math.round(.018*RATE);
  if(preLen<grain+edge*2)return;
  const ampLimit=[.23,.37,.34]; // Maximum gain of earlier grains, per band.
  for(const [band,lo,hi,t60] of [[0,1500,4100,2.6],[1,4100,8800,2.8],[2,8800,15600,1.8]]){
    const high=filter(lo,true),low=filter(hi);
    const audio=[new Float32Array(preLen),new Float32Array(preLen)];
    let pre=0,post=0;
    for(let i=preFrom;i<anchorTo;i++)for(let ch=0;ch<2;ch++){
      const v=low(high(dry[ch][i],ch),ch);
      if(i<origin){
        audio[ch][i-preFrom]=v;
        if(i>=origin-grain)pre+=v*v;
      }else if(i>=anchorFrom)post+=v*v;
    }
    const rmsPre=Math.sqrt(pre/(2*grain)),rmsPost=Math.sqrt(post/(2*(anchorTo-anchorFrom)));
    if(rmsPre<1e-7||rmsPost<1e-7)continue;
    const gain=Math.min(ampLimit[band],1.25*rmsPost/rmsPre);
    // Two overlapping raised-cosine grains, with a shared stereo read position.
    // Reorder slices to avoid repeating the last regular strike at fixed intervals.
    const decay=Math.exp(-Math.log(1000)/(RATE*t60*limit(p.decay,.4,2)));
    let envelope=Math.pow(decay,Math.max(0,onset-Math.round(.18*RATE)));
    const sourceRange=Math.max(0,preLen-grain-edge*2);
    const starts=Array.from({length:Math.ceil(maxEnd/step)+1},(_,j)=>
      edge+Math.floor(sourceRange*(((j*619+389)%997)/997)));
    for(let i=onset;i<maxEnd;i++){
      const j=Math.floor(i/step),r=i%step;
      const w=.5-.5*Math.cos(Math.PI*r/step);
      const a=starts[j]+r,b=starts[j-1]+r+step;
      const k=gain*envelope*curve((i-onset)/width)*curve((maxEnd-i)/Math.round(.28*RATE));
      for(let ch=0;ch<2;ch++)mixed[ch][origin+i]+=k*(w*audio[ch][a]+(1-w)*audio[ch][b]);
      envelope*=decay;
    }
  }
}
