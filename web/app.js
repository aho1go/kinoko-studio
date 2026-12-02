(()=>{
'use strict';
const $=id=>document.getElementById(id);
const engine=kinokoEngines[kinokoDefaultEngineVersion];
const {clamp,wavLabels}=kinokoUtil;
const pack=(audio,bits)=>kinokoUtil.pack(audio,engine.RATE,bits);
const {
  RATE,START,defaults,limit,filterCoefficients,isSingle,accentFrames,linkedFinish,
  stopTime,blendBounds,handPositions,rollSpeedTarget,forceAt,blendAtTime,
  loadPlate,auditionRenderer,strikeTrace,externalWav,midiPerformance
}=engine;
window.KinokoTheme?.bind($('theme-mode'));
const transport=$('transport'), transportMarker=$('transport-sentinel');
if(typeof IntersectionObserver==='function'){
  new IntersectionObserver(([entry])=>{
    transport.dataset.pinned=String(!entry.isIntersecting&&entry.boundingClientRect.bottom<=0);
  }).observe(transportMarker);
}
if(typeof ResizeObserver==='function'){
  new ResizeObserver(([entry])=>{
    const height=entry.target.getBoundingClientRect().height;
    $('studio-main').style.setProperty('--transport-scroll-margin',Math.ceil(height+10)+'px');
  }).observe(transport);
}
const positionDefs=[
  ['position','中心 / 単発・強打の打点',-100,100,1,'','左右対称のときの中心。単発・強打のMIDIノートにも使います。'],
  ['linkedHands','左右を中心から同じ距離にする',0,1,1,'','チェックを外すと左手と右手の打点を別々に動かせます。'],
  ['handSpread','中心からの距離',0,100,1,'%','端に近いところでは、両方が板に収まる距離に揃えます。'],
  ['leftStrike','左手の打点',-100,100,1,'','左手を板のどちら側にも移動できます。'],
  ['rightStrike','右手の打点',-100,100,1,'','右手を板のどちら側にも移動できます。'],
  ['size','シンバル径の目安',16,24,.5,'″','大きいほど音が低くなります。同じ録音を使う近似です。'],
  ['cupSize','カップの大きさ：小 ↔ 大',-50,50,1,'','ベル（カップ）の大小による音色を近似します。実寸ではなく、径とは別の設定です。'],
  ['linkedPitch','素材と共鳴の音程を連動',0,1,1,'','オンは径による音程変化を録音と共鳴で揃えます。オフは従来の別々の変化。20インチでは同じです。']
];
const resonanceDefs=[
  ['damp','打ち止め後の止め方',0,2,1,'','自然に響かせる／マレットで徐々に止める（約0.75秒）／すぐ止める（約45 ms）。'],
  ['decay','余韻の長さ',.45,2.60,.05,'×','1.00が前の長さ。打ち止め後の共鳴を短く／長くします。強打WAV自体の長さは変わりません。'],
  ['sampleTail','素材の余韻を残す',0,1,1,'','自然に響かせるとき、打ち止め直前の通常打の録音を少し長く残します。長めの単打WAVで効果が出やすく、強打の余韻補完とは別です。'],
  ['drift','共鳴のずれ幅',0,100,1,'%','下げると共鳴の位置が固定に近づきます。'],
  ['deep','胴鳴りの下',0,100,1,'%','足される共鳴の620 Hz付近より下だけを調整。'],
  ['amount','共鳴の量',0,100,1,'%','ロールに混ぜる共鳴全体。0なら板の基本音だけ。'],
  ['high','余韻のHigh：金属光沢',0,18,1,' dB','内蔵・20インチでは主に約2.4〜5.3 kHzの共鳴を強めます。超高域を足すEQではありません。']
];
const scoreDefs=[
  ['bpm','テンポ',40,240,1,' BPM','四分音符を1拍とします。'],
  ['beats','ロールの長さ',0,16,.5,' 拍','0.5拍＝八分音符。0拍は単発。音源WAVの長さには依存しません。']
];
const velocityDefs=[
  ['strengthStart','開始の強さ',1,126,1,'','最初の一打のベロシティ。音量だけでなく高域や共鳴の励起も変わります。'],
  ['strengthEnd','到達時の強さ',1,126,1,'','到達拍から打ち止めまではこの強さ。開始値より下げればデクレッシェンド。'],
  ['strengthAt','強さの到達拍',0,16,.5,' 拍','打ち始めから数えます。0拍なら最初から到達時の強さ。演奏が短い場合は打ち止めが上限。']
];
const timeDefs=[
  ['ring','Roll Blend：開始',0,100,1,'%','小さいほど一打ずつ、大きいほど滑らか。'],
  ['ringEnd','Roll Blend：終了',0,100,1,'%','ロールの後半で使うつながり。'],
  ['blendBegin','Blendの変化を始める拍',0,16,.5,' 拍','その拍までは開始値を保ちます。'],
  ['blendReach','Blendの終了値に届く拍',0,16,.5,' 拍','打ち始めから数えます。開始拍より前を指定すると開始拍で切り替わります。'],
  ['singleVelocity','単発の強さ',1,126,1,'','ロールが0拍のときに使うベロシティ。'],
  ['speedStart','連打の速さ：開始',5,25,.1,' 打/秒','左右合計。ロールを打ち始めたときの速さ。'],
  ['speedEnd','連打の速さ：終了',5,25,.1,' 打/秒','左右合計。打ち止めの位置に向けて直線で変化します。'],
];
const toneDefs=[
  ['mallet','マレット',0,2,1,'','Soft / Mid / Hard。ひとつの録音から打撃と明るさを変える近似。'],
  ['wrap','マレットの巻き材',0,2,1,'','同じ実録音から接触音と減衰を変える近似。硬さとは別に選びます。'],
  ['ppPress','弱音の押し込み',0,100,1,'%','弱打で接触を長めにして、高域を丸め、低い響きを残します。強くなると自然に抜けます。'],
  ['malletCore','強打時の芯',0,100,1,'%','強打だけ、マレットの芯の硬さが出るように、立ち上がりと明るさを変えます。'],
  ['tone','Soft Roundness',0,160,1,'%','100%を超えると、弱打の高域をさらに丸めます。既定72%。'],
  ['coupling','Roll Shimmer',0,100,1,'%','ロール中の中高域。余韻のHighとは別。'],
  ['variation','Variation',0,100,1,'%','連打の一打ごとの音色差。'],
  ['memory','Bloom Memory',0,100,1,'%','ロール中の明るさの残り方。']
];
const bodyDefs=[
  ['body','Plate Body',0,100,1,'%','板の低〜中低域の厚さ。'],
  ['swell','Body Swell',0,100,1,'%','板がうねる深さ。'],
  ['width','Strike Width',0,100,1,'%','左右の打点をステレオに出す量。'],
  ['contact','Contact Damping',0,100,1,'%','次の打撃が前の振動を吸う量。'],
  ['rocking','Rocking',0,100,1,'%','板の傾きによるタイミングと強さの差。'],
  ['gain','出力レベル',-36,0,.5,' dB','音色比較では固定がおすすめ。']
];
const sfzDefs=[
 ['accentOn','指定した拍に強打を入れる',0,1,1,'','通常のロールはそのまま。選んだ拍に録音の打音を1つ重ねます。'],
 ['accentBeat','強打を入れる拍',0,16,.5,' 拍','0拍は最初。ロールの範囲外では鳴らしません。打ち止めと同じ拍なら強打は1回だけ。'],
 ['sfz','最後の強打',0,1,1,'','指定拍の強打とは別にオンにできます。'],
 ['finishMode','最後のつなぎ方',0,1,1,'','「板につなげる」は直前に間を作り、強打を同じ板の揺れに反映します。'],
 ['finishGap','最後の一打の前の間',0,80,1,' ms','この幅の中の通常打を外します。0で通常打を間引きません。'],
 ['finishRock','強打後の板の揺れ',0,100,1,'%','強打がすでに揺れている板に加える力。0で追加なし。'],
 ['sfzGain','強打WAVの音量',-42,0,1,' dB','指定拍と打ち止めの強打に共通。'],
 ['accentRes','強打を共鳴に送る量',0,100,1,'%','0%は録音を重ねるだけ。上げると打音の頭が板の共鳴を励起し、その後の響きにも効きます。'],
 ['accentTail','強打WAVの高域余韻をつなぐ',0,1,1,'','素材が切れる直前の中高域から明るさと減り方を推定し、最後の強打の余韻だけを補います。消音時は無効。'],
 ['accentTouch','強打をその後のロールで抑える',0,100,1,'%','0拍目や途中の強打の余韻を、続くマレットの接触で段々抑えます。上げるほど高域が先に静まります。'],
 ['accentHPF','HPF：低域をカット',0,12000,1,' Hz','一番左はオフ。上げるほど強打の低域を削ります。'],
 ['accentHPQ','HPFのQ',.35,4,.001,'','0.707が標準。上げるとカット付近に山ができます。フィルターがオフのときは無効。'],
 ['accentLPF','LPF：高域をカット',0,20000,1,' Hz','一番左はオフ。下げると強打の高域を丸めます。'],
 ['accentLPQ','LPFのQ',.35,4,.001,'','0.707が標準。上げるとカット付近が強く鳴ります。フィルターがオフのときは無効。']
];
const checkKeys=['sfz','linkedHands','linkedPitch','accentOn','accentTail','sampleTail'];
const cutoffKeys=['accentHPF','accentLPF'];
const limits={accentHPF:12000,accentLPF:20000};
const sliderToHz=(k,v)=>v<=0?0:Math.round(20*Math.pow(limits[k]/20,(v-1)/999));
const hzToSlider=(k,h)=>h<=0?0:Math.round(1+999*limit(Math.log(h/20)/Math.log(limits[k]/20),0,1));
const exactHz={};
const defs=[...sfzDefs,...positionDefs,...resonanceDefs,...scoreDefs,...velocityDefs,...timeDefs,...toneDefs,...bodyDefs];
const inputs={}, values={}, controlRows={}, rowRoot={}, knobs={}, ranges={}, resetHints={};
const dialKeys=new Set(['decay','ppPress','malletCore','accentHPQ','accentLPQ','sfzGain','high','gain']);
const svgNode=(kind,attributes={})=>{
  const el=document.createElementNS('http://www.w3.org/2000/svg',kind);
  for(const [name,value] of Object.entries(attributes))el.setAttribute(name,value);
  return el;
};
const polar=(t,r)=>{
  const a=(-135+270*t)*Math.PI/180;
  return [24+r*Math.sin(a),24-r*Math.cos(a)].map(n=>Number(n.toFixed(3)));
};
const dialArc=t=>t>0?'M'+polar(0,19).join(' ')+' A19 19 0 '+(t>2/3?1:0)+' 1 '+polar(t,19).join(' '):'';
const dialLine=(el,t,r1,r2)=>{
  const [x1,y1]=polar(t,r1),[x2,y2]=polar(t,r2);
  for(const [k,v] of Object.entries({x1,y1,x2,y2}))el.setAttribute(k,v);
};
function mountDial(row,i,h,edit){
  const wrap=document.createElement('div');wrap.className='knob-wrap';
  const dial=document.createElement('div');dial.className='knob';
  const face=svgNode('svg',{viewBox:'0 0 48 48','aria-hidden':'true',focusable:'false'});
  const arc=svgNode('path',{class:'knob-track',d:dialArc(1)});
  const progress=svgNode('path',{class:'knob-progress'});
  const body=svgNode('circle',{class:'knob-body',cx:24,cy:24,r:14.5});
  const pointer=svgNode('line',{class:'knob-pointer'}), factory=svgNode('line',{class:'knob-default'});
  face.append(arc,progress,body,pointer,factory);
  wrap.append(dial,h);dial.append(i,face);row.append(wrap);
  let drag=null;
  dial.addEventListener('pointerdown',e=>{
    if(i.disabled||e.button!==0||drag)return;
    i.focus({preventScroll:true});dial.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:Number(i.value)};
  });
  dial.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId||i.disabled)return;
    const min=Number(i.min),max=Number(i.max),step=Number(i.step);
    const delta=(drag.y-e.clientY+e.clientX-drag.x)/(e.shiftKey?520:130)*(max-min);
    const next=limit(min+Math.round((drag.start+delta-min)/step)*step,min,max);
    const val=String(Number(next.toFixed(6)));
    if(val!==i.value){i.value=val;edit({type:'input'});}
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])dial.addEventListener(event,()=>{drag=null;});
  return {dial,progress,pointer,factory};
}
function mountRange(row,i,h){
  const shell=document.createElement('div');shell.className='parameter-range';
  const ticks=document.createElement('div');ticks.className='range-ticks';ticks.setAttribute('aria-hidden','true');
  const names=['range-default','range-center','range-min-label','range-center-label','range-max-label'];
  const [factory,center,minLabel,centerLabel,maxLabel]=names.map(name=>{
    const el=document.createElement('span');el.className=name;ticks.append(el);return el;
  });
  shell.append(i,ticks);row.append(shell,h);
  return {shell,factory,center,minLabel,centerLabel,maxLabel};
}
function installFactoryReset(k,node,input){
  installResetGesture(node,input,()=>{
    if(input.disabled)return;
    const value=limit(defaults[k],cutoffKeys.includes(k)?sliderToHz(k,Number(input.min)):Number(input.min),
      cutoffKeys.includes(k)?sliderToHz(k,Number(input.max)):Number(input.max));
    if((cutoffKeys.includes(k)?exactHz[k]:Number(input.value))===value)return;
    setControl(k,value);
    // Use the same announce/edit path as direct changes. 'change' preserves
    // the exact Hz value instead of quantizing it again from the slider tick.
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
}
function installResetGesture(node,input,apply){
  input.setAttribute('aria-keyshortcuts','Delete Backspace');
  input.addEventListener('keydown',e=>{
    if(input.disabled||!(e.key==='Delete'||e.key==='Backspace'))return;
    e.preventDefault();if(!e.repeat)apply();
  });
  let press=null,lastTap=null,lastTouch=-Infinity,lastDrag=-Infinity;
  node.addEventListener('pointerdown',e=>{
    if(input.disabled||e.button!==0||e.isPrimary===false)return;
    press={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,touch:e.pointerType==='touch',moved:false};
  });
  const distance=(p,e)=>Math.hypot(p.x-e.clientX,p.y-e.clientY);
  node.addEventListener('pointermove',e=>{
    if(!press||press.id!==e.pointerId)return;
    if(distance(press,e)>7)press.moved=true;
  });
  node.addEventListener('pointerup',e=>{
    if(!press||press.id!==e.pointerId)return;
    const tap=press;press=null;
    if(tap.touch)lastTouch=e.timeStamp;
    if(tap.moved||distance(tap,e)>7){
      if(!tap.touch)lastDrag=e.timeStamp;
      lastTap=null;return;
    }
    if(!tap.touch||input.disabled||e.timeStamp-tap.t>280){lastTap=null;return;}
    if(lastTap&&e.timeStamp-lastTap.t<=320&&distance(lastTap,e)<=24){
      lastTap=null;e.preventDefault();apply();
    }else lastTap={x:e.clientX,y:e.clientY,t:e.timeStamp};
  });
  for(const event of ['pointercancel','lostpointercapture'])node.addEventListener(event,e=>{
    if(press?.id===e.pointerId){press=null;lastTap=null;}
  });
  node.addEventListener('dblclick',e=>{
    if(input.disabled||e.timeStamp-lastTouch<650||e.timeStamp-lastDrag<450)return;
    e.preventDefault();apply();
  });
}
function rangeLabel(k,n){
  if(cutoffKeys.includes(k))return n===0?'オフ':n.toLocaleString('ja-JP')+' Hz';
  return k==='position'||k==='leftStrike'||k==='rightStrike'?valueText(k,n):n+units[k];
}
function refreshControlScales(k){
  const i=inputs[k],lo=Number(i.min),hi=Number(i.max),span=hi-lo;
  if(!knobs[k]&&!ranges[k])return;
  const log=cutoffKeys.includes(k),display=n=>log?sliderToHz(k,n):n;
  const factory=limit(log?hzToSlider(k,defaults[k]):defaults[k],lo,hi);
  const toUnit=n=>span>0?clamp((n-lo)/span):0;
  const touched=toUnit(Number(i.value)),origin=toUnit(factory);
  const hint='工場既定値：'+valueText(k,log?limit(defaults[k],display(lo),display(hi)):factory)+'。ダブルクリック／ダブルタップ、またはフォーカスして Delete／Backspace で戻します。';
  if(resetHints[k].textContent!==hint)resetHints[k].textContent=hint;
  const knob=knobs[k];
  if(knob){
    knob.progress.setAttribute('d',dialArc(touched));
    dialLine(knob.pointer,touched,5,12);dialLine(knob.factory,origin,17,22);
    knob.dial.setAttribute('data-disabled',String(i.disabled));
    return;
  }
  const range=ranges[k],middle=log?hzToSlider(k,k==='accentHPF'?500:1000):
    lo<0&&hi>0?0:k==='size'?20:k==='bpm'?120:k==='beats'?8:null;
  range.shell.style.setProperty('--current-track',100*touched+'%');
  range.factory.style.left=100*origin+'%';
  range.center.hidden=range.centerLabel.hidden=middle===null||middle<=lo||middle>=hi;
  // BPM unit appears once at the right endpoint to avoid colliding with
  // the 120 landmark in the two-column mobile controls.
  range.minLabel.textContent=k==='bpm'?String(lo):rangeLabel(k,display(lo));
  range.maxLabel.textContent=rangeLabel(k,display(hi));
  if(!range.center.hidden){
    range.center.style.left=range.centerLabel.style.left=100*toUnit(middle)+'%';
    // The log slider is discretized; the label names the nominal Hz landmark.
    range.centerLabel.textContent=k==='bpm'?String(middle):rangeLabel(k,log?(k==='accentHPF'?500:1000):middle);
  }
}
const build=(root,items)=>{
  for(const [k,label,min,max,step,unit,hint] of items){
    const row=document.createElement('div');row.className='ctrl';
    row.innerHTML='<div class="row"><label></label><output></output></div>'+(k==='finishMode'?'<select><option value="0">重ねる（従来）</option><option value="1">板につなげる</option></select>':k==='damp'?'<select><option value="0">自然に響かせる</option><option value="1">マレットで徐々に止める</option><option value="2">すぐ止める</option></select>':k==='wrap'?'<select><option value="0">毛糸</option><option value="1">コード</option><option value="2">フェルト</option></select>':k==='mallet'?'<select><option value="0">Soft</option><option value="1">Mid</option><option value="2">Hard</option></select>':checkKeys.includes(k)?'<input type="checkbox">':'<input type="range">')+'<small></small>';
    const l=row.querySelector('label'),o=row.querySelector('output'),i=row.querySelector(['mallet','wrap','damp','finishMode'].includes(k)?'select':'input'),h=row.querySelector('small');
    l.textContent=label;l.htmlFor='control-'+k;
    i.id=l.htmlFor;i.min=min;i.max=cutoffKeys.includes(k)?1000:max;i.step=step;i.value=defaults[k];
    if(cutoffKeys.includes(k))exactHz[k]=defaults[k];o.htmlFor=i.id;
    if(checkKeys.includes(k)){
      i.checked=!!defaults[k];i.className='toggle';i.setAttribute('role','switch');
      l.className='toggle-label';l.append(i);o.hidden=true;
    }
    h.id='hint-'+k;h.textContent=hint;i.setAttribute('aria-describedby',h.id);
    root.append(row);controlRows[k]=row;rowRoot[k]=root.id;inputs[k]=i;values[k]=o;
    const edit=e=>{
      if(cutoffKeys.includes(k)){
        // A change event after input should not re-quantize a restored preset.
        const pos=Number(i.value);
        if(e?.type==='input'||pos!==hzToSlider(k,exactHz[k]))exactHz[k]=sliderToHz(k,pos);
      }
      announce();
    };
    if(!checkKeys.includes(k)&&!['mallet','wrap','damp','finishMode'].includes(k)){
      if(dialKeys.has(k))knobs[k]=mountDial(row,i,h,edit);else ranges[k]=mountRange(row,i,h);
      installFactoryReset(k,knobs[k]?.dial??i,i);
      const reset=document.createElement('span');reset.id='default-'+k;reset.className='sr-only';
      row.append(reset);resetHints[k]=reset;i.setAttribute('aria-describedby',h.id+' '+reset.id);
    }
    i.addEventListener('input',edit);
    i.addEventListener('change',edit);
  }
};
const only=(list,keys)=>list.filter(([k])=>keys.includes(k)), except=(list,keys)=>list.filter(([k])=>!keys.includes(k));
build($('quick-finish'),only(sfzDefs,['sfz','finishMode']));
build($('finish-fine'),only(sfzDefs,['finishGap','finishRock']));
build($('sfz-controls'),only(sfzDefs,['accentOn','accentBeat','sfzGain','accentRes','accentTouch','accentTail']));
build($('accent-filter'),['accentHPF','accentLPF','accentHPQ','accentLPQ'].map(key=>sfzDefs.find(([k])=>k===key)));
build($('positions'),positionDefs);
build($('score-controls'),scoreDefs);
build($('force-controls'),velocityDefs);
build($('time-controls'),timeDefs);
build($('quick-tone'),only(toneDefs,['mallet']));
build($('mallet-detail'),only(toneDefs,['wrap','ppPress','malletCore','tone']));
build($('tone-controls'),except(toneDefs,['mallet','wrap','ppPress','malletCore','tone']));
build($('res-controls'),['decay',...resonanceDefs.map(([k])=>k).filter(k=>k!=='decay')].map(key=>resonanceDefs.find(([k])=>k===key)));
build($('main-output'),only(bodyDefs,['gain']));
build($('plate-controls'),except(bodyDefs,['gain']));
const advanced=$('advanced-settings'),advancedStorageKey='kinoko.advanced.open';
try{advanced.open=sessionStorage.getItem(advancedStorageKey)==='1';}catch{/* Local/offline browsers can deny storage. */}
advanced.addEventListener('toggle',()=>{
  try{sessionStorage.setItem(advancedStorageKey,advanced.open?'1':'0');}catch{/* Optional. */}
});
const studioTabs=[['tab-roll','more'],['tab-accent','accents'],['tab-resonance','panel-resonance']];
function selectTab(index,focus=false){
  for(const [i,[button,panel]] of studioTabs.entries()){
    const selected=i===index;
    $(button).setAttribute('aria-selected',String(selected));
    $(button).tabIndex=selected?0:-1;
    $(panel).hidden=!selected;
  }
  if(focus)$(studioTabs[index][0]).focus();
}
for(const [i,[id]] of studioTabs.entries()){
  const tab=$(id);
  tab.addEventListener('click',()=>selectTab(i));
  tab.addEventListener('keydown',e=>{
    const n=studioTabs.length;
    const next=e.key==='ArrowRight'?(i+1)%n:e.key==='ArrowLeft'?(i+n-1)%n:e.key==='Home'?0:e.key==='End'?n-1:-1;
    if(next>=0){e.preventDefault();selectTab(next,true);}
  });
}
selectTab(0);
const read=()=>Object.fromEntries(defs.map(([k])=>[k,checkKeys.includes(k)?Number(inputs[k].checked):cutoffKeys.includes(k)?exactHz[k]:Number(inputs[k].value)]));
function setControl(k,v){if(checkKeys.includes(k))inputs[k].checked=!!v;else if(cutoffKeys.includes(k)){exactHz[k]=v;inputs[k].value=hzToSlider(k,v);}else inputs[k].value=v;}
const plateCentre=270, plateRadius=200;
const xOf=(pos,size)=>plateCentre+plateRadius*(size/24)*pos;
// Schematic only. Both Bézier segments have linear x, so the markers can use
// the same surface as the outline. All control heights rise outward (SVG y
// increases downward), and the shoulder has the same slope on both sides.
function plateProfile(cupSize){
  const cup=cupSize/50, bell=52+20*cup, body=plateRadius-bell;
  const shoulder=75, slope=.13, thickness=5;
  const right=[[0,47-8*cup],[bell/3,47-8*cup],[2*bell/3,shoulder-slope*bell/3],[bell,shoulder],
    [bell+body/3,shoulder+slope*body/3],[bell+2*body/3,92],[plateRadius,101]];
  const top=[...right.slice(1).reverse().map(([x,y])=>[-x,y]),...right];
  const lower=[...top].reverse().map(([x,y])=>[x,y+thickness]);
  const point=([x,y])=>(plateCentre+x).toFixed(3)+' '+y.toFixed(3);
  const curves=points=>{
    let path='';
    for(let i=1;i<points.length;i+=3)path+='C'+points.slice(i,i+3).map(point).join(' ');
    return path;
  };
  const yAt=pos=>{
    const r=plateRadius*Math.abs(pos), i=r<bell?0:3, t=i?(r-bell)/body:r/bell, u=1-t;
    return u*u*u*right[i][1]+3*u*u*t*right[i+1][1]+3*u*t*t*right[i+2][1]+t*t*t*right[i+3][1]+thickness/2;
  };
  return {path:'M'+point(top[0])+curves(top)+'L'+point(lower[0])+curves(lower)+'Z',yAt};
}
// Display the transfer function of the very same digital biquads used by the WAV renderer.
const filterX=hz=>38+300*Math.log(hz/20)/Math.log(1000);
const filterY=db=>12+(24-limit(db,-48,24))*85/72;
function drawFilterGrid(){
  const g=$('filterGrid'),ns='http://www.w3.org/2000/svg';
  const add=(tag,props,label)=>{
    const e=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(props))e.setAttribute(k,v);
    if(label)e.textContent=label;g.append(e);
  };
  for(const [hz,label] of [[20,'20'],[100,'100'],[1000,'1k'],[10000,'10k'],[20000,'20 kHz']]){
    const x=filterX(hz);add('path',{d:'M'+x+' 12V97',stroke:'var(--edge)'});
    add('text',{x,y:113,fill:'var(--muted)','font-size':10,'text-anchor':hz===20000?'end':'middle'},label);
  }
  for(const db of [24,0,-24,-48]){
    const y=filterY(db);add('path',{d:'M38 '+y+'H338',stroke:db===0?'var(--graph-edge)':'var(--edge)'});
    add('text',{x:33,y:y+3,fill:'var(--muted)','font-size':10,'text-anchor':'end'},(db>0?'+':'')+db);
  }
  add('text',{x:7,y:113,fill:'var(--muted)','font-size':10},'dB');
}
drawFilterGrid();
function drawFilter(p,accent){
  const pairs=[[p.accentHPF,true,p.accentHPQ],[p.accentLPF,false,p.accentLPQ]];
  const coeffs=pairs.filter(([hz])=>hz>0).map(z=>filterCoefficients(...z));
  const cuts=pairs.filter(([hz])=>hz>0).map(([hz])=>'M'+filterX(Math.max(20,hz)).toFixed(2)+' 12V97').join(' ');
  let path='';
  for(let j=0;j<=148;j++){
    const hz=20*1000**(j/148),w=2*Math.PI*hz/RATE,c=Math.cos(w),sin=Math.sin(w),c2=Math.cos(2*w),s2=Math.sin(2*w);
    let db=0;
    for(const [b0,b1,a1,a2] of coeffs){
      const num=Math.hypot(b0+b1*c+b0*c2,b1*sin+b0*s2);
      const den=Math.hypot(1+a1*c+a2*c2,a1*sin+a2*s2);
      db+=20*Math.log10(Math.max(1e-12,num/den));
    }
    path+=(j?' L':'M')+filterX(hz).toFixed(2)+' '+filterY(db).toFixed(2);
  }
  $('filterCurve').setAttribute('d',path);
  $('filterCuts').setAttribute('d',cuts);
  $('filterCurve').setAttribute('opacity',accent?'1':'.55');
  const label=(hz,q)=>hz?hz.toLocaleString('ja-JP')+' Hz、Q '+q.toFixed(3):'オフ';
  $('filterCaption').textContent='HPF：'+label(p.accentHPF,p.accentHPQ)+' / LPF：'+label(p.accentLPF,p.accentLPQ)+(accent?'':'（強打なし）');
}
const advancedKeys=[
  ...timeDefs,...velocityDefs,...resonanceDefs,
  ...except(sfzDefs,['sfz','finishMode']),
  ...only(toneDefs,['coupling','variation','memory']),...except(bodyDefs,['gain'])
].map(([k])=>k);
// Issue #74: compare with the loaded preset, or with the defaults when nothing
// has been loaded. Each A/B draft keeps its own baseline.
const defaultBaseline=()=>({kind:'default',p:{...defaults},refs:sourceNodes.map(()=>({kind:'builtin'}))});
let baseline=null;
const sameRef=(a,b)=>a.kind===b.kind&&(a.kind!=='file'||a.signature===b.signature);
const changeMarks=new Map(), tabBadges=new Map();
// Advanced rows are built into fixed panels, so their tab is known without DOM queries.
const tabOfRoot={'time-controls':0,'force-controls':0,'finish-fine':1,'sfz-controls':1,'accent-filter':1,'res-controls':2,'tone-controls':2,'plate-controls':2};
function markLabel(label,changed,note){
  let mark=changeMarks.get(label);
  if(!mark){
    mark=document.createElement('span');mark.className='change-note sr-only';
    label.append(mark);changeMarks.set(label,mark);
  }
  label.dataset.changed=String(changed);
  mark.textContent=changed?'（'+note+'）':'';
  if(changed)label.title=note;else label.removeAttribute('title');
}
function updateAdvancedCount(p,active,linked){
  baseline??=defaultBaseline();
  const base=baseline.p, fromFile=baseline.kind==='file';
  const single=isSingle(p);
  const effective=(k,q)=>k==='blendBegin'||k==='strengthAt'?Math.min(p.beats,q[k]):
    k==='blendReach'?Math.min(p.beats,Math.max(p.blendBegin,q.blendReach)):q[k];
  const advancedSet=new Set(advancedKeys);
  const perTab=studioTabs.map(()=>0);
  let n=0;
  for(const [k] of defs){
    // The editor already knows which controls apply. Parent panels (rather than
    // rows) hide these few groups; opening or changing tabs must not affect n.
    const applies=!(inputs[k].disabled||controlRows[k].hidden||(k==='accentBeat'&&p.accentBeat>p.beats)||
       (['finishGap','finishRock'].includes(k)&&!linked)||
       (['strengthStart','strengthEnd','strengthAt'].includes(k)&&single));
    const changed=applies&&Math.abs(effective(k,p)-effective(k,base))>1e-7;
    const shown=['damp','finishMode'].includes(k)?optionText(k,base[k]):valueText(k,base[k]);
    markLabel(controlRows[k].querySelector('label'),changed,(fromFile?'読み込んだ値':'既定値')+'：'+shown);
    if(changed&&advancedSet.has(k)){n++;const t=tabOfRoot[rowRoot[k]];if(t>=0)perTab[t]++;}
  }
  const refs=sourceNodes.map(fileRef);
  sourceNodes.forEach((node,i)=>{
    const label=$(node==='source'?'sourceLabel':'sfzSourceLabel');
    const counted=node==='sfz-source';
    const changed=(!counted||active)&&!sameRef(refs[i],baseline.refs[i]);
    const ref=baseline.refs[i];
    const name=ref.kind==='file'?ref.name:Array.from($(node).options??[]).find(o=>o.value===ref.kind)?.textContent??ref.kind;
    if(label)markLabel(label,changed,(fromFile?'読み込んだ値':'既定値')+'：'+name);
    if(changed&&counted){n++;perTab[tabOfRoot['sfz-controls']]++;}
  });
  studioTabs.forEach(([button],i)=>{
    let badge=tabBadges.get(button);
    if(!badge){
      const shown=document.createElement('span'),spoken=document.createElement('span');
      shown.setAttribute('aria-hidden','true');spoken.className='sr-only';
      badge=document.createElement('span');badge.className='tab-count';badge.append(shown,spoken);
      $(button).append(badge);tabBadges.set(button,badge={badge,shown,spoken});
    }
    badge.badge.hidden=perTab[i]===0;
    badge.shown.textContent=perTab[i]?String(perTab[i]):'';
    badge.spoken.textContent=perTab[i]?'（変更 '+perTab[i]+'件）':'';
  });
  const count=$('advanced-count');
  count.textContent=n?(fromFile?'読み込んだ設定から変更 ':'既定値と異なる設定 ')+n+'件':'';
  count.hidden=n===0;
  return {count:n,perTab};
}
const units=Object.fromEntries(defs.map(([k,,,,,unit])=>[k,unit]));
function valueText(k,v){
  const unit=units[k];
  return checkKeys.includes(k)?(v?'オン':'オフ'):cutoffKeys.includes(k)?(v?v.toLocaleString('ja-JP')+' Hz':'オフ'):['accentHPQ','accentLPQ'].includes(k)?v.toFixed(3):['damp','finishMode'].includes(k)?'':k==='mallet'?['Soft','Mid','Hard'][v]:k==='wrap'?['毛糸','コード','フェルト'][v]:['position','leftStrike','rightStrike'].includes(k)?(v===0?'中心':(v<0?'左 ':'右 ')+Math.abs(v)+'%'):k==='decay'?v.toFixed(2)+'×':k==='high'&&v>0?'+'+v+unit:v+unit;
}
// Select rows show no output; name their option instead when a value is quoted.
const optionText=(k,v)=>Array.from(inputs[k].options??[]).find(o=>Number(o.value)===v)?.textContent??String(v);
function announce(){
  const p=read();
  for(const [k] of defs){
    values[k].value=valueText(k,p[k]);
    inputs[k].setAttribute('aria-valuetext',values[k].value);
  }
  const profile=plateProfile(p.cupSize);
  $('plateProfile').setAttribute('d',profile.path);
  $('plateShape').setAttribute('transform','translate(270 0) scale('+(p.size/24)+' 1) translate(-270 0)');
  const single=isSingle(p);
  $('rightDot').setAttribute('visibility',single?'hidden':'visible');$('rightGuide').setAttribute('visibility',single?'hidden':'visible');
  inputs.linkedHands.disabled=single;inputs.handSpread.disabled=single||!p.linkedHands;
  inputs.leftStrike.disabled=inputs.rightStrike.disabled=single||!!p.linkedHands;
  const [l,r]=single?[p.position/100,p.position/100]:handPositions(p);
  const x=xOf(l,p.size),z=xOf(r,p.size),ly=profile.yAt(l),ry=profile.yAt(r);
  const line=(id,x,y)=>{const e=$(id);e.setAttribute('x1',x);e.setAttribute('x2',x);e.setAttribute('y2',y);};
  line('leftGuide',x,ly);line('rightGuide',z,ry);
  $('leftDot').setAttribute('cx',x);$('leftDot').setAttribute('cy',ly);
  $('rightDot').setAttribute('transform','translate('+z+' '+ry+')');
  $('sizeCaption').textContent=p.size+'″ 相当';
  $('sv-state').textContent=single?'単発 '+Math.round(l*100):'左 '+Math.round(l*100)+' / 右 '+Math.round(r*100);
  controlRows.singleVelocity.hidden=!single;
  for(const k of ['ring','ringEnd','blendBegin','blendReach','speedStart','speedEnd'])
    inputs[k].disabled=single;
  $('force-panel').hidden=single;
  const accents=accentFrames(p), active=accents.length>0;
  const terminal=accents.includes(Math.round(stopTime(p)*RATE)), linked=linkedFinish(p);
  controlRows.finishMode.hidden=!terminal;
  $('finish-fine').hidden=!linked;
  $('finishSummary').textContent=single?'単発のときは最後の強打を追加しません。':!terminal?'オンにすると打ち止めに一打入れます。':linked?'直前の通常打を整理して、同じ板の揺れにつなげます。':'これまでどおり、最後に強打WAVを重ねます。';
  inputs.sfz.disabled=inputs.damp.disabled=inputs.accentOn.disabled=single;
  inputs.accentBeat.disabled=single||!p.accentOn;
  for(const k of ['sfzGain','accentRes','accentHPF','accentLPF','accentHPQ','accentLPQ'])
    inputs[k].disabled=!active||(k==='accentHPQ'&&!p.accentHPF)||(k==='accentLPQ'&&!p.accentLPF);
  inputs.sampleTail.disabled=single||!!p.damp;
  inputs.accentTail.disabled=!terminal||!!p.damp;
  inputs.accentTouch.disabled=!accents.some(f=>f<Math.round(stopTime(p)*RATE));
  accentSourceInfo(active);updateAdvancedCount(p,active,linked);
  $('accentRangeStatus').textContent=filterError(p)||(p.accentOn&&p.accentBeat>p.beats?'指定拍がロールの外にあるため、その強打は鳴りません。':'');
  for(const [k] of defs)refreshControlScales(k);
  drawFilter(p,active);
  const stop=stopTime(p), elapsed=stop-START, [,arrival]=blendBounds(p);
  const planX=t=>elapsed>0?18+244*limit((t-START)/elapsed,0,1):18;
  const y=a=>65-55*a, ys=x=>y((x-5)/20);
  function planPath(f){return 'M'+Array.from({length:65},(_,i)=>[18+244*i/64,f(START+elapsed*i/64)].map(v=>v.toFixed(2)).join(' ')).join(' L');}
  $('blendCurve').setAttribute('d',single?'':planPath(t=>y(blendAtTime(p,t))));
  const rateVisible=!single;
  $('speedCurve').setAttribute('d',rateVisible?planPath(t=>ys(rollSpeedTarget(p,t))):'');
  $('strengthCurve').setAttribute('d',!single?planPath(t=>y(forceAt(p,t))):'');
  $('speedLegend').textContent=single?'単発では連打の設定を使いません。':'青：Blend（%）／黄：速度（5〜25打/秒）／紫：強さ（ベロシティ）。';
  $('arrivalDot').setAttribute('cx',planX(arrival));$('arrivalDot').setAttribute('cy',y(blendAtTime(p,arrival)));
  $('arrivalDot').setAttribute('visibility',single?'hidden':'visible');
  $('planTime').textContent=single?'0拍：単発':'打ち止め '+p.beats+'拍';
  $('scoreStatus').textContent=single?'単発。素材の先頭から1回鳴らします。':p.beats+'拍 = '+elapsed.toFixed(3).replace(/0+$/,'').replace(/\.$/,'')+'秒（打ち始めから）。余韻は拍数に含めません。';
  $('timingNote').textContent=!single&&(p.blendBegin>p.beats||p.blendReach>p.beats||p.strengthAt>p.beats||p.blendReach<p.blendBegin)?'進行の拍はロールの範囲に収めます。Blendの到達拍は開始拍より前にはなりません。':'';
  updateTarget();
}
const svg=$('diagram');
let drag=null;
function diagramX(e){
  const b=svg.getBoundingClientRect();
  if(!b.width)return null;
  return limit(((e.clientX-b.left)/b.width*540-270)/(200*(read().size/24)),-1,1);
}
function choose(x){
  const p=read();
  if(drag==='position')setControl('position',Math.round(x*100));
  else if(drag==='handSpread')setControl('handSpread',Math.round(Math.min(Math.abs(x-p.position/100),1-Math.abs(p.position/100))*100));
  else setControl(drag,Math.round(x*100));
  announce();
}
svg.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  const x=diagramX(e);if(x===null)return;
  const p=read();const [l,r]=handPositions(p);
  drag=isSingle(p)?'position':p.linkedHands?'handSpread':Math.abs(x-l)===Math.abs(x-r)?(x<0?'leftStrike':'rightStrike'):Math.abs(x-l)<Math.abs(x-r)?'leftStrike':'rightStrike';
  choose(x);svg.setPointerCapture?.(e.pointerId);
});
svg.addEventListener('pointermove',e=>{if(e.buttons&1&&drag){const x=diagramX(e);if(x!==null)choose(x);}});
svg.addEventListener('pointerup',()=>{drag=null;});
svg.addEventListener('pointercancel',()=>{drag=null;});
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
function showOutputProtection(result){
  const meter=$('output-protection'), status=$('protection-state'), details=$('protection-reduction'), peak=$('output-sample-peak');
  const m=result?.outputProtection;
  const used=!!(m?.resonance.exceeded||m?.accent?.exceeded);
  if(meter.dataset.active!==String(used))meter.dataset.active=String(used);
  const set=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
  set(status,m?(used?'出力保護が作動':'出力保護：未作動'):'出力保護：未生成');
  const reduction=stage=>stage.maxReductionDb.toFixed(2)+' dB';
  set(details,m?'最大減衰　共鳴後 '+reduction(m.resonance)+' ／ 強打後 '+(m.accent?reduction(m.accent):'強打なし'):'最大減衰　未計測');
  const db=m?.peak>0?(20*Math.log10(m.peak)).toFixed(1)+' dBFS':m?'−∞ dBFS':'未計測';
  set(peak,'最終サンプルピーク（WAV変換前） '+db);
}
let bank,renderAudio,cacheKey='',cache=null,href='',audibleRender=null;
function setAudioSource(r,restart,position=null){
  const a=$('player');
  if(a.src!==r.playURL||!r.playURL){
    a.pause();
    if(href)URL.revokeObjectURL(href);
    r.playURL=href=URL.createObjectURL(r.blob);a.src=href;
  }else if(restart)a.currentTime=0;
  if(position!==null){
    const t=limit(position,0,Math.max(0,(r.pcm.byteLength-44)/4/RATE-.002)),src=a.src;
    try{a.currentTime=t;}
    catch{a.addEventListener('loadedmetadata',()=>{if(a.src===src)a.currentTime=t;},{once:true});}
  }
  audibleRender=r;showOutputProtection(r);
  return a;
}
const fftView=setupSpectrum($,setAudioSource,engine);
function wavBits(){
 const bits=Number($('wav-format').value);
 return bits===24||bits===32?bits:16;
}
$('wav-format').addEventListener('change',()=>fftView.setWavBits(wavBits()));
const sources=new Map();let count=0;
const pendingFile={source:null,'sfz-source':null};
const sourceNodes=['source','sfz-source'];
// Older non-VCSL builds retain the existing builtin controls and preset identifiers.
const factory=typeof factorySamples==='object'&&factorySamples?factorySamples:null;
const factoryCache=new Map();
if(factory){
 $('source').options[0].textContent='VCSL-Cym1（標準）';
 const accentSelect=$('sfz-source');
 const builtinAccent=Array.from(accentSelect.options).find(option=>option.value==='builtin');
 const sameAccent=Array.from(accentSelect.options).find(option=>option.value==='same');
 builtinAccent.textContent='VCSL-Cym1（fff）';
 sameAccent.textContent='ロールと同じ';
 accentSelect.insertBefore(sameAccent,builtinAccent);
 // Order is presentation only; never switch the existing default to "same".
 accentSelect.value='builtin';
 $('accentSourceHelp').textContent='指定拍と打ち止めに同じWAVを使います。ロールと同じ音にするには「ロールと同じ」を選び、「波形を生成」を押してください。別のWAVは「マレットと打点 → 素材・シンバル」から追加できます。';
 if(factory.bright)for(const node of sourceNodes){
  const option=document.createElement('option');
  option.value='vcsl-cym2';option.textContent=node==='source'?'VCSL-Cym2（明るい）':'VCSL-Cym2（fff）';
  $(node).append(option);
 }
 const presets=$('factory-preset');
 $('factory-preset-row').hidden=false;
 presets.addEventListener('change',()=>{
   const key=presets.value;
   if(!key)return;
   presets.value='';
   baseline=null;
   for(const [k] of defs)setControl(k,defaults[k]);
   for(const node of sourceNodes)applyRef(node,{kind:key});
   sourceInfo();announce();presetStatus((key==='builtin'?'VCSL-Cym1':'VCSL-Cym2')+' を適用しました。');
 });
}
function factoryBank(key){
 if(key!=='vcsl-cym2'||!factory?.bright)return null;
 if(!factoryCache.has(key))factoryCache.set(key,loadPlate(un64(factory.bright)));
 return factoryCache.get(key);
}
const fileSignature=bytes=>{
 let a=0x811c9dc5,b=0x6c62272e;
 for(let i=0;i<bytes.length;i++){
  const x=bytes[i];a=Math.imul(a^x,0x01000193);b=Math.imul((b+x)^i,0x27d4eb2d);
 }
 return [bytes.length,a>>>0,b>>>0].join(':');
};
function fileRef(node){
 if(pendingFile[node])return pendingFile[node];
 const key=$(node).value;
 const file=sources.get(key);
 return file?{kind:'file',name:file.name,signature:file.signature}:{kind:key==='same'||key==='vcsl-cym2'?key:'builtin'};
}
function applyRef(node,ref){
 if(ref.kind==='file'){
  const matches=Array.from(sources).filter(([,f])=>f.signature===ref.signature);
  const id=(matches.find(([,f])=>f.name===ref.name)??matches[0])?.[0];
  pendingFile[node]=id?null:ref;
  $(node).value=id??'builtin';
 }else{
  pendingFile[node]=null;$(node).value=ref.kind;
 }
}
function presetStatus(message){
 const missing=Object.entries(pendingFile).filter(([,p])=>p).map(([k,p])=>(k==='source'?'ロール':'強打')+'：'+p.name);
 $('presetStatus').textContent=message+(missing.length?' 再読込が必要 → '+missing.join(' / ')+'。':'');
}
function saveUrl(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),8000);
}
const presetFormat='OfficeAHO.KinokoStudio';
const supportedPresetFormats=new Set([presetFormat,'OfficeAHO.SuspendedCymbalStudio']);
// Old timing is accepted only at the JSON import boundary, never during rendering.
function convertOldTiming(p){
 const percent=key=>{
   const value=key in p?p[key]:100;
   if(!Number.isInteger(value)||value<0||value>100)throw Error('範囲外の設定: '+key);
   return value/100;
 };
 const stop=percent('stopAt'),blend=percent('blendAt');
 const beats=3.58*stop*2; // Old roll spanned 0.17–3.75 s at 120 BPM.
 const halfBeat=x=>Math.round(2*x)/2;
 const end=stop===0?0:Math.max(.5,halfBeat(beats));
 if(p.speedRamp!==1){
   const density=p.density??100;
   if(!Number.isInteger(density)||density<65||density>150)throw Error('範囲外の設定: density');
   // Approximate the old expression-driven tempo with start/end speeds.
   const rate=x=>Math.round(limit(x*density/100,5,25)*10)/10;
   p.speedStart=rate(10.7+6.1*17/127);
   p.speedEnd=rate(10.7+6.1*(17+100*Math.pow(stop,1.36))/127);
 }
 Object.assign(p,{bpm:120,beats:end,blendBegin:0,blendReach:Math.min(end,halfBeat(beats*blend)),
   strengthStart:defaults.strengthStart,strengthEnd:defaults.strengthEnd,
   strengthAt:Math.min(end,defaults.strengthAt),damp:0,accentOn:0});
}
// #160: the DSP engine a preset was made with. Files from before the field are engine 1.0,
// as every public release is. A version this build cannot play is refused, never played as another.
function presetEngine(data){
 const v=data.engine===undefined?'1.0':data.engine;
 if(typeof v!=='string'||!/^(?:0|[1-9][0-9]{0,3})[.](?:0|[1-9][0-9]{0,3})$/.test(v))throw Error('対応するStudioプリセットではありません。');
 if(!Object.hasOwn(kinokoEngines,v))throw Error('このプリセットは DSP エンジン '+v+' で作られています。このアプリが対応するエンジン（'+Object.keys(kinokoEngines).join('、')+'）では鳴らせないため、読み込みを止めました。');
 return v;
}
function restorePreset(data){
 if(!data||!supportedPresetFormats.has(data.format)||![1,2,3,4,5,6,7].includes(data.version)||!data.params)throw Error('対応するStudioプリセットではありません。');
 presetEngine(data);
 const params={...data.params};
 if(data.version<7)params.sampleTail=0;
 if(data.version<6)params.accentTail=defaults.accentTail;
 if(data.version<5)Object.assign(params,{wrap:0,malletCore:0,ppPress:0,cupSize:0,accentTouch:0});
 if(data.version<4)Object.assign(params,{finishMode:0,finishGap:defaults.finishGap,finishRock:defaults.finishRock});
 if(data.version<3)Object.assign(params,{linkedPitch:0,accentOn:0,accentBeat:defaults.accentBeat,accentRes:0,accentHPQ:.707,accentLPQ:.707});
 const optional=['linkedHands','leftStrike','rightStrike','handSpread','speedStart','speedEnd'];
 const migrated=data.version===1||params.legacy===1;
 if(migrated)convertOldTiming(params);
 const missingHandLayout=!('linkedHands' in params);
 if(missingHandLayout&&Number.isFinite(params.position)){
   params.linkedHands=params.position===0?1:0;
   params.leftStrike=limit(params.position-72,-100,100);params.rightStrike=limit(params.position+72,-100,100);
 }
 for(const k of optional)if(!(k in params))params[k]=defaults[k];
 for(const [k,,min,max,step] of defs){
  const v=(k==='singleVelocity'||cutoffKeys.includes(k))&&!(k in params)?defaults[k]:params[k];
  if(!Number.isFinite(v)||v<min||v>max||Math.abs((v-min)/step-Math.round((v-min)/step))>1e-7)throw Error('範囲外の設定: '+k);
 }
 for(const [node,ref] of [['source',data.rollSource],['sfz-source',data.sfzSource]]){
  if(!ref||!(ref.kind==='builtin'||ref.kind==='vcsl-cym2'&&factory?.bright||node==='sfz-source'&&ref.kind==='same'||ref.kind==='file'&&typeof ref.name==='string'&&ref.name.length<=1024&&typeof ref.signature==='string'&&/^\d+:\d+:\d+$/.test(ref.signature)))throw Error('素材の指定が不正です。');
 }
 for(const k of ['bpm','beats'])setControl(k,params[k]);
 for(const [k] of defs)if(k!=='bpm'&&k!=='beats')setControl(k,params[k]??defaults[k]);
 applyRef('source',data.rollSource);applyRef('sfz-source',data.sfzSource);sourceInfo();
 baseline={kind:'file',p:read(),refs:sourceNodes.map(fileRef)};
 announce();presetStatus(migrated?'旧版のプリセットを、いまのタイミングに換算しました。音は旧版と同じにはなりません。':'設定を読み込みました。');
}

