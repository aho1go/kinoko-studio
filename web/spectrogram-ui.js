// Playback/FFT use legacy PCM16. The optional waveform follows the export encoding.
function waveformFromPcm(pcm){
 const v=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength);
 return waveformPeaks((v.byteLength-44)/4,(i,c)=>v.getInt16(44+4*i+2*c,true),16);
}
function waveformPeaks(n,sample,bits){
 const block=128, scale=bits===16?32768:bits===24?8388608:1;
 const upper=bits===32?Infinity:scale-1,lower=bits===32?-Infinity:-scale;
 // Compress peak-query work, not the PCM: block boundaries are read exactly.
 const peaks=new Float32Array(Math.ceil(n/block)*4);
 function add(i,range){
   for(let c=0;c<2;c++){
     const q=sample(i,c),k=c*2;
     range[k]=Math.min(range[k],q);range[k+1]=Math.max(range[k+1],q);
   }
 }
 function raw(begin,end,range){
   for(let i=begin;i<end;i++)add(i,range);
 }
 for(let i=0;i<n;i+=block){
   const range=peaks.subarray(i/block*4,i/block*4+4);
   range.set([upper,lower,upper,lower]);raw(i,Math.min(n,i+block),range);
 }
 function range(begin,end,out){
   out[0]=out[2]=upper;out[1]=out[3]=lower;
   const aligned=Math.min(end,Math.ceil(begin/block)*block);
   raw(begin,aligned,out);
   let i=aligned;
   for(;i+block<=end;i+=block){
     const p=i/block*4;
     for(let k=0;k<4;k+=2){
       out[k]=Math.min(out[k],peaks[p+k]);out[k+1]=Math.max(out[k+1],peaks[p+k+1]);
     }
   }
   raw(i,end,out);
   return out;
 }
 return {n,sample,range,scale,bits};
}

