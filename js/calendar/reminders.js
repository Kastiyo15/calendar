import {createLocalStore,withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
import {shape} from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import {browserTimeZone} from '../data/dates.js';
import {dueReminders,reminderStart,reminderWindow,GRACE,MAX_OFFSET} from './reminder-model.js';
import {rangeChunks} from './list-model.js';
import {gridQuery,projectEvents} from './month-model.js';

const PREF='reminders',LEDGER='reminder-delivery',defaults={enabled:true,system:false,defaultMinutes:null};
const validPreferences=v=>shape(v,['enabled','system','defaultMinutes'])&&typeof v.enabled==='boolean'&&typeof v.system==='boolean'&&(v.defaultMinutes===null||Number.isInteger(v.defaultMinutes)&&v.defaultMinutes>=0&&v.defaultMinutes<=MAX_OFFSET);
const validLedger=v=>Array.isArray(v)&&v.length<=2000&&v.every(x=>shape(x,['key','at'])&&typeof x.key==='string'&&x.key.length<=250&&Number.isSafeInteger(x.at))&&new Set(v.map(x=>x.key)).size===v.length;
export function reminderStores({storage,locks}={}){
  const options=storage?{storage}:{},lockOpts=locks===undefined?{}:{locks};
  const prefs=createLocalStore({appId:'calendar',purpose:PREF,major:1,validate:validPreferences,...options});
  const ledger=createLocalStore({appId:'calendar',purpose:LEDGER,major:1,validate:validLedger,maxBytes:500000,...options});
  function read(){const r=prefs.read();return r.ok?{...r,value:r.missing?defaults:r.value}:r;}
  async function change(patch){
    try{return await withAppLock('calendar',PREF,()=>{const before=read();if(!before.ok)return before;return prefs.write({...before.value,...patch},{expectedRaw:before.raw??null});},lockOpts);}
    catch{return {ok:false,reason:'coordination-unavailable'};}
  }
  async function claim(due,now,{isCurrent=()=>true}={}){
    try{return await withAppLock('calendar',PREF,async()=>{
      if(!await isCurrent())return {ok:false,reason:'changed'};
      const pref=read();if(!pref.ok||!pref.value.enabled)return {ok:pref.ok,items:[],reason:pref.reason};
      const before=ledger.read();if(!before.ok)return before;
      const retained=(before.value??[]).filter(x=>x.at>now-2*GRACE),seen=new Set(retained.map(x=>x.key));
      const items=[];for(const item of due)if(!seen.has(item.key)){seen.add(item.key);items.push(item);retained.push({key:item.key,at:item.at});}
      if(!items.length)return {ok:true,items,system:pref.value.system};
      if(retained.length>2000)return {ok:false,reason:'delivery-limit'};
      const result=ledger.write(retained,{expectedRaw:before.raw??null});return result.ok?{ok:true,items,system:pref.value.system}:result;
    },lockOpts);}catch{return {ok:false,reason:'coordination-unavailable'};}
  }
  return {key:prefs.key,read,change,claim};
}

export async function readReminderRange(repo,range,zone,isCurrent=()=>true){
  const events=new Map();let revision=null;
  for(const chunk of rangeChunks(range)){
    if(!isCurrent())return null;
    const result=await repo.queryDateWindow(gridQuery(chunk));
    if(!isCurrent())return null;
    if(revision!==null&&revision!==result.revision)throw Error('Calendar changed while checking reminders.');
    revision=result.revision;
    const exceptionSeries=new Set(result.exceptions.filter(e=>e.override?.reminders.length).map(e=>e.seriesId));
    const candidates=result.events.filter(e=>e.reminders.length||exceptionSeries.has(e.id));
    for(const event of projectEvents(candidates,result.calendars,chunk,zone,result.exceptions).events){
      if(event.reminders.length)events.set(event.id,event);
      if(events.size>20000)throw Error('Too many upcoming reminders to check safely.');
    }
  }
  return {events:[...events.values()],revision};
}

export const REMINDER_IDS=['reminders-enabled','reminders-system','reminders-default','reminders-status','reminder-alerts','reminder-items','reminder-dismiss'];
export function createReminders({doc=document,win=window,getRepository,notify=()=>{},openEvent=()=>{},stores=reminderStores(),clock=()=>Date.now(),getZone=browserTimeZone}={}){
  const $=id=>doc.getElementById(id),status=message=>{$('reminders-status').textContent=message;};
  let running=false,again=false,cache=null,epoch=0,alerts=[],permissionPending=false;
  function preferences(){
    const p=stores.read(),v=p.ok?p.value:{enabled:false,system:false,defaultMinutes:null};
    $('reminders-enabled').checked=v.enabled;$('reminders-system').checked=v.system;$('reminders-default').value=v.defaultMinutes===null?'none':String(v.defaultMinutes);
    $('reminders-system').disabled=!v.enabled||permissionPending;
    if(!v.enabled&&alerts.length){alerts=[];draw();}
    if(!p.ok)status('Reminder preferences unreadable; alerts are paused.');
    else if(!v.enabled)status('Reminders paused on this device.');
    else if(v.system&&win.Notification?.permission!=='granted')status('System notification permission unavailable. In-app reminders still work.');
    else status('Reminders work while Calendar is open. All-day events start at 09:00 for reminders.');
    return p;
  }
  async function change(patch){
    const r=await stores.change(patch);preferences();if(!r.ok)status('Preference not saved: '+r.reason+'.');else refresh();
  }
  $('reminders-enabled').addEventListener('change',()=>void change({enabled:$('reminders-enabled').checked}));
  $('reminders-default').addEventListener('change',()=>void change({defaultMinutes:$('reminders-default').value==='none'?null:Number($('reminders-default').value)}));
  $('reminders-system').addEventListener('change',async()=>{
    if(!$('reminders-system').checked){await change({system:false});return;}
    if(permissionPending)return;permissionPending=true;$('reminders-system').disabled=true;
    let errorMessage='';
    try{
      if(!win.Notification||!win.isSecureContext)throw Error('System notifications are unavailable in this browser.');
      const permission=win.Notification.permission==='granted'?'granted':await win.Notification.requestPermission();
      if(permission!=='granted')throw Error('System notifications were not allowed.');
      const current=stores.read();if(current.ok&&current.value.enabled)await change({system:true});
    }catch(e){errorMessage=e.message||'Notification permission unavailable.';}
    finally{permissionPending=false;preferences();if(errorMessage)status(errorMessage);}
  });
  function draw(){
    const panel=$('reminder-alerts'),items=$('reminder-items'),focused=doc.activeElement,key=items.contains(focused)?focused.dataset.reminderKey:null;
    const hadFocus=!!key||focused===$('reminder-dismiss');
    let restore=null;panel.hidden=!alerts.length;
    items.replaceChildren(...alerts.map(item=>{
      const row=doc.createElement('button');row.type='button';row.className='ms-button reminder-alert-item';row.dataset.reminderKey=item.key;if(key===item.key)restore=row;
      row.textContent=item.event.title+' · '+(item.event.allDay?'All day':new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short'}).format(new Date(item.start)));
      row.addEventListener('click',()=>{openEvent(item.event,row);alerts=alerts.filter(x=>x.key!==item.key);draw();});return row;
    }));
    if(key&&restore)restore.focus?.({preventScroll:true});else if(hadFocus&&(key||!alerts.length))(alerts.length?$('reminder-dismiss'):$('new-event'))?.focus?.({preventScroll:true});
  }
  $('reminder-dismiss').addEventListener('click',()=>{alerts=[];draw();});
  async function systemAlert(){
    if(win.Notification?.permission!=='granted')return;
    try{
      const worker=await globalThis.navigator?.serviceWorker?.getRegistration?.('./');
      if(worker?.showNotification)await worker.showNotification('Calendar reminder',{body:'Open Calendar to see your reminder.',tag:'calendar-reminder'});
      else {const notification=new win.Notification('Calendar reminder',{body:'Open Calendar to see your reminder.',tag:'calendar-reminder'});notification.onclick=()=>{win.focus?.();notification.close();};}
    }catch{status('System notification could not be shown. In-app reminders are available.');}
  }
  async function tick(){
    if(running){again=true;return;}
    const repo=getRepository(),p=stores.read(),now=clock(),zone=getZone();
    if(!repo||!p.ok||!p.value.enabled){if(alerts.length){alerts=[];draw();}return;}
    if(doc.hidden&&!(p.value.system&&win.Notification?.permission==='granted'))return;
    running=true;const mark=epoch;
    try{
      if(!cache||cache.repo!==repo||cache.zone!==zone||now-cache.at>=300000||now<cache.at){
        const data=await readReminderRange(repo,reminderWindow(now,zone),zone,()=>epoch===mark&&getRepository()===repo);
        if(!data||epoch!==mark)return;
        cache={repo,zone,at:now,events:data.events,revision:data.revision};
      }
      // Never deliver stale timing following a concurrent edit.
      if(await repo.readRevision()!==cache.revision){cache=null;again=true;return;}
      if(epoch!==mark||doc.hidden&&!(p.value.system&&win.Notification?.permission==='granted')||getRepository()!==repo)return;
      // Reconcile already-visible alerts after edits, cancellations and restores.
      if(alerts.length){
        const current=new Map(cache.events.map(e=>[e.id,e]));
        const next=alerts.flatMap(item=>{
          const event=current.get(item.event.id);if(!event)return [];
          const start=reminderStart(event.timing,zone);
          return event.reminders.some(r=>event.id+'|'+r.id+'|'+(start-r.minutesBefore*60000)===item.key)?[{...item,event,start}]:[];
        });if(next.length!==alerts.length||next.some((item,i)=>item.event!==alerts[i].event||item.start!==alerts[i].start)){alerts=next;draw();}
      }
      if($('reminders-status').textContent.startsWith('Reminder delivery unavailable')||$('reminders-status').textContent.startsWith('Reminders could not be checked'))preferences();
      const items=dueReminders(cache.events,clock(),zone);
      if(!items.length)return;
      const deliveryTime=clock();const revision=cache.revision;
      const result=await stores.claim(items.filter(item=>item.at>deliveryTime-GRACE&&item.at<=deliveryTime),deliveryTime,{isCurrent:async()=>{
        if(epoch!==mark||getRepository()!==repo||clock()-deliveryTime>=GRACE)return false;
        const current=await repo.readRevision(),pref=stores.read();
        return clock()-deliveryTime<GRACE&&current===revision&&epoch===mark&&getRepository()===repo&&pref.ok&&pref.value.enabled&&(!doc.hidden||pref.value.system&&win.Notification?.permission==='granted');
      }});
      if(result.reason==='changed'){cache=null;if(epoch!==mark||getRepository()===repo&&!doc.hidden)again=true;return;}
      if(!result.ok){status('Reminder delivery unavailable ('+result.reason+').');return;}
      if(!result.items?.length||epoch!==mark||getRepository()!==repo||!stores.read().value?.enabled)return;
      alerts=[...alerts,...result.items].slice(-100);draw();notify(result.items.length===1?'Event reminder':'Calendar reminders');
      if(result.system)void systemAlert();
    }catch(e){status('Reminders could not be checked. '+(e.message??''));}
    finally{running=false;if(again){again=false;void tick();}}
  }
  function refresh(){epoch++;cache=null;void tick();}
  win.addEventListener('storage',e=>{if(e.key===stores.key||e.key===null){preferences();refresh();}});
  preferences();draw();win.setInterval?.(()=>void tick(),30000);
  return {refresh,tick,getDefaultReminder:()=>{const p=stores.read();return p.ok?p.value.defaultMinutes:null;}};
}
