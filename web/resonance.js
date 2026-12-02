/* Continuous decay audition. There is deliberately no MIDI release argument. */
const RATE=48000;
// DSP-private: output-shaping math stays inside each engine version, not in the shared UI/WAV helpers.
const clamp=(v)=>Math.min(1,Math.max(0,v));
const curve=(v)=>{const x=clamp(v);return x*x*(3-2*x)};
// The resonance table `modes` comes from factory-modes.js (VCSL fit, #116).
function filterCoefficients(hz,high=false,q=null){
  const w=2*Math.PI*hz/RATE, c=Math.cos(w), a=Math.sin(w)*(q===null||q===.707?.70710678:1/(2*q));
  const b0=(high?1+c:1-c)/(2*(1+a)),b1=b0*(high?-2:2),a1=-2*c/(1+a),a2=(1-a)/(1+a);
  return [b0,b1,a1,a2];
}
function filter(hz,high=false,q=null){
  const [b0,b1,a1,a2]=filterCoefficients(hz,high,q),z1=[0,0],z2=[0,0];
  return (x,ch)=>{const y=b0*x+z1[ch];z1[ch]=b1*x-a1*y+z2[ch];z2[ch]=b0*x-a2*y;return y};
}
function synthesize(dry,drift=.63,deep=.28,amount=.72,highDb=0,stats=null,decayScale=1,plateSize=20,stop=3.75,profile=null,analysis=null,linkedPitch=false,cupSize=0,progress){
  const cup=cupSize/50;
  const sizePitch=Math.pow(20/plateSize,linkedPitch?.42:1.14);
  const length=dry[0].length, wet=[new Float32Array(length),new Float32Array(length)];
  const inputHP=filter(345,true),inputLP=filter(5250), bottom=filter(620);
  const objects=(profile??modes).map(([hz,tau,w,pull],i)=>({
    hz,tau:tau*(1+.19*cup*curve((hz-950)/330)*(1-curve((hz-3100)/430))-.12*cup*curve((hz-3600)/950)),w,pull,
    pan:(i%5-2)*.088, side:(i%2?.30:-.30), high:curve((hz-2400)/1000),
    excite:1.08*w*(1+1.9*curve((hz-2450)/1900))/Math.sqrt(RATE)*(1+.37*cup*curve((hz-950)/330)*(1-curve((hz-3100)/430))-.27*cup*curve((hz-3600)/950)-.22*cup*(1-curve((hz-570)/230))),
    x:0,y:0,u:0,v:0,c:0,s:0,c1:0,s1:0,j:0}));
  // Observational only: 32-sample aligned snapshots, ~20 ms apart; no alternate synthesis.
  const hop=Math.max(960,32*Math.ceil(length/650/32));
  const trace=analysis?.capture?{hop,columns:Math.ceil(length/hop),notes:objects.length,
    baseHz:Float32Array.from(objects,m=>m.hz*sizePitch),
    data:new Float32Array(Math.ceil(length/hop)*objects.length*5),peak:0}:null;
  if(trace)analysis.trace=trace;
  let energy=0, stored=0, releaseContrast=0, ramp=0, lvl=0, highEnv=0;
  const highScale=Math.pow(10,Math.min(18,Math.max(0,highDb))/20)-1;
  const aHigh=1-Math.exp(-1/(RATE*.090));
  const aQuick=1-Math.exp(-1/(RATE*.027)), aSlow=1-Math.exp(-1/(RATE*.67));
  const aShift=1-Math.exp(-1/(RATE*.127)), aContrast=1-Math.exp(-1/(RATE*.11));
  let nextProgress=0;
  for(let k=0;k<length;k++){
    const l=inputLP(inputHP(dry[0][k],0),0),r=inputLP(inputHP(dry[1][k],1),1);
    const mid=(l+r)*.5,side=(l-r)*.5;
    const power=(mid*mid+side*side);
    energy+=aQuick*(power-energy);
    stored+=aSlow*(power-stored);
    const e=Math.sqrt(energy);
    const level=curve(Math.sqrt(stored)/.075);
    lvl+=aShift*(curve(e/.086)-lvl);
    const direction=curve((Math.sqrt(stored)-e)*13.7);
    releaseContrast+=aContrast*(direction-releaseContrast);
    // A rise in relative audibility during decay needs no new exciter,
    // no fresh waveform and no gate opened by note-off.
    ramp=level*(.37+.63*releaseContrast);
    const capture=trace&&k%hop===0;
    if(k%32===0){
      if(progress&&k===nextProgress){progress(k/length);nextProgress+=12000;}
      if(stats && k%480===0)stats.push([k/RATE,lvl,stored,releaseContrast]);
      const end=Math.max(0,k/RATE-stop);
      const scale=1+(decayScale-1)*curve(end/.17);
      for(const m of objects){
        const f=m.hz*sizePitch*(1+.081*drift*m.pull*lvl);
        const f1=f*(1.0035+.0017*m.side);
        const t=m.tau*(1-.52*lvl)*scale;
        const pole=Math.exp(-1/(RATE*t));
        const a=2*Math.PI*f/RATE,b=2*Math.PI*f1/RATE;
        m.c=pole*Math.cos(a);m.s=pole*Math.sin(a);
        m.c1=pole*Math.cos(b);m.s1=pole*Math.sin(b);
        m.j=m.excite;
        if(capture){m.traceHz=f;m.traceHz2=f1;m.traceTau=t;}
      }
    }
    // Weight only the high resonant modes during natural decay, using
    // the contrast between recent drive and stored plate motion.
    // Mode state, original sound and lower modes do not change.
    let boost=0;
    if(highScale>0){
      const last=Math.sqrt(stored);
      const fading=curve((1-e/Math.max(last,1e-5)-.16)/.64);
      const stillRinging=curve((last-.003)/.014);
      highEnv+=aHigh*(fading*stillRinging-highEnv);
      boost=highScale*highEnv;
      if(analysis&&highEnv>=.10&&analysis.highAt==null)analysis.highAt=k/RATE;
    }
    // #166: observation only, for the analysis re-run. Time, input level, stored plate energy,
    // release contrast, resonance gain and High boost, every 10 ms. Nothing here feeds back.
    if(analysis?.control&&k%480===0)analysis.control.push(k/RATE,e,Math.sqrt(stored),releaseContrast,amount*(.255+2.32*ramp),boost);
    let wl=0,wr=0;
    for(const m of objects){
      const x=m.c*m.x-m.s*m.y+m.j*mid;
      m.y=m.s*m.x+m.c*m.y;m.x=x;
      const v=m.c1*m.u-m.s1*m.v+m.j*(.48*mid+m.side*side);
      m.v=m.s1*m.u+m.c1*m.v;m.u=v;
      if(boost!==0 && m.high!==0){
        const scale=1+boost*m.high;
        wl+=scale*((1-m.pan)*x+v*.47);
        wr+=scale*((1+m.pan)*x-v*.43);
      }else{
        wl+=(1-m.pan)*x+v*.47;
        wr+=(1+m.pan)*x-v*.43;
      }
    }
    const ql=bottom(wl,0),qr=bottom(wr,1);
    const gain=amount*(.255+2.32*ramp);
    wet[0][k]=gain*(wl-(1-deep)*ql);
    wet[1][k]=gain*(wr-(1-deep)*qr);
    if(capture){
      let offset=(k/hop)*trace.notes*5;
      for(const m of objects){
        // Each quadrature state is a peak envelope. Include its actual stereo
        // radiation weights and wet/gain envelope, before the shared output
        // filter, limiter, and end damp. This is not the final mixed FFT.
        const weight=gain*(1+boost*m.high)*1.96696;
        const a=weight*Math.hypot(m.x,m.y)*Math.sqrt(1+m.pan*m.pan);
        const b=weight*Math.hypot(m.u,m.v)*Math.sqrt((.47*.47+.43*.43)/2);
        trace.data[offset++]=m.traceHz;trace.data[offset++]=m.traceHz2;
        trace.data[offset++]=m.traceTau;trace.data[offset++]=a;trace.data[offset++]=b;
        trace.peak=Math.max(trace.peak,a,b);
      }
    }
  }
  return wet;
}
function mixAudio(dry,wet,gain=1){
  return dry.map((x,c)=>Float32Array.from(x,(v,i)=>gain*(v+wet[c][i])));
}
if(typeof module!=="undefined")module.exports={synthesize,mixAudio};
