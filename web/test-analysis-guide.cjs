// #153: the analysis specs live in the collapsible "？ 解析の見方", not under the graph.
// Every sentence that left the graph must be in the guide, word for word.
const fs=require('node:fs'),a=require('node:assert/strict'),path=require('node:path');
const page=fs.readFileSync(path.join(__dirname,'index.in.html'),'utf8');
const section=page.match(/<section class="analysis"[\s\S]*?<\/section>/)[0];
const guide=section.match(/<details id="analysisGuide" class="analysis-guide"><summary>？ 解析の見方<\/summary>([\s\S]*?)<\/details>/);
a(guide,'the guide is a <details> with its summary');
const moved={
  'グラフの軸':'横はWAVの秒数と拍数。左は周波数、右はRMSの音量。',
  'FFT':'FFT 4,096点、Hann窓（約85 ms）、通常は20 ms間隔（長いWAVでは表示間隔を広げます）、L/Rのパワー平均。色は各表示帯域のピーク。Highの目印はブースト係数が設定最大の10%に初めて届いた点で、オン・オフ境界ではありません。',
  '共鳴モード':'共鳴モードの明るさは、この生成結果の内部モード最大値を 0 dB とした相対値です。録音・共通EQ・出力保護・最後の消音は含みません。',
  '打撃':'バーの高さは実効打撃強度。間隔は実際の着打間隔です。',
  '波形':'書き出しWAVの振幅（各段とも −1〜＋1、読み取り値は選択した書き出し形式）。拡大すると1サンプルずつ表示します。',
  '広がりの帯域':'高：3–16 kHz／中：700 Hz–3 kHz／低：80–700 Hz。',
  '広がりの意味':'各帯域の中で、FFTのエネルギーが少数の周波数に集中すると暗く、均等に広がると明るくなります。帯域RMSが −70 dBFS 未満なら空欄です。音量・倍音の数・カオスの強さを示すものではありません。',
};
const outside=section.replace(guide[0],'');
for(const [name,text] of Object.entries(moved)){
  a(guide[1].includes(text),name+': in the guide');
  a(!outside.includes(text),name+': no longer shown under the graph');
}
for(const dt of ['軸と操作','実際の音（FFT）','内部の共鳴モード','ロールの進行','WAV波形','響きの広がり'])a(guide[1].includes('<dt>'+dt+'</dt>'),dt+' has a heading');
// What stays on screen: the legends and one line of operation.
a.match(section,/<p class="sub">クリック：再生位置を移動　／　Option（Alt）＋スクロール：時間を拡大<\/p>/);
a.match(section,/<p id="strikeLegend" hidden><small>.*■ 左手.*■ 右手.*◆ 強打<\/span><\/small><\/p>/);
a.match(section,/<p id="waveLegend" hidden><small>.*L 左.*R 右<\/span><\/small><\/p>/);
a.match(section,/<p id="spreadLegend" hidden><small>響きの広がり：暗＝集中 <span class="spread-scale" aria-hidden="true"><\/span> 明＝分散<\/small><\/p>/);
a.match(section,/<p id="modeControls" class="sub" hidden><small>単独選択のとき：金＝主振動子、水色＝副振動子<\/small><\/p>/);
a(!section.includes('id="fftDetails"'),'the FFT details moved into the guide');
const ui=fs.readFileSync(path.join(__dirname,'spectrogram-ui.js'),'utf8');
a(!ui.includes("'fftDetails'"),'no code refers to the removed element');
console.log('PASS analysis guide (#153)');
