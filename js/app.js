import { APP } from './config.js';
import { connectViewer } from './viewer.js';
import { createToast } from '../vendor/dashboard-core-1.0.0/js/ui/toast.js';
import { createPreferences } from './preferences.js';
import { openCalendarRepository } from './data/storage.js';
import { todayInZone,formatCivilDate } from './data/dates.js';
import { createMonthController } from './calendar/month-controller.js';

const $ = id => document.getElementById(id);
const app = $('app');
const toast=createToast($('toast'));
const routes = ['calendar','agenda','search','settings'];
const views = {
  month: null,
  week: ['Week view','The hourly scheduling grid will be added in CAL-6.'],
  day: ['Day view','The daily scheduling grid will be added in CAL-6.']
};

function setRoute(route, trigger) {
  if(!routes.includes(route))return;
  const previous = app.dataset.route;
  app.dataset.route=route;
  for(const name of routes)$(name+'-page').hidden=name!==route;
  document.querySelectorAll('nav [data-route-target]').forEach(btn=>{
    if(btn.dataset.routeTarget===route)btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  });
  $('page-title').textContent=route[0].toUpperCase()+route.slice(1);
  // Focus stays on persistent navigation. If the trigger became hidden, move to main.
  if(previous!==route && trigger?.closest('.page'))$('main').focus({preventScroll:true});
}
document.querySelectorAll('[data-route-target]').forEach(btn=>btn.addEventListener('click',()=>setRoute(btn.dataset.routeTarget,btn)));
function setView(view) {
  if(!Object.hasOwn(views,view))return;
  app.dataset.view=view;
  document.querySelectorAll('[data-view-target]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.viewTarget===view)));
  if(views[view])[$('view-title').textContent,$('view-description').textContent]=views[view];
  monthController.setView(view);
}
document.querySelectorAll('[data-view-target]').forEach(btn=>btn.addEventListener('click',()=>setView(btn.dataset.viewTarget)));

const monthController=createMonthController({revealMonth:()=>{
  if(app.dataset.route!=='calendar')setRoute('calendar');
  if(app.dataset.view!=='month')setView('month');
}});
function refreshCalendar(){
  $('agenda-date').textContent=formatCivilDate(todayInZone(),{weekday:'long',day:'numeric',month:'long'});
  void monthController.refresh();
}
refreshCalendar();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCalendar();});
window.addEventListener('focus',refreshCalendar);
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
connectViewer();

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
let calendarRepository=null;
async function setupStorage(){
  try{
    calendarRepository=await openCalendarRepository({onStatus:status=>{
      calendarRepository=null;
      $('storage-status').textContent=status.message;
      monthController.setRepository(null,status.message);
    }});
    $('storage-status').textContent='Ready on this device';
    void monthController.setRepository(calendarRepository);
  }catch(e){
    const message=e.message||'Calendar storage unavailable.';
    $('storage-status').textContent=message;
    monthController.setRepository(null,message);
  }
}
setupStorage();
