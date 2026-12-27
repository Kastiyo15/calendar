import { APP } from './config.js';
import { connectViewer } from './viewer.js';
import { createToast } from '../vendor/dashboard-core-1.0.0/js/ui/toast.js';
import { createPreferences } from './preferences.js';
import {bindDisplay,VIEWS,DISPLAY_DEFAULTS} from './calendar/display-preferences.js';
import { openCalendarRepository } from './data/storage.js';
import { todayInZone,formatCivilDate,browserTimeZone,civilDateInZone,addCivilDays } from './data/dates.js';
import { createMonthController } from './calendar/month-controller.js';
import { createEditors } from './calendar/editors.js';
import {createDragController} from './calendar/drag-controller.js';
import {commitEventTiming,displayDates} from './calendar/drag-model.js';
import {createReminders} from './calendar/reminders.js';
import {createBackupControls} from './calendar/backup-controller.js';
import {createIntegrations,bindIntegrations} from './calendar/integrations.js';
import {createEventLists} from './calendar/list-controller.js';
import { createVisibilityStore } from './calendar/visibility.js';
import {bindFeeds,createFeedConsumer} from './calendar/event-feeds.js';
import {createPaymentDetails} from './calendar/payment-details.js';

const $ = id => document.getElementById(id);
const app = $('app');
const toast=createToast($('toast'));
const routes = ['calendar','agenda','search','settings'];
const views = VIEWS;
let display=DISPLAY_DEFAULTS;
let eventLists=null,calendarDrag=null,reminders=null,backupControls=null,integrations=null;

