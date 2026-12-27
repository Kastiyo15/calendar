import {createLocalStore,withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
export const VIEWS=['month','week','day','year'];
export const DISPLAY_DEFAULTS=Object.freeze({defaultView:'month',weekendShading:true,monthTimes:true,compactMonth:false,swipeNavigation:true});
export function validDisplay(v){
  return !!v&&typeof v==='object'&&Object.keys(v).length===Object.keys(DISPLAY_DEFAULTS).length&&
    VIEWS.includes(v.defaultView)&&['weekendShading','monthTimes','compactMonth','swipeNavigation'].every(k=>typeof v[k]==='boolean');
}
export function createDisplayPreferences({storage,locks}={}){
  const store=createLocalStore({appId:'calendar',purpose:'display',validate:validDisplay,maxBytes:1024,...(storage?{storage}:{})});
  return {key:store.key,read(){const r=store.read();return r.ok?{ok:true,value:r.missing?DISPLAY_DEFAULTS:r.value}:r;},
    async change(key,value){
      if(!Object.hasOwn(DISPLAY_DEFAULTS,key))return {ok:false,reason:'invalid-data'};
      try{return await withAppLock('calendar','display',()=>{
        const before=store.read();if(!before.ok)return before;
        const next={...(before.missing?DISPLAY_DEFAULTS:before.value),[key]:value};
        const r=store.write(next,{expectedRaw:before.raw??null});return r.ok?{ok:true,value:next}:r;
      },locks===undefined?{}:{locks});}catch{return {ok:false,reason:'coordination-unavailable'};}
    }};
}
export const DISPLAY_IDS=['display-default','display-weekends','display-month-times','display-compact','display-swipe','display-status'];
export function bindDisplay({doc=document,win=window,store=createDisplayPreferences(),onChange=()=>{}}={}){
  const $=id=>doc.getElementById(id),fields={defaultView:'display-default',weekendShading:'display-weekends',monthTimes:'display-month-times',compactMonth:'display-compact',swipeNavigation:'display-swipe'};
  let current=DISPLAY_DEFAULTS,busy=false;
  function paint(){for(const [key,id] of Object.entries(fields)){const node=$(id);if(key==='defaultView')node.value=current[key];else node.checked=current[key];node.disabled=busy;}onChange(current);}
  function load(){if(busy)return;const r=store.read();if(r.ok){current=r.value;paint();}else{$('display-status').textContent='Saved display preferences could not be read.';paint();}}
  for(const [key,id] of Object.entries(fields))$(id).addEventListener('change',async()=>{
    if(busy)return;const value=key==='defaultView'?$(id).value:$(id).checked;
    busy=true;paint();const r=await store.change(key,value);busy=false;
    if(r.ok){current=r.value;$('display-status').textContent='Display preferences saved.';}else $('display-status').textContent='Preference not saved ('+r.reason+').';
    paint();
  });
  win.addEventListener('storage',e=>{if(e.key===store.key||e.key===null)load();});load();
  return {get value(){return current;}};
}
