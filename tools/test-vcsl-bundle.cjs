/* Verify the built candidate without opening a browser or reading any other audio. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createHash}=require('node:crypto');
const dir=process.argv[2];
const read=name=>fs.readFileSync(path.join(dir,name));
const digest=data=>createHash('sha256').update(data).digest('hex');
const html=read('Kinoko-Studio.html'), text=html.toString('utf8');
const bom=JSON.parse(read('bom.json'));
const engineScript=text.match(/<script type="text\/plain" id="engineSource">([\s\S]*?)<\/script>/)[1];
const ctx=vm.createContext({atob});
vm.runInContext(engineScript,ctx);
const e=vm.runInContext('kinokoEngines[kinokoDefaultEngineVersion]',ctx);
const sources=[
 ['bundled-plate-bank',text.match(/const bankClip='([A-Za-z0-9+/=]+)'/)[1]],
 ['bundled-vcsl-cym2-bank',JSON.parse(text.match(/const factorySamples=(.*);/)[1]).bright],
];
assert.equal(bom.metadata.component.hashes[0].content,digest(html));
assert(bom.metadata.properties.some(p=>p.name==='kinoko:asset-kind'&&p.value==='vcsl-cc0'));
for(const [i,[key,encoded]] of sources.entries()){
 const bytes=Buffer.from(encoded,'base64');
 const manifest=JSON.parse(read('VCSL-Cym'+(i+1)+'.json'));
 const comp=bom.components.find(x=>x.name===key);
 assert.equal(comp.licenses[0].license.id,'CC0-1.0');
 assert.equal(digest(bytes),comp.hashes[0].content);
 assert.equal(digest(bytes),manifest.bank.sha256);
 assert.equal(digest(read('VCSL-CC0-LICENSE.txt')),manifest.license.sha256);
 assert.deepEqual(comp.externalReferences.map(x=>[x.url,x.hashes[0].content]),manifest.samples.map(x=>[x.url,x.sha256]));
 assert.equal(bytes.subarray(0,4).toString(),'CWB2');
 let offset=4;
 const waves=manifest.samples.map(record=>{
   const n=bytes.readUInt32LE(offset);offset+=4;
   const wav=bytes.subarray(offset,offset+n);offset+=n;
   assert.equal(digest(wav),record.sha256);
   return wav;
 });
 assert.equal(offset,bytes.length);
 assert.deepEqual(manifest.samples.map(x=>x.role),['roll','accent']);
 const bank=e.loadPlate(bytes);
 assert(bank[0]===bank[1]&&bank[1]===bank[2],'velocity never changes roll recording');
 assert(bank.accent!==bank[1],'accent has a separate recording');
 const p={...e.defaults,beats:1,sfz:1};
 const render=e.auditionRenderer(false)(bank,p,bank.accent);
 const manual=e.auditionRenderer(false)(e.externalWav(waves[0]),p,e.externalWav(waves[1])[2]);
 assert.deepEqual(render.audio,manual.audio,'exactly matches loading the separate WAVs by hand');
 assert(render.audio[0].length>bank.accent.accentRaw.length/2,'render keeps the recording past normal roll duration');
}
console.log('PASS both CC0 source hashes, BOM provenance, and full recorded accents in the generated HTML');
