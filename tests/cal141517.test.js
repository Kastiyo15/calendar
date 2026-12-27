import test from 'node:test';
import assert from 'node:assert/strict';
import {yearRange,yearMonths,moveYear} from '../js/calendar/year-model.js';
import {createMonthSelection,gridQuery} from '../js/calendar/month-model.js';
import {moveView,viewHeading} from '../js/calendar/schedule-model.js';
import {readEventRange,rangeChunks} from '../js/calendar/list-model.js';
import {createMonthController} from '../js/calendar/month-controller.js';
import {makeEvent,makeCalendar,newId,allDayTiming,recurrenceRule} from '../js/data/model.js';
import {newEventForm,eventDraftFromForm} from '../js/calendar/editor-model.js';
import {newReminder} from '../js/calendar/reminder-model.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {createDOMDouble,monthIds} from './support/dom-double.js';
import {createDisplayPreferences,DISPLAY_DEFAULTS} from '../js/calendar/display-preferences.js';
import {applyTemplate,templateFromForm,createTemplates,validTemplate} from '../js/calendar/templates.js';
import {bindSwipeNavigation,swipeDirection} from '../js/calendar/swipe-navigation.js';
import {createIntegrations,DETAIL_PREF,agendaSnapshot} from '../js/calendar/integrations.js';
import {readWidget,validateSnapshot,widgetKey} from '../vendor/dashboard-core-1.0.0/js/widgets/widgets.js';

const memory=()=>{
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  let chain=Promise.resolve();const locks={request:(name,opts,fn)=>{const p=chain.then(()=>fn({name}));chain=p.catch(()=>{});return p;}};
  return {map,storage,locks};
};
async function fixture(){
  const {indexedDB,keyRange}=createIndexedDBDouble(),repo=await openCalendarRepository({indexedDB,keyRange});
  const calendar=await repo.save('calendars',makeCalendar({name:'Private calendar',color:'#7AA9EF'}));
  return {repo,calendar};
}
const eventually=async fn=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,2));}assert.fail('Asynchronous condition not reached');};

