/* Locally selected WAV (RIFF/WAVE) and AIFF/AIFF-C PCM files. Nothing is uploaded.
   Both are read here, never by the browser's decoder, so the same file gives the same
   samples in every browser and in the Worker. */
function audioTag(d,at){
 let s='';for(let i=0;i<4;i++)s+=String.fromCharCode(d.getUint8(at+i));
 return s;
}
// A clear refusal for compressed formats, which cannot reproduce a cymbal faithfully.
function unsupportedAudio(d){
 const lossy=name=>name+'などの圧縮音声は、シンバルの高い音と打った瞬間の形が崩れるため、音源に使えません。WAVかAIFFで書き出してください。';
 if(d.byteLength>=4){
   const head=audioTag(d,0);
   if(head.startsWith('ID3'))return lossy('MP3');
   if(d.getUint8(0)===0xff&&(d.getUint8(1)&0xe0)===0xe0)return lossy((d.getUint8(1)&0x06)===0?'AAC':'MP3');
   if(head==='OggS')return lossy('Ogg');
   if(head==='fLaC')return 'FLACは読み込めません。WAVかAIFFに変換してください。';
   if(head==='caff')return 'CAFは読み込めません。WAVかAIFFで書き出してください。';
 }
 if(d.byteLength>=8&&audioTag(d,4)==='ftyp')return lossy('M4A（AAC）');
 return 'WAV（RIFF/WAVE）かAIFFを選んでください。';
}
function wavLayout(d){
 let format=null, offset=-1, len=0;
 for(let a=12;a+8<=d.byteLength;){
   const name=d.getUint32(a,false),n=d.getUint32(a+4,true),b=a+8;
   if(n>d.byteLength-b)throw Error('WAVが途中で切れています。');
   if(name===0x666d7420&&n>=16){
     let coding=d.getUint16(b,true);if(coding===65534&&n>=40)coding=d.getUint16(b+24,true);
     format={coding, ch:d.getUint16(b+2,true),sr:d.getUint32(b+4,true),align:d.getUint16(b+12,true),bits:d.getUint16(b+14,true)};
   }
   if(name===0x64617461&&offset<0){offset=b;len=n;}
   a=b+n+(n&1);
 }
 if(!format||offset<0)throw Error('WAVの音声データがありません。');
 const {coding,ch,sr,bits,align}=format;
 if(![1,2].includes(ch)||align!==ch*bits/8||sr<8000||sr>192000||!((coding===1&&[16,24,32].includes(bits))||(coding===3&&bits===32)))throw Error('モノ／ステレオのPCM 16/24/32bitかfloat32 WAVを選んでください。');
 return {ch,sr,bits,align,offset,frames:Math.floor(len/align),float:coding===3,little:true};
}
// IEEE 754 80-bit extended, as used for the AIFF sample rate.
function aiffRate(d,at){
 const e=(d.getUint16(at,false)&0x7fff)-16383;
 return d.getUint16(at,false)>>15?NaN:d.getUint32(at+2,false)*2**(e-31)+d.getUint32(at+6,false)*2**(e-63);
}
function aiffLayout(d,compressed){
 const codings={NONE:[false,false],twos:[false,false],in24:[false,false],in32:[false,false],sowt:[false,true],fl32:[true,false],FL32:[true,false]};
 let format=null, offset=-1, len=0;
 for(let a=12;a+8<=d.byteLength;){
   const name=audioTag(d,a),n=d.getUint32(a+4,false),b=a+8;
   if(n>d.byteLength-b)throw Error('AIFFが途中で切れています。');
   if(name==='COMM'&&n>=(compressed?22:18)){
     const type=compressed?audioTag(d,b+18):'NONE';
     if(!codings[type]){
       const shown=/^[\x20-\x7e]{4}$/.test(type)?type.trim():Array.from(type,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
       throw Error('AIFF-Cの圧縮形式「'+shown+'」は読み込めません。非圧縮のAIFFかWAVで書き出してください。');
     }
     const [float,little]=codings[type],ch=d.getUint16(b,false),size=d.getUint16(b+6,false);
     // Samples narrower than their container are left-justified, so they read as the container width.
     format={ch,frames:d.getUint32(b+2,false),bits:8*Math.ceil(size/8),size,sr:aiffRate(d,b+8),float,little};
   }
   if(name==='SSND'&&n>=8&&offset<0){
     const skip=d.getUint32(b,false);
     if(skip>n-8)throw Error('AIFFが途中で切れています。');
     offset=b+8+skip;len=n-8-skip;
   }
   a=b+n+(n&1);
 }
 if(!format||offset<0)throw Error('AIFFの音声データがありません。');
 const {ch,bits,size,sr,float,little}=format,align=ch*bits/8;
 if(![1,2].includes(ch)||!(sr>=8000&&sr<=192000)||!(float?size===32:size>=9&&size<=32))throw Error('モノ／ステレオのPCM 16/24/32bitかfloat32 AIFFを選んでください。');
 if(format.frames*align>len)throw Error('AIFFが途中で切れています。');
 return {ch,sr,bits,align,offset,frames:format.frames,float,little};
}
function pcmLayout(d){
 if(d.byteLength>=12&&audioTag(d,0)==='RIFF'&&audioTag(d,8)==='WAVE')return wavLayout(d);
 if(d.byteLength>=12&&audioTag(d,0)==='FORM'&&['AIFF','AIFC'].includes(audioTag(d,8)))return aiffLayout(d,audioTag(d,8)==='AIFC');
 throw Error(unsupportedAudio(d));
}
// Kept under its original name: the engine API and the presets call it for WAV and AIFF alike.
function externalWav(buf){
 const accentMaxSeconds=30;
 const d=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
 const {ch,sr,bits,align,offset,frames,float,little}=pcmLayout(d),b=bits/8;
 if(frames<sr*.065)throw Error('0.065秒以上の単発素材を使ってください。');
 function sample(i,c){
   const a=offset+i*align+b*Math.min(c,ch-1);
   const v=float?d.getFloat32(a,little):bits===16?d.getInt16(a,little)/32768:
      bits===24?((little?d.getUint8(a)|d.getUint8(a+1)<<8|d.getUint8(a+2)<<16:d.getUint8(a)<<16|d.getUint8(a+1)<<8|d.getUint8(a+2))<<8>>8)/8388608:d.getInt32(a,little)/2147483648;
   return Number.isFinite(v)?limit(v,-1,1):0;
 }
 let peak=0;const look=Math.min(frames,Math.floor(4*sr));for(let i=0;i<look;i++)peak=Math.max(peak,Math.abs(sample(i,0)),Math.abs(sample(i,1)));
 if(peak<.0005)throw Error('音が小さすぎます。打音のあるファイルを選んでください。');
 let first=0;const floor=Math.max(.0004,peak*.026);
 while(first<look&&Math.max(Math.abs(sample(first,0)),Math.abs(sample(first,1)))<floor)first++;
 first=Math.max(0,first-Math.floor(.009*sr));
 const available=Math.floor((frames-1-first)*RATE/sr), n=Math.min(4*RATE,available);
 const full=Math.min(accentMaxSeconds*RATE,available);
 const accentRaw=full>n?new Float32Array(2*full):null;
 if(n<.045*RATE)throw Error('打音のあとの区間が短すぎます。');
 const raw=new Float32Array(2*Math.max(n,Math.floor(RATE*1.15)));
 const hp=filter(32,true);
 const down=sr>RATE?lowPassResampler(sr,frames,sample):null;
 for(let i=0;i<full;i++){
   const at=first+i*sr/RATE,j=Math.floor(at),x=at-j;
   for(let c=0;c<2;c++){
     const v=hp(down?down(j,x,c):lerp(sample(j,c),sample(j+1,c),x),c)*Math.min(6,.77/peak);
     if(i<n)raw[2*i+c]=v*curve((n-i)/(n>=.24*RATE?RATE*.04:n*.15));
     if(accentRaw)accentRaw[2*i+c]=v*curve((full-i)/(RATE*.04));
   }
 }
 const clip={...bandPartition(raw),external:true,real:n,strength:1};
 if(accentRaw){clip.accentRaw=accentRaw;clip.accentLimited=available>full;}
 // The VCSL factory hits (as a bank or imported as files) use their own fitted table (#116);
 // any other recording snaps the default table to its own peaks.
 const bank=[clip,clip,clip];bank.external=true;bank.profile=factoryProfile(buf)??profilePeaks(raw,n);
 return bank;
}
// Band-limited downsampling, with an output-rate guard band before Nyquist.
function lowPassResampler(sr,frames,sample){
 const scale=sr/RATE,R=Math.ceil(32*scale),phases=96,f=.455/scale;
 const banks=Array.from({length:phases+1},(_,phase)=>{
   const w=new Float64Array(2*R+1);let sum=0;
   for(let j=-R;j<=R;j++){
     const x=j-phase/phases,u=x/R,t=2*Math.PI*f*x;
     const y=Math.abs(u)>1?0:(x===0?2*f:Math.sin(t)/(Math.PI*x))*(.42+.5*Math.cos(Math.PI*u)+.08*Math.cos(2*Math.PI*u));
     sum+=(w[j+R]=y);
   }
   for(let k=0;k<w.length;k++)w[k]/=sum;
   return w;
 });
 return (j,x,c)=>{
   const w=banks[Math.round(x*phases)],lo=Math.max(0,R-j),hi=Math.min(w.length,frames-j+R);
   let sum=0;for(let k=lo;k<hi;k++)sum+=sample(j+k-R,c)*w[k];
   return sum;
 };
}
function profilePeaks(raw,frames){
 const n=8192, start=Math.max(0,Math.min(Math.floor(.18*RATE),frames-n));
 const re=new Float64Array(n),im=new Float64Array(n);
 let el=0,er=0;
 for(let i=0;i<n;i++){el+=raw[2*(start+i)]**2;er+=raw[2*(start+i)+1]**2;}
 const c=el>=er?0:1;
 for(let i=0,j=0;i<n;i++){
   re[j]=raw[2*(i+start)+c]*(.5-.5*Math.cos(2*Math.PI*i/(n-1)));
   for(let bit=n>>1;bit;bit>>=1){j^=bit;if(j&bit)break;}
 }
 for(let size=2;size<=n;size*=2){
   for(let j=0;j<size/2;j++){
     const cc=Math.cos(-2*Math.PI*j/size),ss=Math.sin(-2*Math.PI*j/size);
     for(let k=j;k<n;k+=size){
       const at=k+size/2,r=cc*re[at]-ss*im[at],m=ss*re[at]+cc*im[at];
       re[at]=re[k]-r;im[at]=im[k]-m;re[k]+=r;im[k]+=m;
     }
   }
 }
 const pow=Array.from(re,(x,i)=>x*x+im[i]*im[i]);const taken=new Set(),step=RATE/n;
 return modes.map(([hz,tau,w,pull])=>{
   const from=Math.max(2,Math.floor(hz*.84/step)),to=Math.min(n/2-2,Math.ceil(hz*1.16/step));
   let at=-1,score=-1;
   for(let i=from;i<=to;i++){
     if(taken.has(i)||pow[i]<pow[i-1]||pow[i]<pow[i+1])continue;
     const closeness=1-Math.abs(i*step-hz)/(.23*hz);
     const p=pow[i]*closeness;if(p>score){at=i;score=p;}
   }
   if(at<0)return [hz,tau,w*.55,pull];
   taken.add(at);return [at*step,tau,w,pull];
 });
}