function setupSpectrum($,setSource,defaultEngine){
 const {clamp,wavSample,wavLabels,colorSpec}=kinokoUtil;
 let {RATE,START,limit,beatSec,isSingle,spreadBands,spectrogram,fftMarkers}=defaultEngine;
 const ns='http://www.w3.org/2000/svg';
 const canvas=$('fftCanvas'),axis=$('fftAxes'),chart=$('fftChart'),svg=$('fftOverlay');
 const player=$('player'),markerList=$('fftEvents'),readoutHelp=$('readoutHelp'),readoutRows=$('readoutRows');
 const layerFft=$('layerFft'),layerModes=$('layerModes'),layerRms=$('layerRms'),modeSelect=$('modeSelect');
 const layerStrikes=$('layerStrikes'),strikeTrack=$('strikeTrack'),strikeArea=$('strikeHitArea');
 let wavBits=16;
 const layerWave=$('layerWave'),waveTrack=$('waveTrack'),waveArea=$('waveHitArea');
 const layerSpread=$('layerSpread'),spreadTrack=$('spreadTrack'),spreadArea=$('spreadHitArea');
 // Create semantic rows and fixed slots once. Pointer events only replace the
 // strings; longer digits cannot move the label or the next value's slot.
 const readoutFields=Object.fromEntries([
   ['time','時刻','',2],['fft','FFT','legend-fft',2],['mode','共鳴','legend-mode',7],['rms','RMS','legend-rms',2],
   ['strike','打撃','legend-taps',6],['wave','WAV波形','legend-wave',5],['spread','響きの広がり','legend-spread',3]
 ].map(([key,label,ink,n])=>{
   const row=document.createElement('div'),title=document.createElement('dt'),value=document.createElement('dd');
   row.setAttribute('data-readout',key);title.className=ink;title.textContent=label;
   const cells=Array.from({length:n},()=>document.createElement('span'));
   value.append(...cells);row.append(title,value);readoutRows.append(row);
   return [key,{row,cells}];
 }));
 function setReadout(key,enabled,fields=[]){
   const {row,cells}=readoutFields[key];
   row.hidden=!enabled;
   if(enabled)for(const [i,cell] of cells.entries()){
     const next=fields[i]??'';
     if(cell.textContent!==next)cell.textContent=next;
   }
 }
 const tracks=$('modeTracks'),rmsTrack=$('rmsTrack'),inspectHead=$('inspectHead'),modeFloor=$('modeRange'),rmsScale=$('rmsRange');
 let result=null,setting=null,spec=null,marks=[],plot=null,active=false,rms=null,hover=null;
 const graphArea=$('graphHitArea');
 const overview=$('transportOverview'),overviewPlot=$('transportOverviewPlot'),overviewSvg=$('transportOverviewSvg');
 const overviewTracks=$('transportOverviewTracks'),overviewHead=$('transportOverviewHead'),overviewSeek=$('transportOverviewSeek');
 const overviewWidth=400;
 const overviewX=t=>overviewWidth*clamp(t/spec.duration);

 let timeLo=0,timeHi=0,focusTime=null;
 const span=()=>timeHi-timeLo;
 const timeAt=u=>timeLo+u*span();
 const visible=t=>t>=timeLo-1e-8&&t<=timeHi+1e-8;
 const minSpan=()=>layerWave.checked?Math.max(.001,(plot?.w??300)/(RATE*2)):Math.max(.20,spec.duration/32);
 const fmt=t=>t.toFixed(span()<.05?6:3).replace(/\.?0+$/,'')||'0';
 function updateZoom(){
   const full=!spec||span()>=spec.duration-1e-7;
   $('zoomIn').disabled=!spec||span()<=minSpan()+1e-7;
   $('zoomOut').disabled=$('zoomAll').disabled=full;
   $('zoomPrev').disabled=full||timeLo<1e-7;
   $('zoomNext').disabled=full||timeHi>spec.duration-1e-7;
   $('zoomLabel').textContent=spec?fmt(timeLo)+'〜'+fmt(timeHi)+' 秒'+(full?'（全体）':' ／ '+(spec.duration/span()).toFixed(1)+'×'):'全体表示';
 }
 function setWindow(start,len){
   if(!spec)return;
   const hold=hover?.t;
   len=limit(len,minSpan(),spec.duration);
   timeLo=limit(start,0,Math.max(0,spec.duration-len));timeHi=timeLo+len;
   if(hold!==undefined&&!visible(hold))hover=null;
   updateZoom();geometry();
 }
 function zoom(factor,u=null){
   if(!spec)return;
   const t=Number.isFinite(u)?timeAt(u):visible(focusTime??-1)?focusTime:
     player.src===result.playURL&&player.currentTime>0&&visible(player.currentTime)?player.currentTime:timeAt(.5);
   const at=(t-timeLo)/span(),len=limit(span()*factor,minSpan(),spec.duration);
   setWindow(t-at*len,len);
 }
 const modeView=()=>layerModes.checked;
 const modeRange=()=>Number(modeFloor.value)||65;
 const rmsRange=()=>Number(rmsScale.value)||72;
 const rmsY=db=>plot.y+plot.h*clamp(-db/rmsRange());
 const elt=(name,attributes,caption)=>{
   const el=document.createElementNS(ns,name);
   for(const [k,v] of Object.entries(attributes))el.setAttribute(k,v);
   if(caption)el.textContent=caption;return el;
 };
 const x=t=>plot.x+(t-timeLo)/span()*plot.w;
 const y=f=>plot.y+plot.h*Math.log(spec.hi/f)/Math.log(spec.hi/spec.lo);
 const bottom=()=>plot.spread?.bottom??plot.wave?.bottom??plot.lane?.bottom??plot.y+plot.h;
 const seek=(t,recenter=true)=>{
   if(!result||!active)return;
   if(recenter&&!visible(t))setWindow(t-span()*.5,span());
   setSource(result,false);
   const url=player.src;
   const go=()=>{if(player.src===url){player.currentTime=Math.min(t,Math.max(0,player.duration-.002));playhead();}};
   if(player.readyState>0)go();else player.addEventListener('loadedmetadata',go,{once:true});
 };
 function updateOverviewHead(){
   const loaded=!!spec&&!!player.src&&player.src===result?.playURL;
   const t=loaded?limit(player.currentTime,0,spec.duration):0;
   overviewHead.setAttribute('visibility',loaded?'visible':'hidden');
   if(loaded){
     const xx=overviewX(t);overviewHead.setAttribute('x1',xx);overviewHead.setAttribute('x2',xx);
   }
   overviewSeek.value=String(t);
   overviewSeek.setAttribute('aria-valuetext',t.toFixed(2)+' 秒');
 }
 function drawOverview(){
   overviewTracks.replaceChildren();
   overview.hidden=!spec;
   if(!spec){updateOverviewHead();return;}
   overviewSeek.max=String(spec.duration);
   // One bounded-sample path over the same cached RMS, independent of main-graph zoom/layers.
   const points=[],stride=Math.max(1,Math.ceil(rms.data.length/400));
   for(let i=0;i<rms.data.length;i+=stride){
     const end=Math.min(i+stride,rms.data.length);
     let peak=-Infinity;
     for(let j=i;j<end;j++)peak=Math.max(peak,rms.data[j]);
     const t=(i*rms.hop+Math.min(rms.n,end*rms.hop))/(2*RATE);
     const y=23-21*clamp((peak+72)/72);
     points.push([overviewX(t).toFixed(2),y.toFixed(2)]);
   }
   if(points.length){
     const d='M0 '+points[0][1]+points.map(([x,y])=>'L'+x+' '+y).join('')+'L400 '+points.at(-1)[1];
     overviewTracks.append(elt('path',{d,fill:'none',stroke:'var(--rms-ink)','stroke-width':1.5,'vector-effect':'non-scaling-stroke','data-kind':'rms'}));
   }
   const hits=result.strikeTrace;
   if(hits){
     const d=['','',''];
     for(const q of hits.normal){
       const xx=overviewX(q.t).toFixed(2), h=(2+10*clamp(q.effective/1.15)).toFixed(2);
       d[q.hand??2]+='M'+xx+' 39v-'+h;
     }
     for(const [i,ink] of ['var(--left-ink)','var(--right-ink)','var(--single-ink)'].entries())if(d[i])
       overviewTracks.append(elt('path',{d:d[i],stroke:ink,fill:'none','vector-effect':'non-scaling-stroke','data-kind':['left','right','single'][i]}));
     for(const hit of hits.accents){
       const x=limit(overviewX(hit.t),3,397);
       overviewTracks.append(elt('path',{d:'M'+x+' 26l3 3-3 3-3-3z',fill:hit.terminal?'var(--accent-end)':'var(--accent-mid)','data-kind':'accent'}));
     }
   }
   updateOverviewHead();
 }
 function setStale(dirty){
   overview.setAttribute('data-stale',String(dirty));
   $('transportOverviewState').textContent=(dirty?'前回の結果':'全体');
 }
 overviewSvg.addEventListener('click',e=>{
   if(!spec||!active)return;
   const b=overviewSvg.getBoundingClientRect();
   if(b.width)seek(clamp((e.clientX-b.left)/b.width)*spec.duration,false);
 });
 overviewSeek.addEventListener('input',()=>{
   if(spec&&active)seek(Number(overviewSeek.value),false);
 });
 function playhead(){
   updateOverviewHead();
   const el=$('playhead');
   if(!spec||!plot||!player.src||player.src!==result.playURL||!visible(player.currentTime)){el.setAttribute('visibility','hidden');return;}
   el.setAttribute('x1',x(player.currentTime));el.setAttribute('x2',x(player.currentTime));
   el.setAttribute('y1',plot.y);el.setAttribute('y2',bottom());el.setAttribute('visibility','visible');
 }
 function geometry(){
   if(!spec)return;
   const b=chart.getBoundingClientRect(),w=b.width,h=b.height;
   if(w<100||h<100)return;
   const left=layerFft.checked||modeView()?(w<500?36:55):13;
   const right=layerRms.checked?(w<500?37:50):(w<500?13:19);
   const laneHeight=layerStrikes.checked?66:0,waveHeight=layerWave.checked?61:0,spreadHeight=layerSpread.checked?53:0;
   plot={x:left,y:17,w:w-left-right,h:h-63-laneHeight-waveHeight-spreadHeight};
   const base=plot.y+plot.h;
   if(laneHeight)plot.lane={top:base+4,bottom:base+laneHeight};
   if(waveHeight)plot.wave={top:base+laneHeight+4,bottom:base+laneHeight+waveHeight};
   if(spreadHeight)plot.spread={top:base+laneHeight+waveHeight+4,bottom:base+laneHeight+waveHeight+spreadHeight};
   for(const [area,lane] of [[strikeArea,plot.lane],[waveArea,plot.wave],[spreadArea,plot.spread]])if(lane)
     Object.assign(area.style,{left:left+'px',width:plot.w+'px',top:lane.top+'px',height:(lane.bottom-lane.top)+'px'});
   const raster=spec.cols*spec.hopMs*.001/span()*plot.w,cropLeft=timeLo/span()*plot.w;
   Object.assign(graphArea.style,{left:left+'px',top:plot.y+'px',width:plot.w+'px',height:plot.h+'px'});
   for(const [el,y,h] of [[$('chartDataBounds'),plot.y,plot.h],[$('chartLaneBounds'),plot.lane?.top??0,laneHeight?laneHeight-4:0],[$('chartWaveBounds'),plot.wave?.top??0,waveHeight?waveHeight-4:0],[$('chartSpreadBounds'),plot.spread?.top??0,spreadHeight?spreadHeight-4:0]]){
     for(const [k,v] of Object.entries({x:left,y,width:plot.w,height:h}))el.setAttribute(k,v);
   }
   svg.setAttribute('viewBox','0 0 '+w+' '+h);
   Object.assign(canvas.style,{left:(left-cropLeft)+'px',top:plot.y+'px',right:'auto',bottom:'auto',width:raster+'px',height:plot.h+'px',clipPath:'inset(0 '+Math.max(0,raster-plot.w-cropLeft)+'px 0 '+cropLeft+'px)'});
   axis.replaceChildren();
   const labels=$('fftMarks');labels.replaceChildren();
   if(layerFft.checked||modeView())for(const hz of [100,200,500,1000,2000,5000,10000,16000]){
     const yy=y(hz);
     if(!(w<500&&hz===10000))axis.append(elt('text',{x:plot.x-5,y:yy+4,fill:'var(--graph-label)','font-size':10,'text-anchor':'end'},hz>=1000?hz/1000+'k':String(hz)));
     axis.append(elt('line',{x1:plot.x,y1:yy,x2:plot.x+plot.w,y2:yy,stroke:'var(--graph-grid)','stroke-opacity':.20}));
   }
   const ideal=span()/(w<500?5:9);
   const step=[.0001,.0002,.0005,.001,.002,.005,.01,.025,.05,.1,.2,.25,.5,1,2,2.5,5,10,20,30,60].find(z=>z>=ideal)??Math.ceil(ideal);
   for(let i=Math.ceil((timeLo-1e-8)/step);i*step<=timeHi+1e-8;i++){
     const t=i*step,xx=x(t);
     axis.append(elt('line',{x1:xx,y1:plot.y,x2:xx,y2:bottom(),stroke:'var(--graph-grid)','stroke-opacity':.16}));
     axis.append(elt('text',{x:xx,y:bottom()+16,fill:'var(--graph-label)','font-size':10,'text-anchor':xx-left<10?'start':left+plot.w-xx<10?'end':'middle'},fmt(t)+'秒'));
   }

   if(!isSingle(setting)){
     const dt=beatSec(setting), labelsEvery=Math.max(1,Math.ceil(30*span()/(plot.w*dt)));
     for(let b=0;b<=setting.beats+1e-6;b+=.5){
       if(!visible(START+b*dt))continue;
       const xx=x(START+b*dt), integer=b%1===0;
       axis.append(elt('line',{x1:xx,y1:bottom()-3,x2:xx,y2:bottom()+(integer?5:0),stroke:'var(--graph-beat)','stroke-opacity':integer?.8:.4}));
       if(integer&&b%labelsEvery===0&&(!b||setting.beats-b>=labelsEvery*.65)||b===setting.beats)
         axis.append(elt('text',{x:xx,y:bottom()+33,fill:'var(--graph-beat)','font-size':10,'text-anchor':b?'middle':'start'},b+'拍'));
     }
   }
   if(layerFft.checked||modeView())axis.append(elt('text',{x:7,y:11,fill:'var(--graph-unit)','font-size':10},'Hz'));
   const edge=plot.x+plot.w;
   if(layerRms.checked){
     axis.append(elt('text',{x:edge+3,y:11,fill:'var(--rms-ink)','font-size':9},'dBFS'));
     for(const db of [0,-rmsRange()/4,-rmsRange()/2,-3*rmsRange()/4,-rmsRange()]){
       const yy=rmsY(db);
       axis.append(elt('text',{x:edge+5,y:yy+3,fill:'var(--rms-ink)','font-size':10},String(db)));
       axis.append(elt('path',{d:'M'+edge+' '+yy+'h4',stroke:'var(--rms-ink)','stroke-opacity':.75}));
       if(!layerFft.checked&&!modeView())axis.append(elt('path',{d:'M'+plot.x+' '+yy+'H'+edge,stroke:'var(--graph-grid)','stroke-opacity':.19}));
     }
   }
   let lastX=-99,lane=0;
   marks.forEach(([t,label,color,type],i)=>{
     if(!visible(t))return;
     const xx=x(t);
     lane=xx-lastX<17?lane+1:0;lastX=xx;
     labels.append(elt('line',{x1:xx,y1:plot.y,x2:xx,y2:bottom(),stroke:color,
       'stroke-width':1.4,'stroke-dasharray':type==='stop'?'none':type==='high'?'1 3':'4 3'}));
     labels.append(elt('text',{x:xx+3,y:plot.y+11+(lane%7)*11,fill:color,'font-size':10,
       stroke:'var(--graph)','stroke-width':2.6,'paint-order':'stroke',style:'font-weight:700'},String(i+1)));
   });
   drawTracks();drawRms();drawStrikes();drawWave();drawSpread();
   playhead();inspect();
 }
 function traceDb(a,peak){return a>0&&peak>0?20*Math.log10(a/peak):-Infinity;}
 function drawTracks(){
   tracks.replaceChildren();
   const tr=result?.modalTrace;
   if(!modeView()||!tr?.peak||!plot)return;
   const selected=Number(modeSelect.value),hop=tr.hop/RATE,range=modeRange();
   for(const [partner,ink] of selected<0?[[0,'var(--mode-ink)']]:[[0,'var(--mode-ink)'],[1,'var(--mode2-ink)']]){
     const buckets=Array.from({length:6},()=>[]);
     for(let m=0;m<tr.notes;m++){
       if(selected>=0&&m!==selected)continue;
       let previous=null;
       for(let i=Math.max(0,Math.floor(timeLo/hop)-1),end=Math.min(tr.columns,Math.ceil(timeHi/hop)+2);i<end;i++){
         const j=(i*tr.notes+m)*5,hz=tr.data[j+partner];
         const db=traceDb(tr.data[j+3+partner],tr.peak);
         const next=[x(i*hop),y(hz),db];
         if(previous&&db>-range&&previous[2]>-range){
           const n=Math.min(5,Math.max(0,Math.floor((.5*(db+previous[2])+range)*6/range)));
           buckets[n].push('M'+previous[0].toFixed(1)+' '+previous[1].toFixed(1)+'L'+next[0].toFixed(1)+' '+next[1].toFixed(1));
         }
         previous=next;
       }
     }
     if(selected>=0&&layerFft.checked){
       const backing=buckets.slice(1).flat().join('');
       if(backing)tracks.append(elt('path',{d:backing,fill:'none',stroke:'var(--graph)','stroke-opacity':.76,'stroke-width':3.7,'stroke-linecap':'round'}));
     }
     for(let i=0;i<buckets.length;i++)if(buckets[i].length)tracks.append(elt('path',{d:buckets[i].join(''),fill:'none',
       stroke:ink,'stroke-opacity':.16+i*.165,'stroke-width':selected<0?1.35:2.0,'stroke-linecap':'round'}));
   }
 }
 function describeMode(seconds,hz){
   const tr=result?.modalTrace;
   if(!tr?.peak)return ['信号なし'];
   const i=Math.max(0,Math.min(tr.columns-1,Math.round(seconds*RATE/tr.hop)));
   const actual=i*tr.hop/RATE;
   let m=Number(modeSelect.value),desc='';
   if(m<0){
     const start=i*tr.notes*5;
     const distance=j=>Math.min(Math.abs(Math.log(tr.data[j]/hz)),Math.abs(Math.log(tr.data[j+1]/hz)));
     let best=0,nearest=-1,dist=.12;
     m=0;
     for(let n=0;n<tr.notes;n++){
       const j=start+5*n,p=Math.max(tr.data[j+3],tr.data[j+4]);
       if(p>best){best=p;m=n;}
       if(hz&&traceDb(p,tr.peak)>-modeRange()&&distance(j)<dist){dist=distance(j);nearest=n;}
     }
     if(!best)return ['信号なし'];
     if(nearest>=0){m=nearest;desc='（近傍）';}
     else desc='（最大）';
   }
   const j=(i*tr.notes+m)*5,[f,f2,tau,a,b]=tr.data.subarray(j,j+5),delta=f-tr.baseHz[m];
   const db=traceDb(Math.max(a,b),tr.peak);
   return ['M'+(m+1)+desc,actual.toFixed(3)+' 秒',
     '主 '+f.toFixed(1)+' Hz','副 '+f2.toFixed(1)+' Hz',
     'ずれ '+(delta>=0?'+':'')+delta.toFixed(1)+' Hz',
     '減衰 τ '+tau.toFixed(3)+' 秒',Number.isFinite(db)?db.toFixed(1)+' dB（相対）':'無音'];
 }
 function rmsFromPcm(pcm,binMs){
   const v=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength), n=(v.byteLength-44)/4, hop=Math.round(binMs*RATE/1000);
   const data=new Float32Array(Math.ceil(n/hop));
   for(let k=0;k<data.length;k++){
     const begin=k*hop,end=Math.min(n,begin+hop);
     let sum=0;
     for(let i=begin;i<end;i++){
       const l=v.getInt16(44+i*4,true),r=v.getInt16(46+i*4,true);
       sum+=l*l+r*r;
     }
     data[k]=sum?10*Math.log10(sum/(2*(end-begin)*32768**2)):-Infinity;
   }
   return {hop,n,data};
 }
 function drawRms(){
   rmsTrack.replaceChildren();
   if(!layerRms.checked||!rms||!plot)return;
   const segments=[];
   for(let i=Math.max(0,Math.floor(timeLo*RATE/rms.hop)-1),begin=i,end=Math.min(rms.data.length,Math.ceil(timeHi*RATE/rms.hop)+1);i<end;i++){
     const frame=(i*rms.hop+Math.min(rms.n,(i+1)*rms.hop))/2;
     segments.push((i>begin?'L':'M')+x(frame/RATE).toFixed(2)+' '+rmsY(rms.data[i]).toFixed(2));
   }
   if(!segments.length)return;
   const d=segments.join('');
   rmsTrack.append(elt('path',{d,fill:'none',stroke:'var(--graph)','stroke-width':3.5,'stroke-linejoin':'round'}));
   rmsTrack.append(elt('path',{d,fill:'none',stroke:'var(--rms-ink)','stroke-width':1.65,'stroke-linejoin':'round'}));
 }
 function drawStrikes(){
   strikeTrack.replaceChildren();
   if(!plot?.lane||!layerStrikes.checked)return;
   const lane=plot.lane, right=plot.x+plot.w;
   strikeTrack.append(elt('rect',{x:plot.x,y:lane.top,width:plot.w,height:lane.bottom-lane.top,fill:'var(--graph-panel)',stroke:'var(--graph-edge)'}));
   const hits=result?.strikeTrace;
   if(!hits)return;
   const d=['','',''];
   for(const q of hits.normal){
     if(!visible(q.t))continue;
     const xx=x(q.t).toFixed(2), h=(4+51*clamp(q.effective/1.15)).toFixed(2);
     d[q.hand??2]+='M'+xx+' '+(lane.bottom-3)+'v-'+h;
   }
   const inks=['var(--left-ink)','var(--right-ink)','var(--single-ink)'];
   for(let i=0;i<d.length;i++)if(d[i])strikeTrack.append(elt('path',{d:d[i],fill:'none',stroke:inks[i],'stroke-width':1.55,'stroke-linecap':'round'}));
   for(const hit of hits.accents){
     if(!visible(hit.t))continue;
     const xx=limit(x(hit.t),plot.x+4,right-4), yy=lane.top+8;
     strikeTrack.append(elt('path',{d:'M'+xx+' '+(yy-4)+'l4 4-4 4-4-4z',fill:hit.terminal?'var(--accent-end)':'var(--accent-mid)',stroke:'var(--graph)'}));
   }
 }
 function drawWave(){
   waveTrack.replaceChildren();
   if(!plot?.wave||!result)return;
   if(result.waveform?.bits!==wavBits){
     const depth=wavBits,audio=result.audio;
     result.waveform=depth===16?waveformFromPcm(result.pcm):
       waveformPeaks(audio[0].length,(i,c)=>wavSample(audio[c][i],depth),depth);
   }
   const wave=result.waveform;
   const {top,bottom}=plot.wave,height=bottom-top,edge=plot.x+plot.w;
   const centre=c=>top+(c+.5)*height/2;
   const py=(c,q)=>centre(c)-q/wave.scale*(height/4-2);
   waveTrack.append(elt('rect',{x:plot.x,y:top,width:plot.w,height,fill:'var(--graph-lane)','fill-opacity':.54,stroke:'var(--graph-edge)'}));
   for(let c=0;c<2;c++)waveTrack.append(elt('path',{d:'M'+plot.x+' '+centre(c)+'H'+edge,stroke:'var(--graph-edge)','stroke-opacity':.36,'stroke-dasharray':'2 3'}));
   const columns=Math.max(1,Math.floor(plot.w)),raw=span()*RATE<=columns,parts=[[],[]];
   if(raw){
     const begin=Math.max(0,Math.floor(timeLo*RATE)),end=Math.min(wave.n,Math.ceil(timeHi*RATE)+1);
     for(let i=begin;i<end;i++){
       const xx=x(i/RATE).toFixed(2);
       for(let c=0;c<2;c++)parts[c].push((i===begin?'M':'L')+xx+' '+py(c,wave.sample(i,c)).toFixed(2));
     }
   }else{
     const scratch=new Float32Array(4);
     for(let px=0;px<columns;px++){
       const begin=Math.max(0,Math.ceil(timeAt(px/columns)*RATE)),end=Math.min(wave.n,Math.ceil(timeAt((px+1)/columns)*RATE));
       if(end<=begin)continue;
       wave.range(begin,end,scratch);
       const xx=x(timeAt((px+.5)/columns)).toFixed(2);
       for(let c=0;c<2;c++){
         const y1=py(c,scratch[c*2+1]),y2=Math.max(y1+.15,py(c,scratch[c*2]));
         parts[c].push('M'+xx+' '+y1.toFixed(2)+'V'+y2.toFixed(2));
       }
     }
   }
   waveTrack.setAttribute('data-wave-resolution',raw?'samples':'peaks');
   for(const [c,ink] of ['var(--wave-ink)','var(--wave2-ink)'].entries()){
     if(parts[c].length)waveTrack.append(elt('path',{d:parts[c].join(''),fill:'none',stroke:ink,'stroke-width':1.15,'stroke-linecap':'round','data-channel':c?'R':'L'}));
     waveTrack.append(elt('text',{x:plot.x+4,y:centre(c)+3,fill:ink,'font-size':10,stroke:'var(--graph)','stroke-width':2.5,'paint-order':'stroke'},c?'R':'L'));
   }
 }
 function describeWave(t){
   const wave=result?.waveform;
   if(!wave?.n||wave.bits!==wavBits)return;
   const fmt=q=>wave.bits===32&&q!==0?q.toExponential(3):String(q);
   if(span()*RATE<=Math.floor(plot.w)){
     const i=limit(Math.round(t*RATE),0,wave.n-1);
     return ['サンプル '+i,'L '+fmt(wave.sample(i,0)),'','R '+fmt(wave.sample(i,1))];
   }
   const count=Math.max(1,Math.floor(plot.w)),px=limit(Math.floor((t-timeLo)/span()*count),0,count-1);
   const begin=Math.max(0,Math.ceil(timeAt(px/count)*RATE)),end=Math.min(wave.n,Math.ceil(timeAt((px+1)/count)*RATE));
   if(end<=begin)return;
   const [l0,l1,r0,r1]=wave.range(begin,end,new Float32Array(4));
   return ['表示列の範囲','L 最小 '+fmt(l0),'L 最大 '+fmt(l1),'R 最小 '+fmt(r0),'R 最大 '+fmt(r1)];
 }
 // Read the very same palette definitions as the CSS legends, once per
 // theme change. Headless test shims and unstyled documents use the dark defaults.
 function palette(prefix,fallback){
   const style=typeof getComputedStyle==='function'?getComputedStyle(document.documentElement):null;
   return fallback.map((rgb,i)=>{
     const hex=style?.getPropertyValue('--'+prefix+'-'+i).trim();
     return /^#[0-9a-f]{6}$/i.test(hex??'')?[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16)):rgb;
   });
 }
 const fftBase=[[13,17,28],[32,38,80],[82,46,121],[154,58,116],[224,104,83],[250,171,88],[255,231,150]];
 const spreadBase=[[34,59,80],[54,122,128],[140,218,184],[231,246,187]];
 let fftStops,spreadInk;
 function loadPaint(){
   fftStops=palette('fft',fftBase);
   const stops=palette('spread',spreadBase);
   spreadInk=Array.from({length:32},(_,i)=>'rgb('+colorSpec(i/31,stops).join(',')+')');
 }
 loadPaint();
 window.KinokoTheme?.listen(()=>{loadPaint();image();drawSpread();});
 function drawSpread(){
   spreadTrack.replaceChildren();
   if(!plot?.spread||!spec?.spread)return;
   const {top,bottom}=plot.spread,rh=(bottom-top)/spreadBands.length,hop=spec.hopMs*.001;
   spreadTrack.append(elt('rect',{x:plot.x,y:top,width:plot.w,height:bottom-top,fill:'var(--graph-panel)'}));
   const d=Array.from({length:32},()=>[]);
   const start=Math.max(0,Math.floor(timeLo/hop)),end=Math.min(spec.cols,Math.ceil(timeHi/hop));
   for(let b=0;b<spreadBands.length;b++){
     const yy=top+b*rh,at=b*spec.cols;
     for(let c=start;c<end;c++){
       const z=spec.spread[at+c];
       if(!Number.isFinite(z))continue;
       const left=x(Math.max(timeLo,c*hop)),right=x(Math.min(timeHi,(c+1)*hop));
       d[Math.round(z*31)].push('M'+left.toFixed(2)+' '+yy.toFixed(2)+'H'+(right+.08).toFixed(2)+'v'+(rh-.9).toFixed(2)+'H'+left.toFixed(2)+'Z');
     }
   }
   for(let i=0;i<d.length;i++)if(d[i].length)spreadTrack.append(elt('path',{d:d[i].join(''),fill:spreadInk[i],'data-spread-bin':i}));
   for(const [b,[label]] of spreadBands.entries()){
     spreadTrack.append(elt('text',{x:plot.x+4,y:top+(b+.72)*rh,fill:'var(--graph-label)',stroke:'var(--graph-panel)','stroke-width':2.5,'paint-order':'stroke','font-size':10},label));
   }
 }
 function describeSpread(t){
   if(!spec?.spread)return null;
   const c=Math.min(spec.cols-1,Math.max(0,Math.floor(t/(spec.hopMs*.001))));
   return spreadBands.map(([label],b)=>{
     const value=spec.spread[b*spec.cols+c];
     return label+' '+(Number.isFinite(value)?Math.round(value*100)+'%':'閾値未満');
   });
 }
 function describeStrike(t){
   const h=result?.strikeTrace;
   if(!h)return ['記録なし'];
   const time=q=>q.t.toFixed(3)+' 秒';
   let near=null,gap=Math.min(.075,Math.max(.028,8/plot.w*span()));
   for(const [i,q] of h.normal.entries()){
     const dist=Math.abs(q.t-t);
     if(dist<gap){gap=dist;near={q,i};}
   }
   let accent=null;
   for(const q of h.accents){
     const dist=Math.abs(q.t-t);
     if(dist<=gap){gap=dist;accent=q;}
   }
   if(accent)return [time(accent),accent.terminal?'最後の強打':'指定拍の強打','素材 '+accent.gain+' dB'];
   if(near){
     const {q,i}=near, name=q.hand===0?'左手':q.hand===1?'右手':'単発';
     const pos=q.p===0?'中央':(q.p<0?'左 ':'右 ')+Math.round(Math.abs(q.p)*100)+'%';
     const interval=i?q.t-h.normal[i-1].t:0;
     return [time(q),name,'打点 '+pos,'実効 '+Math.round(q.effective*100)+'%',
       Number.isFinite(q.blend)?'Roll Blend '+Math.round(q.blend*100)+'%':'',
       interval>0?'間隔 '+Math.round(interval*1000)+' ms':''];
   }
   return ['着打なし'];
 }
 const hasLayers=()=>layerFft.checked||modeView()||layerRms.checked||layerStrikes.checked||layerWave.checked||layerSpread.checked;
 function inspect(){
   if(!spec||!plot||!hover||!hasLayers()){
     inspectHead.setAttribute('visibility','hidden');
     readoutRows.hidden=true;readoutHelp.hidden=false;
     readoutHelp.textContent=spec?(hasLayers()?'グラフにカーソルを置くか、タップすると、その時刻の値が出ます。':'上のチェックボックスで表示する項目を選べます。'):'「波形を生成」を押すと、ここに結果を表示します。';
     return;
   }
   const {t,v}=hover,hz=v===null?null:spec.hi*Math.pow(spec.lo/spec.hi,v);
   const xx=x(t);
   for(const [k,val] of Object.entries({visibility:'visible',x1:xx,x2:xx,y1:plot.y,y2:bottom()}))inspectHead.setAttribute(k,val);
   readoutRows.hidden=false;readoutHelp.hidden=true;
   setReadout('time',true,[fmt(t)+' 秒',t>=START?((t-START)/beatSec(setting)).toFixed(2)+' 拍':'']);
   let fft=['—'];
   if(layerFft.checked&&v!==null){
     const col=Math.min(spec.cols-1,Math.floor(t/(spec.hopMs*.001))),row=Math.min(spec.rows-1,Math.floor(v*spec.rows));
     fft=[Math.round(hz)+' Hz 付近',spec.data[row*spec.cols+col].toFixed(1)+' dBFS'];
   }
   setReadout('fft',layerFft.checked,fft);
   setReadout('mode',modeView(),modeView()?describeMode(t,hz):[]);
   let level=[];
   if(layerRms.checked&&rms){
     const i=Math.min(rms.data.length-1,Math.floor(t*RATE/rms.hop)),db=rms.data[i];
     level=[Number.isFinite(db)?db.toFixed(1)+' dBFS':'無音','約 '+(rms.hop/RATE*1000).toFixed(0)+' ms 窓'];
   }
   setReadout('rms',layerRms.checked,level);
   setReadout('strike',layerStrikes.checked,layerStrikes.checked?describeStrike(t):[]);
   setReadout('wave',layerWave.checked,(layerWave.checked?describeWave(t):null)??[]);
   setReadout('spread',layerSpread.checked,(layerSpread.checked?describeSpread(t):null)??[]);
 }
 function updateView(){
   chart.setAttribute('data-fft',String(layerFft.checked));
   $('modeChoice').hidden=$('modeControls').hidden=!modeView();
   $('fftControls').hidden=!layerFft.checked;
   $('rmsControls').hidden=!layerRms.checked;
   $('fftDetails').hidden=!layerFft.checked;
   chart.setAttribute('data-strikes',String(layerStrikes.checked));
   $('strikeLegend').hidden=strikeArea.hidden=!layerStrikes.checked;
   chart.setAttribute('data-wave',String(layerWave.checked));
   $('waveLegend').hidden=waveArea.hidden=!layerWave.checked;
   chart.setAttribute('data-spread',String(layerSpread.checked));
   $('spreadLegend').hidden=spreadArea.hidden=!layerSpread.checked;
   if(spec){
     if(span()<Math.min(minSpan(),spec.duration))setWindow(timeAt(.5)-minSpan()/2,minSpan());
     else{updateZoom();geometry();}
   }else inspect();
 }
 function image(){
   if(!spec)return;
   const range=Number($('fftRange').value)||80, top=-20;
   canvas.width=spec.cols;canvas.height=spec.rows;
   const ctx=canvas.getContext('2d');if(!ctx)return;
   const colors=Array.from({length:256},(_,i)=>colorSpec(i/255,fftStops));
   const pic=ctx.createImageData(spec.cols,spec.rows);
   for(let i=0;i<spec.data.length;i++){
     const col=colors[Math.round(clamp((spec.data[i]-(top-range))/range)*255)];
     pic.data.set(col,4*i);pic.data[4*i+3]=255;
   }
   ctx.putImageData(pic,0,0);
 }
 function set(r,p,keepWindow=false){
   if(r===result)return;
   const oldSpan=span(),oldMid=timeLo+oldSpan/2,zoomed=spec&&oldSpan<spec.duration-1e-7;
   result=r;setting=p;
   ({RATE,START,limit,beatSec,isSingle,spreadBands,spectrogram,fftMarkers}=
     r.engineVersion ? kinokoEngines[r.engineVersion] : defaultEngine);
   spec=r.spectrum??(r.spectrum=spectrogram(r.pcm,{hop:Math.max(960,Math.ceil((r.pcm.byteLength-44)/4/650))}));
   marks=fftMarkers(p,r);
   markerList.replaceChildren();
   for(let i=0;i<marks.length;i++){
     const [t,l,col]=marks[i];
     const li=document.createElement('li'),b=document.createElement('button');b.disabled=!active;
     b.textContent=(i+1)+'. '+t.toFixed(2)+'秒'+(' / '+((t-START)/beatSec(p)).toFixed(2).replace(/0+$/,'').replace(/\.$/,'')+'拍')+'：'+l;b.style.borderColor=col;
     b.addEventListener('click',()=>seek(t));li.append(b);markerList.append(li);
   }
   const tr=r.modalTrace,previous=modeSelect.value;
   modeSelect.replaceChildren();
   modeSelect.append(eltOption(-1,'全モード'));
   for(let i=0;i<(tr?.notes??0);i++)modeSelect.append(eltOption(i,'M'+(i+1)+' · '+tr.baseHz[i].toFixed(0)+' Hz'));
   modeSelect.value=previous!==''&&Number(previous)>=0&&Number(previous)<(tr?.notes??0)?previous:'-1';
   modeSelect.disabled=!tr?.peak;
   rms=r.rms??(r.rms=rmsFromPcm(r.pcm,spec.hopMs));hover=null;focusTime=null;
   if(keepWindow&&zoomed){
     const width=limit(oldSpan,minSpan(),spec.duration);
     timeLo=limit(oldMid-width/2,0,spec.duration-width);timeHi=timeLo+width;
   }else{timeLo=0;timeHi=spec.duration;}
   updateZoom();
   image();updateView();drawOverview();
 }
 function eltOption(value,text){
   const option=document.createElement('option');option.value=String(value);option.textContent=text;return option;
 }
 modeSelect.value='-1';modeSelect.disabled=true;
 for(const input of [layerFft,layerModes,layerRms,layerStrikes,layerWave,layerSpread])input.addEventListener('change',updateView);
 for(const input of [modeSelect,modeFloor])input.addEventListener('change',()=>{drawTracks();inspect();});
 rmsScale.addEventListener('change',updateView);
 function locate(e){
   const b=chart.getBoundingClientRect(),cx=e.clientX-b.left-plot.x,cy=e.clientY-b.top;
   if(cx<0||cx>plot.w)return null;
   const u=clamp(cx/plot.w);
   if(cy>=plot.y&&cy<=plot.y+plot.h)return {u,t:timeAt(u),v:clamp((cy-plot.y)/plot.h)};
   if((plot.lane&&cy>=plot.lane.top&&cy<=plot.lane.bottom)||(plot.wave&&cy>=plot.wave.top&&cy<=plot.wave.bottom)||(plot.spread&&cy>=plot.spread.top&&cy<=plot.spread.bottom))return {u,t:timeAt(u),v:null};
   return null;
 }
 for(const area of [canvas,graphArea,strikeArea,waveArea,spreadArea]){
   area.addEventListener('pointermove',e=>{if(plot&&spec){hover=locate(e);if(hover)focusTime=hover.t;inspect();}});
   area.addEventListener('pointerleave',()=>{hover=null;inspect();});
   area.addEventListener('click',e=>{
     if(!plot||!spec)return;
     hover=locate(e);if(hover)focusTime=hover.t;inspect();if(hover)seek(hover.t);
   });
 }
 $('zoomIn').addEventListener('click',()=>zoom(.5));
 $('zoomOut').addEventListener('click',()=>zoom(2));
 $('zoomAll').addEventListener('click',()=>{if(spec)setWindow(0,spec.duration);});
 $('zoomPrev').addEventListener('click',()=>setWindow(timeLo-span()*.70,span()));
 $('zoomNext').addEventListener('click',()=>setWindow(timeLo+span()*.70,span()));
 chart.addEventListener('wheel',e=>{
   if(!e.altKey||!spec||!plot||!e.deltaY)return;
   const at=locate(e);if(!at)return;
   e.preventDefault();zoom(e.deltaY<0?.8:1.25,at.u);
 },{passive:false});
 for(const event of ['timeupdate','loadedmetadata','seeking','seeked','emptied','ended'])player.addEventListener(event,playhead);
 $('fftRange').addEventListener('change',image);
 updateView();
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(geometry).observe(chart);
 else window.addEventListener('resize',geometry);
 function enable(on){
   active=on;
   overviewSeek.disabled=!on;overviewPlot.setAttribute('data-disabled',String(!on));
   updateOverviewHead();
   for(const li of markerList.children)if(li.firstElementChild)li.firstElementChild.disabled=!on;
 }
 function clear(){
   result=setting=spec=rms=plot=hover=focusTime=null;marks=[];timeLo=timeHi=0;
   for(const node of [axis,tracks,rmsTrack,strikeTrack,waveTrack,spreadTrack,$('fftMarks'),markerList])node.replaceChildren();
   canvas.width=0;canvas.height=0;
   modeSelect.replaceChildren();modeSelect.disabled=true;
   drawOverview();playhead();updateZoom();updateView();enable(false);
 }
 function setWavBits(bits){
   if(bits===wavBits)return;
   wavBits=bits;
   $('wave-format').textContent='WAV波形 · '+wavLabels[bits];
   if(layerWave.checked){drawWave();inspect();}
 }
 return {set,clear,enable,setStale,setWavBits};
}