function setRoute(route, trigger) {
  if(!routes.includes(route))return;
  const previous = app.dataset.route;
  if(previous!==route)calendarDrag?.cancel();
  app.dataset.route=route;
  for(const name of routes)$(name+'-page').hidden=name!==route;
  document.querySelectorAll('nav [data-route-target]').forEach(btn=>{
    if(btn.dataset.routeTarget===route)btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  });
  $('page-title').textContent=route[0].toUpperCase()+route.slice(1);
  eventLists?.activate(route);if(route==='settings')void backupControls?.refresh();
  // Focus stays on persistent navigation. If the trigger became hidden, move to main.
  if(previous!==route && trigger?.closest('.page'))$('main').focus({preventScroll:true});
}
document.querySelectorAll('[data-route-target]').forEach(btn=>btn.addEventListener('click',()=>setRoute(btn.dataset.routeTarget,btn)));
function setView(view) {
  if(!views.includes(view))return;
  app.dataset.view=view;
  document.querySelectorAll('[data-view-target]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.viewTarget===view)));
  monthController.setView(view);
}
document.querySelectorAll('[data-view-target]').forEach(btn=>btn.addEventListener('click',()=>setView(btn.dataset.viewTarget)));

let calendarRepository=null,catalog=[],catalogRequest=0,hiddenIds=[],visibilityPending=0;
let catalogStatus='Opening local calendars…';
const visibility=createVisibilityStore();
let visibilityQueue=Promise.resolve();
const visibilityOverrides=new Map();
calendarDrag=createDragController({doc:document,win:window,preview:$('calendar-drag-preview'),announce:$('calendar-drag-announcement'),
  canStart:()=>app.dataset.route==='calendar'&&!!calendarRepository&&!editors.isOpen&&!paymentPanel.isOpen,
  onCommit:async(event,timing,{targetDate,mode})=>{
    const repo=calendarRepository;if(!repo)throw Error('Calendar storage is unavailable.');
    const view=monthController.view,selected=monthController.selection.selectedDate;
    let record;
    try{record=await commitEventTiming(repo,event,timing);}catch(error){
      if(error?.code==='conflict'||error?.code==='missing-occurrence')refreshCalendar();
      throw error;
    }
    if(!record)return;
    try{
    if(app.dataset.route==='calendar'&&!editors.isOpen&&calendarRepository===repo&&monthController.view===view&&monthController.selection.selectedDate===selected){
      const {start,last}=displayDates(timing,browserTimeZone()),date=targetDate<start?start:targetDate>last?last:targetDate;
      monthController.showDate(date);
    }
    await handleMutation({kind:'event',action:'update',record,preserveDate:true});
    toast.show((mode==='move'?'Event moved.':'Event resized.')+(event.seriesId?' This occurrence only.':''));
    }catch{try{refreshCalendar();}catch{}toast.show('Scheduling change saved. Reload Calendar if the view has not refreshed.');}
  },
  onError:message=>toast.show(message)
});
const monthController=createMonthController({revealMonth:()=>{
  if(app.dataset.route!=='calendar')setRoute('calendar');
},onEditEvent:(id,trigger,occurrenceKey)=>void editors.openEvent({id,trigger,occurrenceKey}),
onViewPayment:(event,trigger)=>paymentPanel.open(event,trigger),onEditSource:()=>{setRoute('settings');$('feed-money-map-color').focus();},
onCreateEvent:(date,slot,trigger)=>void editors.openEvent({date,slot,trigger}),onShowAgenda:()=>$('day-panel')?.scrollIntoView?.({block:'nearest'}),
onEditCalendar:(id,trigger)=>void editors.openCalendar({id,trigger}),onToggleCalendar:changeVisibility,onOpenMonth:()=>{setView('month');monthController.focusSelectedDate();},swipeEnabled:()=>display.swipeNavigation&&!editors.isOpen&&!paymentPanel.isOpen,drag:calendarDrag});
const editors=createEditors({getRepository:()=>calendarRepository,getHiddenIds:()=>hiddenIds,getDefaultReminder:()=>reminders?.getDefaultReminder()??null,
  notify:message=>toast.show(message),onMutation:handleMutation,focusFallback:kind=>{
    if(app.dataset.route==='settings')$('settings-new-calendar').focus({preventScroll:true});
    else if(kind==='event'&&app.dataset.route==='calendar')monthController.focusSelectedDate();
    else $('new-event').focus({preventScroll:true});
  }});
eventLists=createEventLists({getRepository:()=>calendarRepository,getHiddenIds:()=>hiddenIds,
  onEdit:(id,trigger,occurrenceKey)=>void editors.openEvent({id,trigger,occurrenceKey}),
  onViewPayment:(event,trigger)=>paymentPanel.open(event,trigger),
  onShowDate:date=>{monthController.showDate(date);monthController.focusSelectedDate();}});
const feedConsumer=createFeedConsumer();
const paymentPanel=createPaymentDetails({consumer:feedConsumer,focusFallback:()=>{if(app.dataset.route==='calendar')monthController.focusSelectedDate();else $('new-event').focus({preventScroll:true});}});
bindFeeds({consumer:feedConsumer,onChange:value=>{monthController.setReadOnlySources(value);eventLists.setReadOnlySources(value);if(!value.events.length&&paymentPanel.isOpen)paymentPanel.close();},onRefresh:()=>paymentPanel.refresh()});
const managementButtons=['new-event','day-new-event','sidebar-new-calendar','settings-new-calendar'];
function setManagementReady(ready){void backupControls?.refresh();for(const id of managementButtons)$(id).disabled=!ready;eventLists.setReady(ready);}
for(const id of ['new-event','day-new-event'])$(id).addEventListener('click',()=>void editors.openEvent({date:['agenda','search'].includes(app.dataset.route)?eventLists.defaultDate(app.dataset.route):monthController.selection.selectedDate,trigger:$(id)}));
for(const id of ['sidebar-new-calendar','settings-new-calendar'])$(id).addEventListener('click',()=>void editors.openCalendar({trigger:$(id)}));
function renderCalendarSettings(){
  const list=$('settings-calendar-list'),previous=list.contains(document.activeElement)?document.activeElement?.dataset:null;
  let restore=null;
  const rows=[...catalog].sort((a,b)=>a.name.localeCompare(b.name,'en-GB')).map(c=>{
    const row=document.createElement('li');row.className='settings-calendar-row';
    const label=document.createElement('label');label.className='calendar-visibility';label.dataset.visible=String(!hiddenIds.includes(c.id));
    const input=document.createElement('input');input.type='checkbox';input.checked=!hiddenIds.includes(c.id);input.dataset.calendarVisibilityId=c.id;input.setAttribute('aria-label','Show calendar '+c.name);
    input.addEventListener('change',()=>changeVisibility(c.id,input.checked));
    const dot=document.createElement('span');dot.className='event-dot';dot.style.setProperty('--event-color',c.color);dot.setAttribute('aria-hidden','true');
    const name=document.createElement('span');name.className='calendar-list-name';name.textContent=c.name;
    const edit=document.createElement('button');edit.type='button';edit.className='ms-button calendar-edit';edit.textContent='Edit';edit.dataset.calendarEditId=c.id;edit.setAttribute('aria-label','Edit '+c.name);
    edit.addEventListener('click',()=>void editors.openCalendar({id:c.id,trigger:edit}));
    label.append(input,dot,name);row.append(label,edit);
    if(previous?.calendarVisibilityId===c.id)restore=input;
    if(previous?.calendarEditId===c.id)restore=edit;
    return row;
  });
  list.replaceChildren(...rows);restore?.focus({preventScroll:true});
  $('settings-calendar-status').textContent=catalogStatus;$('settings-calendar-status').hidden=!catalogStatus;
}
function applyVisibility(ids){hiddenIds=[...ids];monthController.setHiddenCalendars(hiddenIds);renderCalendarSettings();eventLists.visibilityChanged();void integrations?.refresh();}
function withVisibilityOverrides(ids){
  const next=new Set(ids);
  for(const [id,override] of visibilityOverrides)if(override.visible)next.delete(id);else next.add(id);
  return [...next];
}
function loadVisibility(){
  if(visibilityPending)return;
  const result=visibility.read();if(result.ok)applyVisibility(withVisibilityOverrides(result.hiddenIds));
}
function changeVisibility(id,visible){
  const override={visible};visibilityOverrides.set(id,override);
  applyVisibility(withVisibilityOverrides(hiddenIds));visibilityPending++;
  visibilityQueue=visibilityQueue.then(async()=>{
    const result=await visibility.setVisible(id,visible);
    visibilityPending--;
    if(!result.ok)toast.show('Calendar visibility changed in this tab only. Preference could not be saved.');
    else{
      if(visibilityOverrides.get(id)===override)visibilityOverrides.delete(id);
      if(!visibilityPending)applyVisibility(withVisibilityOverrides(result.hiddenIds));
    }
  });
}
async function refreshCatalog(){
  const token=++catalogRequest,repo=calendarRepository;if(!repo)return;
  try{
    const {records}=await repo.listCalendars();
    if(token!==catalogRequest||repo!==calendarRepository)return;
    catalog=records;catalogStatus=records.length?'':'No calendars yet.';
  }catch(e){
    if(token!==catalogRequest||repo!==calendarRepository)return;
    catalog=[];catalogStatus=e.message||'Could not load calendars.';
  }
  renderCalendarSettings();
}
function refreshCalendar(){
  void monthController.refresh();void refreshCatalog();void eventLists.refresh();reminders?.refresh();if(app.dataset.route==='settings')void backupControls?.refresh();void integrations?.refresh();
}
let changes=null;
try{if(typeof window.BroadcastChannel==='function')changes=new window.BroadcastChannel('myspace-app-calendar-data');}catch{}
changes?.addEventListener('message',event=>{if(event.data?.type==='changed')refreshCalendar();});
async function handleMutation({kind,action,record,preserveDate=false}){
  try{changes?.postMessage({type:'changed'});}catch{}
  if(kind==='event'&&action!=='delete'&&!preserveDate&&app.dataset.route==='calendar'){
    const timing=record.timing,zone=browserTimeZone(),selected=monthController.selection.selectedDate;
    const first=timing.kind==='all-day'?timing.startDate:civilDateInZone(timing.startInstant,zone);
    const last=timing.kind==='all-day'?addCivilDays(timing.endDateExclusive,-1):civilDateInZone(new Date(Date.parse(timing.endInstant)-1).toISOString(),zone);
    if(selected<first||selected>last)monthController.showDate(selected>=first&&selected<=last?selected:first);
  }
  if(kind==='calendar'&&action==='delete'&&hiddenIds.includes(record.id))changeVisibility(record.id,true);
  await Promise.all([monthController.refresh(),refreshCatalog(),eventLists.refresh()]);
  reminders?.refresh();if(app.dataset.route==='settings')void backupControls?.refresh();void integrations?.refresh();
  if(kind!=='data'&&!editors.isOpen&&document.activeElement===document.body){
    if(app.dataset.route==='calendar')monthController.focusSelectedDate();
    else if(app.dataset.route==='settings')$('settings-new-calendar').focus({preventScroll:true});
  }
}
loadVisibility();refreshCalendar();
window.addEventListener('storage',e=>{if(e.key===visibility.key||e.key===null)loadVisibility();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadVisibility();refreshCalendar();}});
window.addEventListener('focus',()=>{loadVisibility();refreshCalendar();});
window.setInterval?.(()=>{if(!document.hidden)monthController.tick();},60000);
$('version').textContent=APP.name+' v'+APP.version+' · Dashboard Core 1.0.0';

