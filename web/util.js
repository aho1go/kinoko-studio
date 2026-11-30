/* Version-independent presentation and WAV serialization. */
const kinokoUtil=(()=>{
const clamp=(v)=>Math.min(1,Math.max(0,v));
const wavLabels=Object.freeze({16:'16-bit PCM',24:'24-bit PCM',32:'32-bit float'});
function wavSample(x,bits){
  if(bits===32)return x;
  const scale=bits===24?8388608:32768;
  return Math.max(-scale,Math.min(scale-1,Math.round(x*scale)));
}
function pack(audio,rate,bits=16){
  // The rate comes before the bit depth; reject an old pack(audio,bits) call instead of writing a broken header.
  if(!Number.isInteger(rate)||rate<8000||rate>192000)throw new RangeError('WAV sample rate must be an integer from 8000 to 192000');
  if(bits===24||bits===32)return packHighResolution(audio,rate,bits);
  if(bits!==16)throw new RangeError('Unsupported WAV bit depth');

  const n=audio[0].length, a=new Uint8Array(44+n*4),d=new DataView(a.buffer);
  for(const [i,s] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]])for(let j=0;j<s.length;j++)a[i+j]=s.charCodeAt(j);
  for(const [i,v] of [[4,36+n*4],[16,16],[24,rate],[28,rate*4],[40,n*4]])d.setUint32(i,v,true);
  for(const [i,v] of [[20,1],[22,2],[32,4],[34,16]])d.setUint16(i,v,true);
  for(let i=0;i<n;i++)for(let c=0;c<2;c++)d.setInt16(44+i*4+c*2,
    Math.max(-32768,Math.min(32767,Math.round(audio[c][i]*32768))),true);
  return a;
}
function packHighResolution(audio,rate,bits){
  const isFloat=bits===32,n=audio[0].length,stride=bits/4,offset=isFloat?58:44;
  const a=new Uint8Array(offset+n*stride),d=new DataView(a.buffer);
  const word=(i,x)=>d.setUint16(i,x,true),number=(i,x)=>d.setUint32(i,x,true);
  const tag=(i,s)=>{for(let j=0;j<4;j++)a[i+j]=s.charCodeAt(j);};
  tag(0,'RIFF');number(4,a.length-8);tag(8,'WAVE');tag(12,'fmt ');
  number(16,isFloat?18:16);word(20,isFloat?3:1);word(22,2);
  number(24,rate);number(28,rate*stride);word(32,stride);word(34,bits);
  if(isFloat){word(36,0);tag(38,'fact');number(42,4);number(46,n);}
  tag(offset-8,'data');number(offset-4,n*stride);
  for(let i=0,j=offset;i<n;i++)for(let c=0;c<2;c++){
    if(isFloat){d.setFloat32(j,audio[c][i],true);j+=4;}
    else{const q=wavSample(audio[c][i],24);a[j++]=q;a[j++]=q>>8;a[j++]=q>>16;}
  }
  return a;
}
function colorSpec(x,ts){
  const u=Math.max(0,Math.min(1,x))*(ts.length-1),i=Math.floor(u),lo=ts[i],hi=ts[Math.min(i+1,ts.length-1)];
  return lo.map((v,c)=>Math.round(v+(hi[c]-v)*(u-i)));
}
return Object.freeze({clamp,pack,wavSample,wavLabels,colorSpec});
})();
