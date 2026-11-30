// #127: the loading lock in the page head (web/index.in.html). Runs the head script against a
// small DOM stand-in: loading -> ready, loading -> failed, and what stays operable meanwhile.
const fs=require('node:fs'),vm=require('node:vm'),a=require('node:assert/strict'),path=require('node:path');
const page=fs.readFileSync(path.join(__dirname,'index.in.html'),'utf8');
const head=page.match(/<script>([\s\S]*?)<\/script>/)[1];
a(head.includes('globalThis.kinokoBoot'),'the first script defines the boot lock');
a.match(page,/<main id="studio-main" aria-busy="true">/,'main starts busy');
a.match(page,/<\/main>\n<script>globalThis\.kinokoBoot\?\.lock\(\);<\/script>\n/,'the lock runs right after the markup, before the large scripts');
const app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
a.match(app,/document\.addEventListener\('keydown',e=>\{\n  if\(!appReady\)return;/,'keyboard shortcuts wait for the app');
a(app.indexOf('appReady=true;')>app.indexOf("document.addEventListener('keydown'"),'ready is set after the shortcuts are registered');

class El{
  constructor(tag,{id,cls=[],children=[]}={}){
    this.tagName=tag;this.id=id;this.cls=new Set(cls);this.children=children;this.attrs={};this.inert=false;this.textContent='';
    for(const c of children)c.parent=this;
  }
  matches(sel){return sel.split(',').map(s=>s.trim()).some(s=>s.startsWith('#')?this.id===s.slice(1):this.cls.has(s.slice(1)));}
  querySelector(sel){for(const c of this.children){if(c.matches(sel))return c;const d=c.querySelector(sel);if(d)return d;}return null;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  removeAttribute(k){delete this.attrs[k];}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
}
function dom(){
  const select=new El('select',{id:'theme-mode'});select.handlers={};select.addEventListener=(k,f)=>(select.handlers[k]??=[]).push(f);
  const theme=new El('div',{cls:['theme-switch'],children:[new El('label'),select]});
  const help=new El('a',{id:'help'});
  const status=new El('p',{id:'status'});status.setAttribute('role','status');
  const refresh=new El('button',{id:'refresh'}),compare=new El('div',{id:'compare'});
  const transport=new El('section',{id:'transport',children:[new El('div',{id:'upper',children:[new El('div',{id:'actions',children:[refresh]}),status,compare]})]});
  const studio=new El('div',{id:'studio',children:[new El('input',{id:'beats'})]});
  const main=new El('main',{id:'studio-main',children:[new El('header',{id:'hero',children:[new El('div',{id:'hero-head',children:[theme,help]})]}),transport,studio,new El('footer',{id:'footer'})]});
  main.setAttribute('aria-busy','true');
  const byId=Object.fromEntries(main.all().filter(e=>e.id).map(e=>[e.id,e]));
  const listeners={},classes=new Set();
  const root={dataset:{},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),replace:(o,n)=>classes.delete(o)&&classes.add(n)},setAttribute(){},style:{}};
  const ctx={document:{documentElement:root,getElementById:id=>byId[id]??null},addEventListener:(k,f)=>(listeners[k]??=[]).push(f),
    localStorage:{getItem:()=>null,setItem(){}},matchMedia:()=>({matches:false,addEventListener(){}})};
  ctx.globalThis=ctx;ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(head,ctx);
  vm.runInContext('globalThis.kinokoBoot.lock()',ctx);
  return {ctx,byId,classes,load:()=>(listeners.load??[]).forEach(f=>f({type:'load'}))};
}
const operable=byId=>Object.values(byId).filter(e=>{let n=e;while(n){if(n.inert)return false;n=n.parent;}return true;}).map(e=>e.id).sort();

// While loading: only the theme switch and the status line are reachable.
{
  const {ctx,byId,classes}=dom();
  a(classes.has('kinoko-loading'));
  a.equal(ctx.kinokoBoot.state,'loading');
  a.deepEqual(operable(byId),['hero','hero-head','status','studio-main','theme-mode','transport','upper'].sort(),'only the theme switch and status stay operable (containers are walked into, not locked)');
  for(const id of ['refresh','compare','beats','help','footer','actions','studio'])a(byId[id].inert||byId[id].parent.inert||byId[id].parent.parent?.inert,id+' is inert while loading');
  a.equal(byId['studio-main'].attrs['aria-busy'],'true');
  // The theme switch already works while loading; app.js binding it again adds no second listener.
  const sel=byId['theme-mode'];
  a.equal(sel.handlers.change?.length,1,'theme switch is bound while loading');
  vm.runInContext("window.KinokoTheme.bind(document.getElementById('theme-mode'))",ctx);
  a.equal(sel.handlers.change.length,1,'binding twice is a no-op');
  sel.value='dark';sel.handlers.change[0]();
  a.equal(ctx.document.documentElement.dataset.theme,'dark','choosing dark while loading applies it');
}
// Ready: everything is released and main is no longer busy. A later load event changes nothing.
{
  const {ctx,byId,classes,load}=dom();
  ctx.kinokoBoot.ready();load();
  a.equal(ctx.kinokoBoot.state,'ready');
  a(!classes.has('kinoko-loading')&&!classes.has('kinoko-failed'));
  a(Object.values(byId).every(e=>!e.inert),'no control stays inert after ready');
  a.equal(byId['studio-main'].attrs['aria-busy'],undefined);
  a.equal(byId.status.attrs.role,'status');
}
// Failed start: the page loaded without ready(). Busy is cleared, the error is an alert, and
// the controls stay inert. A late ready() does not unlock them.
{
  const {ctx,byId,classes,load}=dom();
  load();
  a.equal(ctx.kinokoBoot.state,'failed');
  a(classes.has('kinoko-failed')&&!classes.has('kinoko-loading'));
  a.equal(byId['studio-main'].attrs['aria-busy'],undefined,'busy is cleared so the failure is announced');
  a.equal(byId.status.attrs.role,'alert');
  a.match(byId.status.textContent,/起動できませんでした/);
  ctx.kinokoBoot.ready();
  a(byId.refresh.parent.inert&&byId.studio.inert,'controls stay inert after a failed start');
  a.equal(ctx.kinokoBoot.state,'failed');
}
console.log('PASS boot lock (#127)');
