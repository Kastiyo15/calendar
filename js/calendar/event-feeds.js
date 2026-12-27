import {FEED_KEY,FEED_DETAIL_KEY,FEED_SOURCE_ID,feedAddDays,readEventFeed,readPaymentDetails} from './event-feed-contract.js';
import {withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
import {CALENDAR_COLORS} from './editor-model.js';
export const FEED_PREF='myspace.app.calendar.feed.money-map.v1';
export const FEED_COLOR_PREF='myspace.app.calendar.feed.money-map.colour.v1';
export const FEED_IDS=['feed-money-map','feed-money-map-status','feed-money-map-color','feed-money-map-presets','feed-money-map-color-value','feed-money-map-color-reset'];
export const PAYMENT_SOURCE=Object.freeze({id:FEED_SOURCE_ID,name:'Money Map',color:'#81C9B1',readOnly:true});
const validColor=value=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value);
export function paymentFeedView(snapshot,color=PAYMENT_SOURCE.color){
  const source={...PAYMENT_SOURCE,color:validColor(color)?color.toUpperCase():PAYMENT_SOURCE.color};
  return {calendars:[source],events:snapshot.dates.map(date=>({
    id:FEED_SOURCE_ID+':'+date,title:'Payment due',calendarId:source.id,calendarName:source.name,color:source.color,
    description:'Scheduled payment day from Money Map. Manage payment details in Money Map.',location:'',allDay:true,multiDay:false,isRecurring:false,
    readOnly:true,startDate:date,lastDate:date,endLocalDate:feedAddDays(date,1),startTime:'',endTime:'',
    timing:{kind:'all-day',startDate:date,endDateExclusive:feedAddDays(date,1)},revision:null,seriesId:null,occurrenceKey:null,reminders:[]
  }))};
}
const EMPTY=()=>({calendars:[],events:[]});
export function createFeedConsumer({storage=()=>globalThis.localStorage,locks=globalThis.navigator?.locks,clock=()=>Date.now()}={}){
  const get=()=>typeof storage==='function'?storage():storage;
  const enabled=()=>{try{return get().getItem(FEED_PREF)==='yes';}catch{return false;}};
  const color=()=>{try{const value=get().getItem(FEED_COLOR_PREF);return validColor(value)?value.toUpperCase():PAYMENT_SOURCE.color;}catch{return PAYMENT_SOURCE.color;}};
  function read(){
    if(!enabled())return {enabled:false,reason:'disabled',...EMPTY()};
    const result=readEventFeed(get(),clock());
    return result.ok?{enabled:true,snapshot:result.value,...paymentFeedView(result.value,color())}:{enabled:true,reason:result.reason,...EMPTY()};
  }
  function details(date){
    if(!enabled())return {ok:false,reason:'disabled'};
    try{
      const s=get(),now=clock(),feed=readEventFeed(s,now);
      if(!feed.ok||!feed.value.dates.includes(date))return {ok:false,reason:'not-available'};
      const r=readPaymentDetails(s,feed.value,now);
      return r.ok?{ok:true,currency:r.value.currency,payments:r.value.payments.filter(p=>p.date===date)}:r;
    }catch{return {ok:false,reason:'unavailable'};}
  }
  async function change(value){
    const write=()=>{
      try{const s=get();if(value)s.setItem(FEED_PREF,'yes');else s.removeItem(FEED_PREF);return {ok:true};}
      catch{return {ok:false,reason:'storage-unavailable'};}
    };
    if(!value&&!locks?.request)return write();
    try{return await withAppLock('calendar','feed-money-map',write,{locks});}catch{return {ok:false,reason:'coordination-unavailable'};}
  }
  async function setColor(value){
    if(!validColor(value))return {ok:false,reason:'invalid-colour'};
    try{return await withAppLock('calendar','feed-money-map',()=>{get().setItem(FEED_COLOR_PREF,value.toUpperCase());return {ok:true};},{locks});}
    catch{return {ok:false,reason:'storage-or-coordination-unavailable'};}
  }
  return {enabled,read,change,color,setColor,details};
}
export function bindFeeds({doc=document,win=window,consumer=createFeedConsumer(),onChange=()=>{},onRefresh=()=>{}}={}){
  const $=id=>doc.getElementById(id),box=$('feed-money-map'),status=$('feed-money-map-status'),picker=$('feed-money-map-color'),reset=$('feed-money-map-color-reset');
  let last=null,busy=false,timer=null,colorBusy=false;
  const presets=CALENDAR_COLORS.map(preset=>{
    const button=doc.createElement('button');button.className='color-preset';button.type='button';button.style.setProperty('--event-color',preset.value);button.title=preset.name;button.setAttribute('aria-label',preset.name);
    button.addEventListener('click',()=>void updateColor(preset.value));return {button,preset};
  });
  $('feed-money-map-presets').replaceChildren(...presets.map(p=>p.button));
  function paintColor(){const value=consumer.color();picker.value=value;$('feed-money-map-color-value').textContent=value;picker.disabled=reset.disabled=colorBusy;for(const {button,preset} of presets){button.disabled=colorBusy;button.setAttribute('aria-pressed',String(value===preset.value));}}
  async function updateColor(value){
    if(colorBusy)return;colorBusy=true;const result=await consumer.setColor(value);colorBusy=false;refresh(result.ok?'':'Could not save Money Map colour ('+result.reason+').');
  }
  picker.addEventListener('change',()=>void updateColor(picker.value));reset.addEventListener('click',()=>void updateColor(PAYMENT_SOURCE.color));
  function refresh(error=''){
    let view;
    try{view=consumer.read();}catch{view={enabled:false,reason:'unavailable',...EMPTY()};}
    box.checked=view.enabled;box.disabled=busy;paintColor();
    const message=view.snapshot?'Showing scheduled payment days from '+view.snapshot.coverageStart+' through '+feedAddDays(view.snapshot.coverageEndExclusive,-1)+'. Click a marker to view details.':
      view.reason==='disabled'?'Feed is off.':view.reason==='expired'?'Feed expired. Open Money Map to refresh.':
      view.reason==='missing'?'No published feed. Enable sharing in Money Map.':'Feed unavailable or invalid. No events shown.';
    status.textContent=error||message;
    const data={calendars:view.calendars,events:view.events},key=JSON.stringify(data);
    if(key!==last){last=key;onChange(data);}
    onRefresh();
    if(timer!==null)win.clearTimeout?.(timer);timer=null;
    if(view.snapshot&&win.setTimeout)timer=win.setTimeout(()=>{timer=null;refresh();},Math.max(1,Date.parse(view.snapshot.expiresAt)-Date.now()+10));
  }
  box.addEventListener('change',async()=>{
    if(busy)return;busy=true;const value=box.checked;box.disabled=true;
    if(!value){last=null;onChange(EMPTY());}
    const result=await consumer.change(value);busy=false;
    refresh(result.ok?'':'Could not save feed preference ('+result.reason+').');
  });
  win.addEventListener('storage',e=>{if(e.key===null||[FEED_KEY,FEED_PREF,FEED_DETAIL_KEY,FEED_COLOR_PREF].includes(e.key))refresh();});
  win.addEventListener('focus',()=>refresh());
  doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)refresh();});
  win.setInterval?.(()=>{if(!doc.hidden)refresh();},60000);
  refresh();return {refresh};
}