let auxiliaryBusy=false;
function setBusy(state){
  auxiliaryBusy=state;
  for(const n of ['saveMidi','reset','file','source','preset-save','preset-open'])$(n).disabled=state;
  updateButtons();
}
const status=s=>$('status').textContent=s;
const renderStages={roll:'打撃ロール',resonance:'共鳴',finish:'仕上げ・WAV化',analysis:'解析'};
function showWorkerProgress({stage,value,cached}){
  const index=Object.keys(renderStages).indexOf(stage);
  if(index<0||!Number.isFinite(value))return;
  const fraction=limit(value,0,1), pct=Math.floor(fraction*100);
  $('workerProgressLabel').textContent=(index+1)+'/4 '+renderStages[stage]+' '+(cached?'済（再利用）':pct+'%');
  $('workerProgressBar').value=index+fraction;
  $('workerProgress').hidden=false;
}
function beginWorkerProgress(){
  $('workerProgressLabel').textContent='生成中…';
  $('workerProgressBar').removeAttribute('value');
  $('transportOverviewPlot').inert=true;
  $('workerProgress').hidden=false;
}
function hideWorkerProgress(){
  $('workerProgress').hidden=true;
  $('transportOverviewPlot').inert=false;
}
function filterError(p){
  if(!accentFrames(p).length)return '';
  if(!Number.isInteger(p.accentHPF)||p.accentHPF<0||p.accentHPF>12000)return 'HPFは0〜12,000 Hzで指定してください。';
  if(!Number.isInteger(p.accentLPF)||p.accentLPF<0||p.accentLPF>20000)return 'LPFは0〜20,000 Hzで指定してください。';
  if(p.accentHPF&&p.accentLPF&&p.accentHPF>=p.accentLPF)return 'HPFはLPFより低い周波数にしてください。0はオフです。';
  return '';
}
const player=$('player');
function mountMonitor(){
  const i=$('monitor-volume'), hint=$('monitor-help'), output=$('monitor-value');
  let supported=false;
  // Some mobile media engines expose volume as read-only in practice.
  try{
    const original=player.volume, probe=original===.5?.65:.5;
    player.volume=probe;supported=Math.abs(player.volume-probe)<.001;player.volume=original;
  }catch{/* The OS volume control is still available. */}
  i.disabled=!supported;
  const render=()=>{
    const value=clamp(Number(i.value)/100), label=supported?Math.round(100*value)+'%':'端末側';
    if(supported){player.volume=value;player.muted=value===0;}
    output.value=label;i.setAttribute('aria-valuetext',label);
    dial.progress.setAttribute('d',dialArc(value));
    dialLine(dial.pointer,value,5,12);dialLine(dial.factory,1,17,22);
    dial.dial.setAttribute('data-disabled',String(!supported));
  };
  if(!supported)hint.textContent='このブラウザでは端末の音量を調整してください。';
  else hint.textContent+='既定値は100%です。';
  const dial=mountDial($('monitor-controls'),i,hint,render);
  installResetGesture(dial.dial,i,()=>{
    if(Number(i.value)===100)return;
    i.value=100;i.dispatchEvent(new Event('change',{bubbles:true}));
  });
  i.addEventListener('input',render);i.addEventListener('change',render);
  render();
}
mountMonitor();
const mascot=$('kinoko-mascot');
// The editor and render cache can change while the existing WAV is audible.
const mascotRig=mascot&&typeof mountKinokoIcon==='function'&&typeof kinokoArt!=='undefined'
  ?mountKinokoIcon(mascot,player,{images:kinokoArt,performance:()=>
    audibleRender&&player.src===audibleRender.playURL?audibleRender:null})
  :null;
