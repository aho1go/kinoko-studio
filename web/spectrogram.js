// High-to-low matches the frequency order of the main graph.
const spreadBands=[
  ['高',3000,16000,'3–16 kHz'],
  ['中',700,3000,'700 Hz–3 kHz'],
  ['低',80,700,'80–700 Hz']
];
const spreadGateDb=-70;
function bandSpectralSpread(bins,start,end,minPower){
  let total=0,weightedLog=0;
  for(let k=start;k<end;k++){
    const b=bins[k];
    if(b>0){total+=b;weightedLog+=b*Math.log(b);}
  }
  // A uniform band gives 1; a single occupied bin gives 0.
  if(end-start<2||!(total>=minPower))return NaN;
  return Math.max(0,Math.min(1,(Math.log(total)-weightedLog/total)/Math.log(end-start)));
}
/* PCM spectrogram with logarithmic frequency axis and fixed dBFS scale. */
function spectrogram(pcm,{n=4096,hop=960,rows=192,lo=80,hi=16000}={}){
  if(n<16||(n&(n-1)))throw Error('FFT size must be a power of two');
  const v=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength);
  const length=(v.byteLength-44)/4;
  const cols=Math.ceil(length/hop), data=new Float32Array(rows*cols);
  const re=new Float64Array(n),im=new Float64Array(n),win=new Float32Array(n);
  const cs=new Float64Array(n/2),sn=new Float64Array(n/2),rev=new Uint32Array(n);
  let sum=0,sumSquares=0;
  for(let j=0,i=0;i<n;i++){
    rev[i]=j;
    win[i]=.5-.5*Math.cos(2*Math.PI*i/(n-1));sum+=win[i];sumSquares+=win[i]**2;
    if(i<n/2){cs[i]=Math.cos(-2*Math.PI*i/n);sn[i]=Math.sin(-2*Math.PI*i/n);}
    for(let b=n/2;b;b>>=1){j^=b;if(j&b)break;}
  }
  const norm=1/(sum*sum*32768*32768);
  const bins=new Float64Array(n/2+1);
  const spread=new Float32Array(spreadBands.length*cols);
  const bands=spreadBands.map(([,lo,hi])=>[Math.ceil(lo*n/RATE),Math.min(n/2,Math.ceil(hi*n/RATE))]);
  // Parseval + Hann window correction maps the summed one-sided
  // peak-normalized non-DC bin powers to mean-square PCM level.
  const spreadGate=(10**(spreadGateDb/10))*2*n*sumSquares/(sum*sum);
  const edges=Array.from({length:rows+1},(_,r)=>hi*Math.pow(lo/hi,r/rows)*n/RATE);
  for(let c=0;c<cols;c++){
    const from=Math.round((c+.5)*hop-n/2);
    for(let i=0;i<n;i++){
      const k=from+i;
      if(k>=0&&k<length){re[rev[i]]=v.getInt16(44+4*k,true)*win[i];im[rev[i]]=v.getInt16(46+4*k,true)*win[i];}
      else{re[rev[i]]=0;im[rev[i]]=0;}
    }
    for(let size=2;size<=n;size*=2){
      const half=size/2, inc=n/size;
      for(let i=0;i<n;i+=size)for(let j=0;j<half;j++){
        const a=i+j,b=a+half,co=cs[j*inc],si=sn[j*inc];
        const r=co*re[b]-si*im[b],q=si*re[b]+co*im[b];
        re[b]=re[a]-r;im[b]=im[a]-q;re[a]+=r;im[a]+=q;
      }
    }
    // Packed stereo FFT: (|Z[k]|²+|Z[-k]|²) / 4 is the mean
    // of the L/R bin powers. Peak normalization contributes factor 4.
    for(let i=0;i<=n/2;i++){
      const b=(n-i)%n;
      bins[i]=norm*(re[i]**2+im[i]**2+re[b]**2+im[b]**2);
    }
    for(const [b,[start,end]] of bands.entries())
      spread[b*cols+c]=bandSpectralSpread(bins,start,end,spreadGate);
    for(let j=0;j<rows;j++){
      const upper=edges[j],lower=edges[j+1],ku=Math.floor(upper),kl=Math.floor(lower);
      let v=Math.max(bins[kl]+(bins[kl+1]-bins[kl])*(lower-kl),bins[ku]+(bins[ku+1]-bins[ku])*(upper-ku));
      for(let k=Math.ceil(lower);k<=ku;k++)if(bins[k]>v)v=bins[k];
      data[j*cols+c]=10*Math.log10(Math.max(1e-15,v));
    }
  }
  return {data,spread,cols,rows,lo,hi,duration:length/RATE,winMs:n/RATE*1000,hopMs:hop/RATE*1000};
}
function fftMarkers(p,r){
  const stop=r.stop;
  if(isSingle(p)){
    const out=[[stop,'単発・共鳴の入力','var(--marker-start)','start']];
    if(Number.isFinite(r.highAt))out.push([r.highAt,'余韻のHigh：10%到達','var(--marker-high)','high']);
    return out;
  }
  const [begin,arrival]=blendBounds(p);
  const out=[[START,'ロール開始','var(--marker-start)','start']];
  if(p.ring!==p.ringEnd){
    if(begin<arrival)out.push([begin,'Blendの変化開始','var(--marker-start)','blend']);
    out.push([arrival,'Blendの終了値に到達','var(--marker-start)','arrive']);
  }
  if(p.strengthStart!==p.strengthEnd&&strengthTime(p)>START)
    out.push([strengthTime(p),'打つ強さの到達拍','var(--marker-high)','force']);
  if(p.speedStart!==p.speedEnd)
    out.push([stop,'速度の終了値に到達','var(--marker-speed)','speed']);
  const endFrame=Math.round(stop*RATE),frames=accentFrames(p);
  for(const f of frames)if(f!==endFrame)out.push([p.accentOn?START+p.accentBeat*beatSec(p):f/RATE,'指定拍の強打','var(--marker-accent)','accent']);
  if(linkedFinish(p)&&p.finishGap>0)out.push([stop-p.finishGap/1000,'最後の一打のための間','var(--marker-gap)','gap']);
  const stopLabel='打ち止め'+(frames.includes(endFrame)?'・最後の強打':'')+(p.decay!==1?'・減衰長さの調整開始':'')+(p.damp?'・消音開始':'');
  out.push([stop,stopLabel,'var(--marker-stop)','stop']);
  if(Number.isFinite(r.highAt))out.push([r.highAt,'余韻のHigh：10%到達','var(--marker-high)','high']);
  if(Number.isFinite(r.tailJoin))out.push([r.tailJoin,'強打WAVの終端・高域の補完','var(--marker-tail)','tail']);
  return out.sort((a,b)=>a[0]-b[0]);
}
