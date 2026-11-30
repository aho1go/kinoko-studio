function midiBytes(taps,p){
  const PPQ=960, us=Math.round(60000000/p.bpm);
  const secondsToTicks=t=>Math.max(0,Math.round(t*1e6/us*PPQ));
  const stopTick=Math.round(p.beats*PPQ);
  const events=[],notes=[];
  const keyPos=x=>60+Math.round(limit(x,-1,1)*12);
  const note=(t,n,v,dur)=>{
    let k=secondsToTicks(t-START);
    if(!isSingle(p))k=Math.min(stopTick-1,k);
    const end=k+Math.max(1,secondsToTicks(dur));
    notes.push({k,n,v,end:!isSingle(p)?Math.min(stopTick,end):end});
  };
  for(const x of taps)note(x.t,keyPos(x.p),limit(Math.round(x.v*127),1,126),.022);
  if(!isSingle(p)){
    const accents=new Set();
    if(p.sfz)accents.add(stopTick);
    if(p.accentOn&&p.accentBeat<=p.beats)accents.add(Math.round(p.accentBeat*PPQ));
    for(const k of accents)notes.push({k,n:keyPos(p.position/100),v:127,end:k+secondsToTicks(.063)});
  }
  notes.sort((a,b)=>a.k-b.k||a.v-b.v);
  const active=new Map();
  for(const q of notes){
    const earlier=active.get(q.n);
    if(earlier){
      // If two strikes collapse into the same MIDI tick on one key, keep
      // the terminal strike on time and move the weaker strike one tick back.
      if(earlier.k===q.k&&q.k>0)earlier.k=q.k-1;
      earlier.end=Math.min(earlier.end,q.k);
    }
    active.set(q.n,q);
  }
  for(const q of notes)if(q.end>q.k)events.push([q.k,0x90,q.n,q.v],[q.end,0x80,q.n,0]);
  events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const tempo=[0,0xff,0x51,3,(us>>>16)&255,(us>>>8)&255,us&255];
  if(!isSingle(p)){
    const mark=[...('Roll end')].map(c=>c.charCodeAt(0));
    events.push([stopTick,0xff,0x06,mark.length,...mark]);
    events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  }
  const t=[...tempo];
  const vlq=value=>{
    const a=[value&127];
    while((value>>>=7)>0)a.push((value&127)|128);
    return a.reverse();
  };
  let last=0;
  for(const [at,...bytes] of events){t.push(...vlq(at-last),...bytes);last=at;}
  t.push(0,0xff,0x2f,0);
  const length=t.length;
  return Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,PPQ>>8,PPQ&255,
    77,84,114,107,(length>>>24)&255,(length>>>16)&255,(length>>>8)&255,length&255,...t]);
}
function midiPerformance(bank,p){
  if(isSingle(p))return midiBytes([{t:START,p:p.position/100,v:p.singleVelocity/127}],p);
  return midiBytes(roll(bank,p,true).taps,p);
}