test('CAL-14 annual navigation preserves leap-day preference and bounds',()=>{
  const leap=createMonthSelection('2024-02-29'),next=moveYear(leap,1);
  assert.equal(next.selectedDate,'2025-02-28');assert.equal(moveView(next,'year',-1).selectedDate,leap.selectedDate);
  assert.equal(viewHeading('year',leap),'2024');
  const min=createMonthSelection('0002-01-01'),max=createMonthSelection('9998-12-31');
  assert.equal(moveYear(min,-1),min);assert.equal(moveYear(max,1),max);
  for(const date of [min.selectedDate,leap.selectedDate,max.selectedDate]){
    const range=yearRange(date),months=yearMonths(date,[]);
    assert.equal(months.length,12);assert(months.flatMap(m=>m.weeks.flat().filter(d=>d.inMonth)).length>=365);
    for(const c of rangeChunks(range)){assert(gridQuery(c).endInstant>gridQuery(c).startInstant);}
  }
});
test('CAL-14 annual summaries use real bounded queries, recurrence and unique multi-day occurrences',async()=>{
  const {repo,calendar}=await fixture();
  await repo.save('events',makeEvent({calendarId:calendar.id,title:'Across months',timing:allDayTiming('2024-02-28','2024-03-03')}));
  const recurring=await repo.save('events',makeEvent({calendarId:calendar.id,title:'Leap birthday',timing:allDayTiming('2020-02-29','2020-03-01'),recurrence:recurrenceRule({frequency:'yearly'})}));
  const data=await readEventRange(repo,yearRange('2024-02-29'),'Europe/London');
  assert.equal(data.events.length,2);
  const m=yearMonths('2024-02-29',data.events);
  assert.equal(m[1].count,2);assert.equal(m[1].counts.get('2024-02-29'),2);
  assert.equal(m[2].count,1);assert.equal(m[2].counts.get('2024-03-02'),1);assert(!m[2].counts.has('2024-03-03'));
  await repo.saveOccurrence(recurring.id,'2024-02-29',{cancel:true,expectedSeriesRevision:recurring.revision});
  const after=await readEventRange(repo,yearRange('2024-01-01'),'Europe/London');
  assert.equal(after.events.length,1);repo.close();
});
test('CAL-14 controller switches to year, navigates, filters and drills into month',async()=>{
  const {repo,calendar}=await fixture();
  await repo.save('events',makeEvent({calendarId:calendar.id,title:'Event',timing:allDayTiming('2024-02-29','2024-03-01')}));
  const {doc,nodes:n}=createDOMDouble(monthIds);
  let controller;
  controller=createMonthController({doc,clock:()=>new Date('2024-02-29T09:00:00Z'),getZone:()=> 'UTC',onOpenMonth:()=>controller.setView('month')});
  await controller.setRepository(repo);await controller.setView('year');
  assert(n['month-grid'].hidden&&n['timeline-view'].hidden&&!n['year-view'].hidden);
  assert.equal(n['year-grid'].children.length,12);
  const day=()=>n['year-grid'].querySelector('[data-date="2024-02-29"]');
  assert.equal(day().dataset.count,'1');controller.setHiddenCalendars([calendar.id]);assert.equal(day().dataset.count,'0');
  controller.setHiddenCalendars([]);n['next-month'].click();assert.equal(n['month-title'].textContent,'2025');
  n['previous-month'].click();await eventually(()=>day()?.dataset.count==='1');
  day().click();assert.equal(controller.view,'month');assert.equal(controller.selection.selectedDate,'2024-02-29');
  await eventually(()=>!n['day-count'].hidden);repo.close();
});
test('CAL-14 display preferences preserve defaults, concurrent edits and invalid data',async()=>{
  const f=memory(),a=createDisplayPreferences(f),b=createDisplayPreferences(f);
  assert.deepEqual(a.read().value,DISPLAY_DEFAULTS);
  await Promise.all([a.change('defaultView','year'),b.change('monthTimes',false)]);
  assert.equal(a.read().value.defaultView,'year');assert.equal(a.read().value.monthTimes,false);
  assert(!(await a.change('defaultView','other')).ok);
  f.map.set(a.key,'invalid');assert(!(await a.change('compactMonth',true)).ok);assert.equal(f.map.get(a.key),'invalid');
});
test('CAL-15 reusable templates preserve relative dates, fresh reminder IDs and explicit zone',async()=>{
  const form={...newEventForm('2024-02-29',newId(),'UTC'),title:'Work session',location:'Office',description:'Review',startTime:'23:00',endTime:'01:00',endDate:'2024-03-01',reminders:[newReminder(15)]};
  const t=templateFromForm(form);assert(validTemplate(t));assert.equal(t.dayOffset,1);
  const target=newEventForm('2024-12-31',newId(),'Europe/London'),applied=applyTemplate(target,t);
  assert.equal(applied.endDate,'2025-01-01');assert.equal(applied.calendarId,target.calendarId);assert.equal(applied.timeZone,target.timeZone);
  assert.equal(applied.id,target.id);assert.notEqual(applied.reminders[0].id,form.reminders[0].id);assert.equal(applied.reminders[0].minutesBefore,15);
  assert.equal(eventDraftFromForm(applied).recurrence,null);
  const f=memory(),a=createTemplates(f);assert((await a.add(t)).ok);assert.equal(a.read().value.length,1);
  assert(!(await a.add(t)).ok);assert((await a.remove(t.id)).ok);assert.deepEqual(a.read().value,[]);
  f.map.set(a.key,'broken');assert(!(await a.add(t)).ok);assert.equal(f.map.get(a.key),'broken');
});
test('CAL-15 deliberate touch navigation rejects scroll, slow, cancelled and multi-touch gestures',()=>{
  assert.equal(swipeDirection(-100,20,200),1);assert.equal(swipeDirection(100,20,200),-1);
  for(const args of [[60,0,200],[100,70,200],[100,0,700]])assert.equal(swipeDirection(...args),0);
  const {nodes:n,make}=createDOMDouble(['grid']);const root=n.grid,button=make('button');button.dataset.date='2024-01-01';root.append(button);
  let now=0,enabled=true;const seen=[];bindSwipeNavigation(root,{clock:()=>now,enabled:()=>enabled,onNavigate:d=>seen.push(d)});
  const t=(x,y)=>({identifier:1,clientX:x,clientY:y});
  const start=()=>button.emit('touchstart',{touches:[t(200,20)]}),end=()=>button.emit('touchend',{touches:[],changedTouches:[t(100,20)],cancelable:true});
  start();now+=100;assert(end().defaultPrevented);assert.deepEqual(seen,[1]);
  start();button.emit('touchmove',{touches:[t(130,100)]});end();assert.deepEqual(seen,[1]);
  start();button.emit('touchcancel');end();assert.deepEqual(seen,[1]);
  start();button.emit('touchmove',{touches:[t(130,20),t(100,20)]});end();assert.deepEqual(seen,[1]);
  enabled=false;start();end();assert.deepEqual(seen,[1]);
});
test('CAL-17 optional detail stays inside unchanged v1 contract and revocation clears it',async()=>{
  const {repo,calendar}=await fixture(),f=memory(),now=Date.parse('2024-02-29T12:00:00Z');
  await repo.save('events',makeEvent({calendarId:calendar.id,title:'SECRET',timing:allDayTiming('2024-02-29','2024-03-03')}));
  const adapter=createIntegrations({...f,getRepository:()=>repo,getZone:()=> 'UTC',clock:()=>now});
  const read=()=>readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:true,now});
  assert(!(await adapter.setDetail(true)).ok);assert(!read().ok);
  await adapter.setWidget(true);assert.equal(read().value.content.stats.length,2);
  await adapter.setDetail(true);const detailed=read().value;
  assert(validateSnapshot(detailed,{appId:'calendar',widgetId:'agenda',now}));
  assert.equal(detailed.content.stats[2].value,'3 / 7');assert(!JSON.stringify(detailed).includes('SECRET'));
  assert((await adapter.setDetail(false)).ok);assert.equal(read().value.content.stats.length,2);assert(Date.parse(read().value.updatedAt)>Date.parse(detailed.updatedAt));
  await adapter.setDetail(true);await adapter.setWidget(false);assert(!f.map.has(DETAIL_PREF));assert(!f.map.has(widgetKey('calendar','agenda')));
  await adapter.setWidget(true);assert.equal(read().value.content.stats.length,2);repo.close();
});
