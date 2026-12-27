import {FEED_KEY,FEED_SOURCE_ID,feedAddDays,readEventFeed} from './event-feed-contract.js';
import {withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
export const FEED_PREF='myspace.app.calendar.feed.money-map.v1';
export const FEED_IDS=['feed-money-map','feed-money-map-status'];
export const PAYMENT_SOURCE=Object.freeze({id:FEED_SOURCE_ID,name:'Money Map',color:'#81C9B1',readOnly:true});
export function paymentFeedView(snapshot){
  return {calendars:[PAYMENT_SOURCE],events:snapshot.dates.map(date=>({
    id:FEED_SOURCE_ID+':'+date,title:'Payment due',calendarId:PAYMENT_SOURCE.id,calendarName:PAYMENT_SOURCE.name,color:PAYMENT_SOURCE.color,
    description:'Scheduled payment day from Money Map. Manage payment details in Money Map.',location:'',allDay:true,multiDay:false,isRecurring:false,
    readOnly:true,startDate:date,lastDate:date,endLocalDate:feedAddDays(date,1),startTime:'',endTime:'',
    timing:{kind:'all-day',startDate:date,endDateExclusive:feedAddDays(date,1)},revision:null,seriesId:null,occurrenceKey:null,reminders:[]
  }))};
}
const EMPTY=()=>({calendars:[],events:[]});
export function createFeedConsumer({storage=()=>globalThis.localStorage,locks=globalThis.navigator?.locks,clock=()=>Date.now()}={}){
  const get=()=>typeof storage==='function'?storage():storage;
  const enabled=()=>{try{return get().getItem(FEED_PREF)==='yes';}catch{return false;}};
  function read(){
    if(!enabled())return {enabled:false,reason:'disabled',...EMPTY()};
    const result=readEventFeed(get(),clock());
    return result.ok?{enabled:true,snapshot:result.value,...paymentFeedView(result.value)}:{enabled:true,reason:result.reason,...EMPTY()};
  }
  async function change(value){
    const write=()=>{
      try{const s=get();if(value)s.setItem(FEED_PREF,'yes');else s.removeItem(FEED_PREF);return {ok:true};}
      catch{return {ok:false,reason:'storage-unavailable'};}
    };
    if(!value&&!locks?.request)return write();
    try{return await withAppLock('calendar','feed-money-map',write,{locks});}catch{return {ok:false,reason:'coordination-unavailable'};}
  }
  return {enabled,read,change};
}
export function bindFeeds({doc=document,win=window,consumer=createFeedConsumer(),onChange=()=>{}}={}){
  const box=doc.getElementById('feed-money-map'),status=doc.getElementById('feed-money-map-status');
  let last=null,busy=false,timer=null;
  function refresh(error=''){
    let view;
    try{view=consumer.read();}catch{view={enabled:false,reason:'unavailable',...EMPTY()};}
    box.checked=view.enabled;box.disabled=busy;
    let message=view.snapshot?'Showing scheduled payment days from '+view.snapshot.coverageStart+' through '+feedAddDays(view.snapshot.coverageEndExclusive,-1)+'. Open Money Map to refresh.':
      view.reason==='disabled'?'Feed is off.':view.reason==='expired'?'Feed expired. Open Money Map to refresh.':
      view.reason==='missing'?'No published feed. Enable sharing in Money Map.':'Feed unavailable or invalid. No events shown.';
    status.textContent=error||message;
    const data={calendars:view.calendars,events:view.events},key=JSON.stringify(data);
    if(key!==last){last=key;onChange(data);}
    if(timer!==null)win.clearTimeout?.(timer);timer=null;
    if(view.snapshot&&win.setTimeout)timer=win.setTimeout(()=>{timer=null;refresh();},Math.max(1,Date.parse(view.snapshot.expiresAt)-Date.now()+10));
  }
  box.addEventListener('change',async()=>{
    if(busy)return;busy=true;const value=box.checked;box.disabled=true;
    // Stop displaying immediately on local opt-out, before coordination.
    if(!value){last=null;onChange(EMPTY());}
    const result=await consumer.change(value);busy=false;
    refresh(result.ok?'':'Could not save feed preference ('+result.reason+').');
  });
  win.addEventListener('storage',e=>{if(e.key===null||e.key===FEED_KEY||e.key===FEED_PREF)refresh();});
  win.addEventListener('focus',()=>refresh());
  doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)refresh();});
  win.setInterval?.(()=>{if(!doc.hidden)refresh();},60000);
  refresh();return {refresh};
}
