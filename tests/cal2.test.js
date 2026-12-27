import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP } from '../js/config.js';
import { connectViewer } from '../js/viewer.js';
import { createPreferences,DEFAULT_PREFERENCES,validatePreferences } from '../js/preferences.js';
import { validateManifest,resolveEntry } from '../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import { validateTheme,themeCss } from '../tools/theme.mjs';

const read=async path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const theme=validateTheme(JSON.parse(await read('theme.json')));
const defaultTheme=theme.presets[theme.default];
const session='12345678-1234-4234-8234-123456789abc';

test('public identity, capability flags, PWA scope and generated theme align',async()=>{
  const manifest=JSON.parse(await read('app.json')),pwa=JSON.parse(await read('manifest.webmanifest'));
  assert(validateManifest(manifest));assert.deepEqual(manifest,APP);
  assert.equal(APP.id,'calendar');assert.equal(APP.version,'1.0.1');
  assert.deepEqual(APP.capabilities,{embedded:true,viewerProtocol:true,offline:true,localWidgets:true});
  assert.deepEqual(APP.widgets,['agenda']);
  assert.equal(resolveEntry('https://example.test/calendar/',APP,'calendar'),'https://example.test/calendar/');
  assert.equal(resolveEntry('https://example.test/calendar/',APP,'stubs'),null);
  assert.equal(pwa.scope,'./');assert.equal(pwa.id,'./');assert.equal(pwa.start_url,'./');assert.equal(pwa.name,APP.name);
  assert(pwa.icons.every(i=>i.src.startsWith('./')));
  assert.equal(pwa.theme_color,defaultTheme.colors.background);
  assert.equal(pwa.background_color,defaultTheme.colors.background);
  assert.equal(APP.accent,defaultTheme.colors.accent);
  assert.equal(await read('css/identity.css'),themeCss(theme));
  assert((await read('index.html')).includes('name="theme-color" content="'+pwa.theme_color+'"'));
});

