import {createWidgetPublisher,widgetKey,readWidget} from '../../vendor/dashboard-core-1.0.0/js/widgets/widgets.js';
import {withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
import {shape} from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import {browserTimeZone,civilDateInZone,addCivilDays} from '../data/dates.js';
import {readEventRange} from './list-model.js';
const APP='calendar',WIDGET='agenda',WIDGET_PREF='myspace.app.calendar.agenda-sharing.v1';
export const DETAIL_PREF='myspace.app.calendar.agenda-detail.v1';
export const RECOVERY_PREF='myspace.app.calendar.recovery-sharing.v1',RECOVERY_KEY='myspace.shared.recovery.v1.calendar',EXPORT_KEY='myspace.app.calendar.last-export-request.v1';
const utc=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
export function validRecoveryReport(v,now=Date.now()){
  return shape(v,['contractVersion','appId','reportedAt','sync','recovery','exportRequestedAt'])&&v.contractVersion===1&&v.appId===APP&&utc(v.reportedAt)&&Date.parse(v.reportedAt)<=now+300000&&
    ['local','attention','unknown'].includes(v.sync)&&['available','none','unknown','error'].includes(v.recovery)&&(v.exportRequestedAt===null||utc(v.exportRequestedAt)&&v.exportRequestedAt<=v.reportedAt);
}
export function agendaSnapshot(events,{now=Date.now(),zone=browserTimeZone(),hiddenIds=[],detailed=false}={}){
  const today=civilDateInZone(new Date(now).toISOString(),zone),tomorrow=addCivilDays(today,1),week=addCivilDays(today,7),hidden=new Set(hiddenIds);
  const visible=events.filter(e=>!hidden.has(e.calendarId)),on=date=>visible.filter(e=>e.startDate<=date&&e.lastDate>=date).length;
  const total=visible.filter(e=>e.startDate<week&&e.lastDate>=today).length;
  // Only counts. No event names, notes, times, locations, or calendar labels.
  const stats=[{label:'Tomorrow',value:String(on(tomorrow))},{label:'7 days incl. today',value:String(total)}];
  if(detailed)stats.push({label:'Days with events',value:String(Array.from({length:7},(_,i)=>on(addCivilDays(today,i))).filter(Boolean).length)+' / 7'});
  return {contractVersion:1,appId:APP,widgetId:WIDGET,updatedAt:new Date(now).toISOString(),expiresAt:new Date(now+15*60000).toISOString(),privacy:'private',
    content:{headline:{label:'Today',value:String(on(today))},stats}};
}
export function createIntegrations({storage=()=>globalThis.localStorage,locks=globalThis.navigator?.locks,getRepository,getHiddenIds=()=>[],getZone=browserTimeZone,clock=()=>Date.now(),onWidget=()=>{},onStatus=()=>{}}={}){
  const get=()=>typeof storage==='function'?storage():storage;
  const opt=key=>{try{return get().getItem(key)==='yes';}catch{return false;}};
  const widgetEnabled=()=>opt(WIDGET_PREF),recoveryEnabled=()=>opt(RECOVERY_PREF),detailEnabled=()=>widgetEnabled()&&opt(DETAIL_PREF);
  const safe=async fn=>{try{return await fn();}catch{return {ok:false,reason:'storage-unavailable'};}};
  async function widgetRun(value,detail){
    return safe(()=>withAppLock(APP,'agenda-widget',async()=>{
      const s=get(),publisher=createWidgetPublisher({storage:s,appId:APP,widgetId:WIDGET});
      const remove=()=>{if(s.getItem(publisher.key)===null)return {ok:true};const r=publisher.remove();if(r.ok)onWidget(WIDGET);return r;};
      if(value===false){s.removeItem(WIDGET_PREF);s.removeItem(DETAIL_PREF);return remove();}
      if(value===true)s.setItem(WIDGET_PREF,'yes');
      let revokedPrior=null;
      if(detail!==undefined){if(!widgetEnabled())return {ok:false,reason:'sharing-disabled'};if(detail)s.setItem(DETAIL_PREF,'yes');else {revokedPrior=readWidget(s,APP,WIDGET,{enabled:true,allowPrivate:true,now:clock()});s.removeItem(DETAIL_PREF);const revoked=remove();if(!revoked.ok)return revoked;}}
      if(!widgetEnabled())return remove();
      const repo=getRepository();if(!repo){remove();return {ok:false,reason:'storage-unavailable'};}
      try{
        const now=clock(),zone=getZone(),today=civilDateInZone(new Date(now).toISOString(),zone);
        const data=await readEventRange(repo,{startDate:today,endDateExclusive:addCivilDays(today,7)},zone);
        if(repo!==getRepository()||await repo.readRevision()!==data.revision||!widgetEnabled()){remove();return {ok:false,reason:'changed'};}
        const completed=clock();
        if(getZone()!==zone||civilDateInZone(new Date(completed).toISOString(),zone)!==today){remove();return {ok:false,reason:'changed'};}
        const prior=readWidget(s,APP,WIDGET,{enabled:true,allowPrivate:true,now:completed});
        const snapshot=agendaSnapshot(data.events,{now:completed,zone,hiddenIds:getHiddenIds(),detailed:detailEnabled()});
        if(prior.ok){
          const age=completed-Date.parse(prior.value.updatedAt);
          if(!prior.stale&&age>=-1000&&age<60000&&JSON.stringify(prior.value.content)===JSON.stringify(snapshot.content))return {ok:true,unchanged:true};
          if(age<=0&&age>=-1000){
            const stamp=Date.parse(prior.value.updatedAt)+1;
            snapshot.updatedAt=new Date(stamp).toISOString();snapshot.expiresAt=new Date(stamp+15*60000).toISOString();
          }
        }
        // MySpace may observe only the replacement, not the intermediate deletion.
        if(revokedPrior?.ok&&Date.parse(snapshot.updatedAt)<=Date.parse(revokedPrior.value.updatedAt)){
          const stamp=Date.parse(revokedPrior.value.updatedAt)+1;
          snapshot.updatedAt=new Date(stamp).toISOString();snapshot.expiresAt=new Date(stamp+15*60000).toISOString();
        }
        const r=publisher.publish(snapshot,{enabled:true,allowPrivate:true,now:completed});
        if(r.ok&&!r.unchanged)onWidget(WIDGET);
        if(!r.ok)remove();
        return r;
      }catch{remove();return {ok:false,reason:'data-unavailable'};}
    },{locks}));
  }
  // Exact INF-7 key, enum, timestamp and metadata-only shape.
  async function recoveryRun(value,exported=false){
    return safe(async()=>{
      if(!locks?.request)return {ok:false,reason:'coordination-unavailable'};
      return locks.request('myspace-recovery-v1-calendar',{mode:'exclusive'},async()=>{
        const s=get();
        if(exported)s.setItem(EXPORT_KEY,new Date(clock()).toISOString());
        if(value===false){s.removeItem(RECOVERY_PREF);s.removeItem(RECOVERY_KEY);return {ok:true};}
        if(value===true)s.setItem(RECOVERY_PREF,'yes');
        if(!recoveryEnabled()){if(s.getItem(RECOVERY_KEY)!==null)s.removeItem(RECOVERY_KEY);return {ok:true};}
        const repo=getRepository();let recovery='unknown',sync=repo?'local':'attention';
        if(repo)try{recovery=await repo.readRecovery()?'available':'none';}catch{recovery='error';sync='attention';}
        if(repo!==getRepository())return {ok:false,reason:'changed'};
        const now=clock(),reportedAt=new Date(now).toISOString(),last=s.getItem(EXPORT_KEY);
        const report={contractVersion:1,appId:APP,reportedAt,sync,recovery,exportRequestedAt:utc(last)&&last<=reportedAt?last:null};
        if(!validRecoveryReport(report,now))return {ok:false,reason:'invalid'};
        const raw=s.getItem(RECOVERY_KEY);let prior;try{prior=raw?.length<=1024?JSON.parse(raw):null;}catch{}
        if(validRecoveryReport(prior,now)&&prior.reportedAt>reportedAt)return {ok:false,reason:'clock'};
        s.setItem(RECOVERY_KEY,JSON.stringify(report));return {ok:true};
      });
    });
  }
  // If coordination is missing, revocation still removes our own data without publishing.
  async function disable(key,shared,widget=false){
    if(locks?.request)return widget?widgetRun(false):recoveryRun(false);
    return safe(()=>{const s=get();s.removeItem(key);s.removeItem(shared);if(widget){s.removeItem(DETAIL_PREF);onWidget(WIDGET);}return {ok:true};});
  }
  let queued=false,running=null,backgroundError=false;
  function refresh(){
    if(running){queued=true;return running;}
    running=(async()=>{
      do{
        queued=false;
        const [widget,recovery]=await Promise.all([widgetRun(),recoveryRun()]);
        const failed=[widgetEnabled()&&!widget.ok?['Agenda widget',widget.reason]:null,recoveryEnabled()&&!recovery.ok?['Recovery status',recovery.reason]:null].filter(Boolean);
        if(failed.length){backgroundError=true;onStatus(failed.map(([name,reason])=>name+' unavailable ('+reason+').').join(' '));}
        else if(backgroundError){backgroundError=false;onStatus('Sharing status refreshed.');}
      }while(queued);
    })().finally(()=>{running=null;});
    return running;
  }
  return {widgetEnabled,recoveryEnabled,detailEnabled,refresh,setDetail:value=>!value&&!locks?.request?safe(()=>{const s=get();s.removeItem(DETAIL_PREF);s.removeItem(widgetKey(APP,WIDGET));onWidget(WIDGET);return {ok:true};}):widgetRun(undefined,value),noteExport:()=>recoveryRun(undefined,true),setWidget:value=>value?widgetRun(true):disable(WIDGET_PREF,widgetKey(APP,WIDGET),true),
    setRecovery:value=>value?recoveryRun(true):disable(RECOVERY_PREF,RECOVERY_KEY),keys:[WIDGET_PREF,RECOVERY_PREF,DETAIL_PREF]};
}
export const INTEGRATION_IDS=['widget-sharing','widget-detail','recovery-sharing','integration-status'];
export function bindIntegrations({doc=document,win=window,adapter}){
  const $=id=>doc.getElementById(id);let busy=false;
  function paint(){$('widget-sharing').checked=adapter.widgetEnabled();$('recovery-sharing').checked=adapter.recoveryEnabled();$('widget-detail').checked=adapter.detailEnabled();$('widget-detail').disabled=busy||!adapter.widgetEnabled();}
  async function update(kind){
    if(busy)return;busy=true;$('widget-sharing').disabled=$('recovery-sharing').disabled=$('widget-detail').disabled=true;
    const result=kind==='widget'?await adapter.setWidget($('widget-sharing').checked):kind==='detail'?await adapter.setDetail($('widget-detail').checked):await adapter.setRecovery($('recovery-sharing').checked);
    paint();$('integration-status').textContent=result.ok?'Sharing preference updated on this device.':'Sharing could not be updated ('+result.reason+'). Check the current switch state.';
    $('widget-sharing').disabled=$('recovery-sharing').disabled=false;busy=false;paint();
  }
  $('widget-sharing').addEventListener('change',()=>void update('widget'));$('widget-detail').addEventListener('change',()=>void update('detail'));$('recovery-sharing').addEventListener('change',()=>void update('recovery'));
  win.addEventListener('storage',e=>{if(e.key===null||adapter.keys.includes(e.key)){paint();void adapter.refresh();}});
  paint();return {paint};
}