const prefs=createPreferences();
let collapsed=false, busy=false;
function paintSidebar(value){
  collapsed=value;
  app.dataset.sidebar=value?'collapsed':'expanded';
  const label=value?'Expand sidebar':'Collapse sidebar';
  $('sidebar-toggle').setAttribute('aria-expanded',String(!value));
  $('sidebar-toggle').setAttribute('aria-label',label);
  $('sidebar-toggle').title=label;
  $('sidebar-setting').setAttribute('aria-pressed',String(value));
  $('sidebar-setting').textContent=value?'Expand':'Collapse';
}
function loadPreferences(){
  if(busy)return;
  const result=prefs.read();
  if(result.ok){
    paintSidebar(result.value.sidebarCollapsed);
    $('preferences-status').textContent='';
  }else{
    $('preferences-status').textContent='Existing preferences could not be read. Changes apply to this tab only unless saved successfully.';
  }
}
async function toggleSidebar(){
  if(busy)return;
  busy=true;
  paintSidebar(!collapsed);
  const result=await prefs.setSidebarCollapsed(collapsed);
  busy=false;
  $('preferences-status').textContent=result.ok?'Preference saved on this device.':'Sidebar changed for this tab only. Preference not saved ('+result.reason+').';
  if(result.ok)loadPreferences();
  else toast.show('Sidebar changed for this tab only. Preference could not be saved.');
}
$('sidebar-toggle').addEventListener('click',toggleSidebar);
$('sidebar-setting').addEventListener('click',toggleSidebar);
window.addEventListener('storage',e=>{if(e.key===prefs.key||e.key===null)loadPreferences();});
loadPreferences();
let initialDisplay=true;
bindDisplay({onChange:value=>{
  display=value;
  app.dataset.weekendShading=String(value.weekendShading);app.dataset.monthTimes=String(value.monthTimes);
  app.dataset.compactMonth=String(value.compactMonth);app.dataset.swipeNavigation=String(value.swipeNavigation);
  if(initialDisplay){initialDisplay=false;setView(value.defaultView);}
}});
const viewer=connectViewer({onReady:()=>void integrations?.refresh(),routes,onNavigate:route=>{if(!editors.isOpen)setRoute(route);}});
reminders=createReminders({getRepository:()=>calendarRepository,notify:m=>toast.show(m),openEvent:(event,trigger)=>void editors.openEvent({id:event.seriesId??event.id,occurrenceKey:event.occurrenceKey,trigger})});
integrations=createIntegrations({getRepository:()=>calendarRepository,getHiddenIds:()=>{
  const v=visibility.read();if(!v.ok)throw Error('Visibility preference unavailable.');return [...new Set([...v.hiddenIds,...hiddenIds])];
},onWidget:id=>viewer.widgetChanged(id),onStatus:message=>{$('integration-status').textContent=message;}});
bindIntegrations({adapter:integrations});
backupControls=createBackupControls({getRepository:()=>calendarRepository,onMutation:handleMutation,onExport:()=>integrations.noteExport(),notify:m=>toast.show(m)});
window.setInterval?.(()=>{if(!document.hidden)void integrations.refresh();},5*60000);