function luminance(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
function ratio(a,b){const [hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(hi+.05)/(lo+.05);}
test('theme checks WCAG contrast for normal text, focus and interactive boundaries',()=>{
  for(const [id,{colors:c}] of Object.entries(theme.presets)){
    const backgrounds=['background','sidebar','surface','surface-raised','hover','selection'];
    for(const bg of backgrounds)for(const fg of ['text','muted','accent','status-ready','status-error','status-pending']){
      assert(ratio(c[fg],c[bg])>=4.5,`${id}: ${fg} on ${bg}: ${ratio(c[fg],c[bg]).toFixed(2)}`);
    }
    assert(ratio(c['on-accent'],c.accent)>=4.5);
    for(const bg of backgrounds)for(const fg of ['control-border','focus']){
      assert(ratio(c[fg],c[bg])>=3,`${id}: ${fg} on ${bg}`);
    }
  }
});
test('month and hourly event labels and adjacent-day text retain contrast with independent calendar colours',()=>{
  const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16));
  const mix=(foreground,back,weight)=>'#'+rgb(foreground).map((v,i)=>Math.round(v*weight+rgb(back)[i]*(1-weight)).toString(16).padStart(2,'0')).join('');
  for(const {colors:c} of Object.values(theme.presets)){
    for(const color of ['#FFFFFF','#000000','#FF0000','#00FF00','#0000FF']){
      for(const weight of [.13,.18])assert(ratio(c.text,mix(color,c.surface,weight))>=4.5,'Event text fails on '+color+' at '+weight);
    }
    assert(ratio(mix(c.muted,c.background,.85),c.background)>=4.5);
    assert(ratio(mix(c.muted,c.sidebar,.85),c.sidebar)>=4.5);
  }
});
test('theme generator supports a distinct future preset without component changes',()=>{
  const alternate={...defaultTheme,name:'Alternative',colorScheme:'light',colors:{...defaultTheme.colors,background:'#FFFFFF',accent:'#234567'}};
  const output=themeCss(validateTheme({...theme,presets:{...theme.presets,alternative:alternate}}));
  assert(output.includes('.ms-theme[data-theme="alternative"]'));
  assert(output.includes('--cal-background: #FFFFFF'));
  assert(output.includes('--ms-bg: var(--cal-background)'));
  assert.throws(()=>validateTheme({...theme,default:'missing'}));
});
function fixture({raw=null,locks=true,error=null}={}){
  const key='myspace.app.calendar.preferences.v1';
  const data=new Map([['myspace.app.stubs.preferences.v1','untouched'],['unrelated','untouched']]);
  if(raw!==null)data.set(key,raw);
  const storage={getItem:k=>data.get(k)??null,setItem(k,v){if(error)throw error;data.set(k,v);},removeItem:k=>data.delete(k)};
  let chain=Promise.resolve();
  const lockNames=[];
  const lockImpl=locks?{request(name,opts,fn){lockNames.push(name);const next=chain.then(()=>fn({name}));chain=next.catch(()=>{});return next;}}:null;
  return {prefs:createPreferences({storage,locks:lockImpl}),data,key,lockNames};
}
test('fresh preferences read as unsaved defaults, namespaced writes use shared core lock',async()=>{
  const f=fixture();assert.equal(f.prefs.key,f.key);
  assert.deepEqual(f.prefs.read(),{ok:true,missing:true,value:DEFAULT_PREFERENCES});
  assert(!f.data.has(f.key));
  assert((await f.prefs.setSidebarCollapsed(true)).ok);
  assert.equal(f.prefs.read().value.sidebarCollapsed,true);
  await Promise.all([f.prefs.setSidebarCollapsed(false),f.prefs.setSidebarCollapsed(true)]);
  assert.equal(f.prefs.read().value.sidebarCollapsed,true);
  assert(f.lockNames.every(n=>n==='myspace-app-calendar-preferences'));
  assert.equal(f.data.get('myspace.app.stubs.preferences.v1'),'untouched');
  assert.equal(f.data.get('unrelated'),'untouched');
});
test('unsafe or unreadable preferences are never overwritten; coordination/quota failures surfaced',async()=>{
  for(const raw of ['malformed',JSON.stringify({schemaVersion:2,data:{sidebarCollapsed:true}}),JSON.stringify({schemaVersion:1,data:{sidebarCollapsed:'invalid'}})]){
    const f=fixture({raw});assert(!f.prefs.read().ok);assert(!(await f.prefs.setSidebarCollapsed(false)).ok);assert.equal(f.data.get(f.key),raw);
  }
  const unsupported=fixture({locks:false});assert.equal((await unsupported.prefs.setSidebarCollapsed(true)).reason,'coordination-unavailable');assert(!unsupported.data.has(unsupported.key));
  const quota=fixture({error:Object.assign(Error('full'),{name:'QuotaExceededError'})});assert.equal((await quota.prefs.setSidebarCollapsed(true)).reason,'quota');assert(!quota.data.has(quota.key));
  assert(!validatePreferences({sidebarCollapsed:false,extra:true}));assert(!validatePreferences(null));
});
test('viewer accepts exact origin, parent, app, protocol and UUID; only declared widget hints',()=>{
  const events={},sent=[],classes=new Set(),parent={postMessage:(m,o)=>sent.push([m,o])};
  const win={location:{origin:'https://example.test',protocol:'https:',hostname:'example.test'},parent,addEventListener:(k,f)=>events[k]=f,removeEventListener:k=>delete events[k]};
  const nav=[],doc={documentElement:{classList:{add:c=>classes.add(c)}}},v=connectViewer({win,doc,routes:['calendar','agenda','settings'],onNavigate:r=>nav.push(r)});
  const data={type:'myspace:init',contractVersion:1,appId:APP.id,sessionId:session};
  const fire=(d=data,s=parent,o=win.location.origin)=>events.message({data:d,source:s,origin:o});
  fire(data,{},win.location.origin);fire(data,parent,'https://bad.test');fire({...data,appId:'bad'});fire({...data,sessionId:'bad'});fire({...data,contractVersion:2});
  const navigate={...data,type:'myspace:navigate',routeId:'agenda'};fire(navigate);assert.equal(nav.length,0);
  assert.equal(sent.length,0);assert(!classes.has('myspace-embedded'));
  fire();assert.equal(sent[0][0].type,'myspace:ready');assert.equal(sent[0][0].sessionId,session);assert.equal(sent[0][1],win.location.origin);assert(classes.has('myspace-embedded'));
  fire({...navigate,sessionId:'9e9e9e9e-0000-4000-8000-000000000001'});fire({...navigate,routeId:'invalid'});fire(navigate,parent,'https://bad.test');fire(navigate);assert.deepEqual(nav,['agenda']);
  assert(!v.widgetChanged('remaining-items'));assert(v.widgetChanged('agenda'));assert.equal(sent.length,2);assert.equal(sent[1][0].widgetId,'agenda');v.destroy();assert(!events.message);
});
test('standalone and insecure viewer do not register a message listener',()=>{
  for(const protocol of ['https:','http:']){
    const win={location:{origin:protocol+'//example.test',protocol,hostname:'example.test'},addEventListener(){assert.fail('unexpected listener');}};
    win.parent=protocol==='https:'?win:{};
    connectViewer({win,doc:{}});
  }
});
test('shell references only local assets, contains all routes and no checklist-specific elements',async()=>{
  const html=await read('index.html');
  for(const route of ['calendar','agenda','search','settings']){
    assert(html.includes('id="'+route+'-page"'));assert(html.includes('data-route-target="'+route+'"'));
  }
  for(const file of ['js/model.js','js/storage.js','js/widgets.js'])await assert.rejects(read(file),{code:'ENOENT'});
  assert(!html.includes('Checklist'));
  assert(!/\b(?:src|href)="https?:/.test(html));
  assert(html.includes("script-src 'self'; style-src 'self'"));
  assert(html.includes('id="event-search" type="search"'));assert(html.includes('id="agenda-results"'));assert(html.includes('id="event-repeat"'));
});


test('visual artwork is optional, local, theme-specific and included in the offline shell',async()=>{
  const css=await read('css/identity.css'),sw=await read('sw.js');
  const files=JSON.parse(sw.match(/const FILES=(\[[\s\S]*?\]);/)[1]);
  for(const [role,file] of Object.entries(defaultTheme.artwork)){
    const path='assets/'+file,bytes=await readFile(new URL('../'+path,import.meta.url));
    assert(bytes.subarray(0,4).equals(Buffer.from('RIFF'))&&bytes.subarray(8,12).equals(Buffer.from('WEBP')));
    assert(files.includes(path));assert(css.includes('--cal-'+role+'-art: url("../'+path+'")'));
  }
  const alternate={...defaultTheme,artwork:undefined};
  const clean=themeCss(validateTheme({...theme,presets:{...theme.presets,plain:alternate}}));
  assert.match(clean,/\.ms-theme\[data-theme="plain"\] \{[^}]*--cal-workspace-art: none;[^}]*--cal-header-art: none;/);
  for(const bad of ['https://example.com/image.webp','../private.webp','a.png");color:red;']){
    assert.throws(()=>validateTheme({...theme,presets:{...theme.presets,invalid:{...defaultTheme,artwork:{workspace:bad}}}}));
  }
});
test('Slate & Ember art veils preserve text and focus contrast against even a white pixel',()=>{
  const c=defaultTheme.colors;
  const composite=weight=>'#'+c.background.slice(1).match(/../g).map(x=>Math.round(parseInt(x,16)*weight+255*(1-weight)).toString(16).padStart(2,'0')).join('');
  for(const weight of [.81,.82]){
    const background=composite(weight);
    for(const fg of ['text','muted','accent'])assert(ratio(c[fg],background)>=4.5);
    for(const fg of ['focus','control-border'])assert(ratio(c[fg],background)>=3);
  }
});