let worker=null, workerUnavailable=false, pendingWorker=null, jobId=0, workerUrl=null;
let startupTarget=null;
function revokeWorkerUrl(){if(workerUrl){URL.revokeObjectURL(workerUrl);workerUrl=null;}}
function workerFailed(){
  worker?.terminate();worker=null;workerUnavailable=true;startupTarget=null;revokeWorkerUrl();
  if(pendingWorker){const job=pendingWorker;pendingWorker=null;job.reject(new Error('Worker failed'));}
}
function getWorker(){
  if(workerUnavailable||typeof Worker==='undefined')return null;
  if(!worker){
    try{
      workerUrl=URL.createObjectURL(new Blob([$('engineSource').textContent,'\n',$('renderWorker').textContent],{type:'text/javascript'}));
      worker=new Worker(workerUrl);
      worker.onmessage=({data})=>{
        if(data.type==='init-error'){workerFailed();return;}
        if(data.type==='ready'){
          if(data.engineVersion!==engine.version){workerFailed();return;}
          revokeWorkerUrl();
          const s=startupTarget;startupTarget=null;
          if(s&&s===target&&!active&&!auxiliaryBusy&&!cache)void generateRequested(true);
          return;
        }
        if(!pendingWorker||data.id!==pendingWorker.id)return;
        if(data.type==='progress'){showWorkerProgress(data);return;}
        const w=pendingWorker;pendingWorker=null;
        if(data.error||data.engineVersion!==w.engineVersion)w.reject(new Error(data.error||'Unexpected DSP version'));else w.resolve(data);
      };
      worker.onerror=workerFailed;worker.onmessageerror=workerFailed;
      worker.postMessage({type:'init',bank:bankClip,engineVersion:engine.version});
    }catch{workerFailed();}
  }
  return worker;
}
function loadBuiltin(){
  if(!bank){bank=loadPlate(un64(bankClip));renderAudio=auditionRenderer(true);}
}
async function generate(s,workerOnly=false){
  const external=sources.get(s.choice)?.bank??factoryBank(s.choice), accent=sources.get(s.hit)?.bank??factoryBank(s.hit), same=s.hit==='same';
  const w=getWorker();
  if(w){
    try{
      return await new Promise((resolve,reject)=>{
        const id=++jobId;pendingWorker={id,engineVersion:s.engineVersion,resolve,reject};
        try{w.postMessage({type:'render',id,engineVersion:s.engineVersion,p:s.p,external,accent,same});}
        catch(e){pendingWorker=null;reject(e);}
      });
    }catch(e){workerFailed();}
  }
  beginWorkerProgress();
  if(workerOnly)throw Error('Worker unavailable');
  // If the browser blocks Blob workers for local HTML, keep the same execution path.
  await new Promise(resolve=>setTimeout(resolve,20));
  loadBuiltin();
  const selected=external??bank;
  const accentBank=accent??bank;
  const r=renderAudio(selected,s.p,same?selected[2]:accentBank.accent??accentBank[2]);
  return {engineVersion:s.engineVersion,pcm:pack(r.audio),audio:r.audio.map(ch=>ch.slice()),outputProtection:r.outputProtection,stop:r.stop,highAt:r.highAt,tailJoin:r.tailJoin,modalTrace:r.modalTrace,strikeTrace:strikeTrace(r,s.p)};
}
function snapshot(){
  const p=read(),choice=$('source').value||'builtin';
  const hasAccent=accentFrames(p).length>0,hit=hasAccent?$('sfz-source').value||'builtin':null;
  const missing=!!(pendingFile.source||hasAccent&&pendingFile['sfz-source']);
  const error=filterError(p)||(missing?'プリセットの音声ファイル（WAV／AIFF）を読み込むか、素材を選び直してください。':'');
  return {p,choice,hit,error,engineVersion:engine.version,key:JSON.stringify([engine.version,choice,hit,p,error])};
}
let target=null, active=null, nextAudio=null;
const slots={A:{draft:null,result:null,rendered:null},B:{draft:null,result:null,rendered:null}};
let slotName='A';
const otherSlot=()=>slotName==='A'?'B':'A';
function captureDraft(){
 return {p:read(),refs:sourceNodes.map(fileRef),key:snapshot().key,baseline};
}
function storeDraft(){
 const draft=captureDraft();
 if(!slots.B.draft)slots.B.draft=draft;
 slots[slotName].draft=draft;
 return draft;
}
function restoreDraft(draft){
 baseline=draft.baseline??null;
 for(const k of ['bpm','beats'])setControl(k,draft.p[k]);
 for(const [k] of defs)if(k!=='bpm'&&k!=='beats')setControl(k,draft.p[k]);
 sourceNodes.forEach((id,i)=>applyRef(id,draft.refs[i]));
 sourceInfo();announce();
}
function compareStatus(){
 for(const name of ['A','B']){
   const q=slots[name],button=$('compare'+name),selected=name===slotName;
   const state=q.result?(q.draft?.key===q.rendered.key?'ready':'dirty'):'empty';
   const text=state==='ready'?'生成済み':state==='dirty'?'未生成の変更あり':'未生成';
   button.setAttribute('aria-pressed',String(selected));
   button.setAttribute('data-state',state);
   button.setAttribute('aria-label',name+'へ切り替え。'+text);
   button.title=text;button.disabled=!!active||auxiliaryBusy;
 }
 $('compareCopy').textContent=slotName+' → '+otherSlot();
 $('compareCopy').title='現在の設定を'+otherSlot()+'へ上書きコピー';
 $('compareCopy').disabled=!!active||auxiliaryBusy;
}
function selectSlot(name){
 if(name===slotName||active||auxiliaryBusy)return;
 const t=player.src?player.currentTime:0,playing=!!player.src&&!player.paused&&!player.ended;
 storeDraft();slotName=name;
 const q=slots[name];
 nextAudio=null;cache=q.result;cacheKey=q.rendered?.key??'';target=null;
 restoreDraft(q.draft);
 if(cache){
   fftView.set(cache,q.rendered.p,true);
   setAudioSource(cache,false,t);fftView.enable(true);updateButtons();
   status(name+'：'+(cacheKey===target.key?'生成済みの音':'変更は未生成。前回の音')+'に切り替えました。');
   if(playing)void player.play().catch(()=>status(name+'：▶ 再生を押してください。'));
 }else{
   fftView.clear();player.pause();audibleRender=null;showOutputProtection(null);if(href)URL.revokeObjectURL(href);href='';
   player.removeAttribute('src');player.load();updateButtons();
   status(target.error||name+'：未生成です。「波形を生成」を押してください。');
 }
}
function copySlot(){
 if(active||auxiliaryBusy)return;
 const draft=storeDraft(), from=slots[slotName], to=slots[otherSlot()];
 to.draft=draft;
 const synced=from.result&&draft.key===from.rendered?.key;
 to.result=synced?from.result:null;to.rendered=synced?from.rendered:null;
 compareStatus();
 status(slotName+'の設定'+(synced?'と生成済みの音':'')+'を'+otherSlot()+'へコピーしました。');
}
$('compareA').onclick=()=>selectSlot('A');
$('compareB').onclick=()=>selectSlot('B');
$('compareCopy').onclick=copySlot;
function updateButtons(){
  const synced=!!cache&&cacheKey===target?.key;
  $('refresh').disabled=auxiliaryBusy||!!active||!!target?.error||synced;
  $('refresh').textContent=active?'生成中…':'波形を生成';
  const dirty=!!cache&&!synced,previous=dirty||!!nextAudio;
  $('staleChart').hidden=!previous;
  $('staleChart').textContent=nextAudio?'新しい波形は生成済み。グラフは再生中の音です。再生を止めるとWAVを書き出せます。':'未生成の変更あり。グラフは前回の音です。';
  $('fftChart').parentElement.setAttribute('data-stale',String(previous));
  fftView.setStale(previous);
  $('play').disabled=!cache;
  $('play').textContent=player.src&&!player.paused&&!player.ended?'❚❚ 一時停止':'▶ 再生';
  $('save').disabled=auxiliaryBusy||!!active||!!nextAudio||!synced;
  compareStatus();
}
function updateTarget(){
  const s=snapshot();
  storeDraft();
  if(s.key===target?.key){compareStatus();return;}
  startupTarget=null;
  target=s;
  if(active&&s.key!==active.key)status('生成中に設定が変わりました。完了後にもう一度「波形を生成」を押してください。');
  else if(s.error)status(s.error+(cache?' 前回の音は再生できます。':''));
  else if(cacheKey===s.key)status('生成済み。再生できます。');
  else status(cache?'未生成の変更あり。再生すると前回の音が鳴ります。':'「波形を生成」を押すと試聴できます。');
  updateButtons();
}
function publish(r,s){
  if(player.paused!==false||player.ended||!player.src){
    nextAudio=null;setAudioSource(r,false);fftView.set(r,s.p);fftView.enable(true);
  }else if(player.src!==r.playURL){nextAudio={r,p:s.p};}

  return nextAudio?'新しい波形を生成しました。再生中の音はそのままです。':'波形を生成しました。再生できます。';
}
function installNext(){
  if(nextAudio&&(player.paused!==false||player.ended)){
    const {r,p}=nextAudio;nextAudio=null;setAudioSource(r,false);fftView.set(r,p);fftView.enable(true);
    if(!active&&cacheKey===target?.key)status('最新の音を試聴できます。');
  }
}
for(const event of ['pause','ended'])player.addEventListener(event,()=>{installNext();updateButtons();});
player.addEventListener('play',updateButtons);
async function generateRequested(startup=false){
  startupTarget=null;
  updateTarget();
  if($('refresh').disabled)return;
  const s=target;active=s;beginWorkerProgress();mascotRig?.setGenerating(true);updateButtons();status(startup?'既定の音を生成中…':'音を生成中…');
  try{
    const r=await generate(s,startup);
    if(s.key!==target?.key){status((target?.error?target.error+' ':'')+'最新の設定は未生成です。「波形を生成」を押してください。');return;}
    r.blob=new Blob([r.pcm],{type:'audio/wav'});
    cacheKey=s.key;cache=r;slots[slotName].result=r;slots[slotName].rendered=s;status(publish(r,s));
  }catch(e){
    if(startup)status(target?.error||'「波形を生成」を押すと試聴できます。');
    else status('音を生成できませんでした: '+e.message);
  }
  finally{active=null;mascotRig?.setGenerating(false);hideWorkerProgress();updateButtons();}
}
function accentSourceInfo(active){
 const choice=$('sfz-source').value||'builtin', same=choice==='same';
 const waiting=pendingFile['sfz-source']||(same?pendingFile.source:null);
 const file=sources.get(same?$('source').value:choice);
 const factoryName=factory?((same?$('source').value:choice)==='vcsl-cym2'?'VCSL-Cym2':'VCSL-Cym1')+(same?'（mp）':'（fff）'):null;
 const name=(same?'ロールと同じ：':'')+(waiting?.name??file?.name??factoryName??(same?'内蔵の通常打録音':'内蔵の強打録音（ff）'));
 const clip=file?.bank[2];
 const length=clip?.accentRaw?(clip.accentRaw.length/(2*RATE)).toFixed(1):null;
 const detail=waiting?name+'（音声ファイルの再読み込みが必要）':name+(length?'（録音の余韻 '+length+' 秒'+(clip.accentLimited?'、素材上限30秒でフェード':'')+'）':'');
 $('accentSourceStatus').textContent=(active?'次回生成の強打：':'強打なし。鳴らすときの素材：')+detail+'。';
 $('rollAccentStatus').textContent=(same?'強打の素材はロールに連動します。':'ロールの素材を変えても、強打の素材は変わりません。')+' 強打の素材：'+detail+'。';
}
$('review-accent-source').onclick=()=>{advanced.open=true;selectTab(1);$('sfz-source').focus();};
function sourceInfo(){
  const s=sources.get($('source').value);
  $('sourceStatus').textContent=s?'使用中: '+s.name+'。単発の先頭から最大4秒を利用。':factory?('使用中: '+($('source').value==='vcsl-cym2'?'VCSL-Cym2':'VCSL-Cym1')+'。追加した音声はこのタブ内だけに保存されます。'):'内蔵音を選択中。追加した音声はこのタブ内だけに保存されます。';
}
for(const node of sourceNodes)$(node).addEventListener('change',()=>{pendingFile[node]=null;sourceInfo();announce();presetStatus('素材の選択を更新しました。');});
$('preset-save').onclick=()=>{
 const message=filterError(read());if(message){presetStatus(message);return;}
 const data={format:presetFormat,version:7,engine:engine.version,params:read(),rollSource:fileRef('source'),sfzSource:fileRef('sfz-source')};
 saveUrl(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'Kinoko-Studio-Preset.json');
 presetStatus('設定を保存しました。');
};
$('preset-open').onclick=()=>$('preset-file').click();
$('preset-file').addEventListener('change',async e=>{
 try{
  const p=e.target.files?.[0];if(!p)return;
  if(p.size>65536)throw Error('設定ファイルが大きすぎます。');
  restorePreset(JSON.parse(await p.text()));
 }catch(e){presetStatus('読み込めません: '+e.message);}
 finally{e.target.value='';}
});
$('file').addEventListener('change',async e=>{
  try{
    const items=Array.from(e.target.files??[]);
    if(!items.length)return;
    setBusy(true);
    const errors=[], loaded=[];
    for(const file of items){
      try{
        if(file.size>48*1024*1024)throw Error('最大48 MBです');
        const bytes=new Uint8Array(await file.arrayBuffer()),signature=fileSignature(bytes);
        const name=file.name;
        const matching=Array.from(sources).filter(([,f])=>f.signature===signature);
        const repeat=matching.find(([,f])=>f.name===name)?.[0];
        const id=repeat??'local-'+(++count);
        const restore=sourceNodes.some(node=>pendingFile[node]?.signature===signature);
        if(!repeat){
          const bank=matching[0]?.[1].bank??externalWav(bytes);
          if(sources.size>=5){
            const inUse=new Set(sourceNodes.map(node=>$(node).value));
            const refs=Object.values(slots).flatMap(q=>q.draft?.refs??[]);
            const oldest=Array.from(sources.keys()).find(key=>!inUse.has(key)&&!refs.some(ref=>ref.signature===sources.get(key).signature));
            if(oldest){
              sources.delete(oldest);
              for(const node of sourceNodes)Array.from($(node).options).find(x=>x.value===oldest)?.remove();
            }
          }
          sources.set(id,{name,bank,signature});
          for(const node of sourceNodes){const o=document.createElement('option');o.value=id;o.textContent=name;$(node).append(o);}
        }
        loaded.push({id,name,signature});
        if(!restore&&!pendingFile.source)$('source').value=id;
      }catch(err){errors.push(file.name+': '+err.message);}
    }
    for(const node of sourceNodes){
      const ref=pendingFile[node];
      if(!ref)continue;
      const matches=loaded.filter(f=>f.signature===ref.signature&&sources.has(f.id));
      const selected=matches.find(f=>f.name===ref.name)??matches[0];
      if(selected){$(node).value=selected.id;pendingFile[node]=null;}
    }
    presetStatus('素材の一覧を更新しました。');
    sourceInfo();announce();
    if(errors.length)$('sourceStatus').textContent+=' 読み込めなかったファイル: '+errors.join(' / ');
  }finally{e.target.value='';setBusy(false);}
});
function playCached(){
  if(!cache)return;
  if(player.src&&!player.paused&&!player.ended){player.pause();return;}
  nextAudio=null;
  const a=setAudioSource(cache,player.ended);fftView.set(cache,slots[slotName].rendered.p);fftView.enable(true);
  if(cacheKey!==target?.key)status('設定の変更は未生成です。前回の音を再生します。');
  return a.play().catch(()=>status('波形は生成済みです。▶ 再生を押してください。'));
}
$('play').onclick=()=>playCached();
$('refresh').onclick=()=>generateRequested();
// #127: shortcuts stay off until the app is ready, and after a failed start.
let appReady=false;
document.addEventListener('keydown',e=>{
  if(!appReady)return;
  if(e.defaultPrevented||e.repeat||e.isComposing||e.altKey||e.shiftKey)return;
  const focused=e.composedPath?.()[0]??e.target;
  const tag=focused?.tagName?.toLowerCase(), type=focused?.type;
  if(focused?.isContentEditable||['select','textarea','audio'].includes(tag)||
    tag==='input'&&!['range','checkbox','radio','button'].includes(type))return;
  if(e.key==='Enter'&&(e.metaKey!==e.ctrlKey)&&!$('refresh').disabled){
    e.preventDefault();void generateRequested();return;
  }
  if((e.code==='Space'||e.key===' ')&&!e.metaKey&&!e.ctrlKey&&cache&&
    !['button','input','summary','a'].includes(tag)){
    e.preventDefault();void playCached();
  }
});
$('reset').onclick=()=>{baseline=null;for(const [k] of defs)setControl(k,defaults[k]);for(const node of sourceNodes)applyRef(node,{kind:'builtin'});sourceInfo();announce();presetStatus('初期値に戻しました。');};
$('saveMidi').onclick=()=>{
  const p=read(),choice=$('source').value||'builtin';
  if(pendingFile.source){status('プリセットの音声ファイル（WAV／AIFF）を読み込むか、素材を選び直してください。');return;}
  setBusy(true);status('MIDIを書き出し中…');
  setTimeout(()=>{
    try{
      loadBuiltin();
      const selected=sources.get(choice)?.bank??factoryBank(choice)??bank;
      const bytes=midiPerformance(selected,p);
      saveUrl(new Blob([bytes],{type:'audio/midi'}),'Kinoko-Studio-'+(isSingle(p)?'Single':'Roll')+'.mid');
      status('MIDIを保存しました。テンポは '+p.bpm+' BPM、先頭の打撃はグリッドの先頭です。音色設定はJSONで保存できます。');
    }catch(e){status('MIDIを書き出せません: '+e.message);}
    finally{setBusy(false);}
  },35);
};
$('save').onclick=()=>{
  if($('save').disabled||!cache||cache!==audibleRender)return;
  const bits=wavBits(), blob=bits===16?cache.blob:new Blob([pack(cache.audio,bits)],{type:'audio/wav'});
  saveUrl(blob,'Kinoko-Studio.wav');
  status('生成済みの音をWAV（'+wavLabels[bits]+'）で書き出しました。');
};
announce();
// #127: ready. The page markup starts in a loading state with the controls inert (index.in.html).
appReady=true;
globalThis.kinokoBoot?.ready();
if($('status').textContent.startsWith('読み込み中'))status('「波形を生成」を押すと試聴できます。');
// Draw the page first. A working Worker acknowledges initialization before
// the one-time preview; unlike a manual render it must never fall back.
if(typeof requestAnimationFrame==='function'&&typeof Worker!=='undefined'&&target&&!target.error){
  startupTarget=target;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(startupTarget!==target||active||auxiliaryBusy||cache||!getWorker())startupTarget=null;
  }));
}
})();