function setOffline(status,message){
  $('offline-status').textContent=message;
  $('offline-setting').textContent=message;
  $('offline-status').parentElement.dataset.status=status;
  $('offline-status').parentElement.title=message;
}
async function setupOffline(){
  if(!('serviceWorker' in navigator)||!window.isSecureContext){
    setOffline('error','Offline installation unavailable');return;
  }
  try{
    const registration=await navigator.serviceWorker.register('./sw.js',{scope:'./'});
    const inspect=()=>{
      if(registration.active?.state==='activated'){
        setOffline('ready','Offline shell ready');
        return;
      }
      const worker=registration.installing||registration.waiting||registration.active;
      if(!worker){
        setOffline('error','Offline installation unavailable');return;
      }
      setOffline('pending','Preparing offline shell…');
      const update=()=>{
        if(worker.state==='activated')setOffline('ready','Offline shell ready');
        else if(worker.state==='redundant'&&!registration.active)setOffline('error','Offline installation failed');
      };
      worker.addEventListener('statechange',update);update();
    };
    registration.addEventListener('updatefound',inspect);
    inspect();
  }catch{setOffline('error','Offline installation unavailable');}
}
setupOffline();

// Read the local, indexed month data; never seed events or calendars.
async function setupStorage(){
  try{
    calendarRepository=await openCalendarRepository({onStatus:status=>{
      calendarRepository=null;
      $('storage-status').textContent=status.message;
      monthController.setRepository(null,status.message);
      setManagementReady(false);reminders?.refresh();void integrations?.refresh();catalog=[];catalogStatus=status.message;renderCalendarSettings();void eventLists.refresh();
    }});
    $('storage-status').textContent='Ready on this device';
    setManagementReady(true);void monthController.setRepository(calendarRepository);void refreshCatalog();void eventLists.refresh();reminders.refresh();void integrations.refresh();
  }catch(e){
    const message=e.message||'Calendar storage unavailable.';
    $('storage-status').textContent=message;
    monthController.setRepository(null,message);
    setManagementReady(false);reminders?.refresh();void integrations?.refresh();catalog=[];catalogStatus=message;renderCalendarSettings();void eventLists.refresh();
  }
}
setupStorage();
