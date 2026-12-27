import test from 'node:test';
import assert from 'node:assert/strict';
import {parseICS} from '../js/data/ics.js';
import {makeCalendar,makeEvent,allDayTiming} from '../js/data/model.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {createDOMDouble,monthIds} from './support/dom-double.js';
import {createBackupControls,BACKUP_IDS} from '../js/calendar/backup-controller.js';
import {createReminders,reminderStores,REMINDER_IDS} from '../js/calendar/reminders.js';
import {newReminder} from '../js/calendar/reminder-model.js';
import {createIntegrations} from '../js/calendar/integrations.js';
import {readWidget,widgetKey} from '../vendor/dashboard-core-1.0.0/js/widgets/widgets.js';
import {createMonthController} from '../js/calendar/month-controller.js';

const NOW=Date.parse('2026-12-27T09:00:00Z'),TODAY='2026-12-27',TOMORROW='2026-12-28';
const raw=(...lines)=>['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:release-test','DTSTART;VALUE=DATE:20261227','SUMMARY:Test event',...lines,'END:VEVENT','END:VCALENDAR',''].join('\r\n');
const fixture=async()=>{
  const db=createIndexedDBDouble(),repo=await openCalendarRepository({indexedDB:db.indexedDB,keyRange:db.keyRange,clock:()=>new Date(NOW)});
  const calendar=await repo.save('calendars',makeCalendar({name:'Test',color:'#7AA9EF'}));
  return {repo,calendar};
};
function memory(){
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  let chain=Promise.resolve();const locks={request:(name,opts,fn)=>{const next=chain.then(()=>fn({name}));chain=next.catch(()=>{});return next;}};
  return {map,storage,locks};
}
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,0));}assert.fail('Operation timed out');}

test('CAL-13: cancel restores preview focus; a throwing repaint cannot report a committed import as failed',async()=>{
  const {repo}=await fixture(),{doc,win,nodes:n}=createDOMDouble(BACKUP_IDS);
  const controller=createBackupControls({doc,win,getRepository:()=>repo,notify:()=>{throw Error('toast failure');},onMutation:()=>{throw Error('repaint failure');}});
  await controller.refresh();
  n['ics-file'].files=[{size:raw().length,text:async()=>raw()}];n['ics-name'].value='Imported';
  n['ics-preview'].click();await until(()=>!n['data-confirm'].disabled);
  n['data-cancel'].click();assert.equal(doc.activeElement,n['ics-preview']);assert(n['data-confirm'].disabled);
  n['ics-preview'].click();await until(()=>!n['data-confirm'].disabled);
  n['data-confirm'].click();await until(()=>!n['backup-export'].disabled);
  assert.match(n['data-status'].textContent,/Data committed/);assert.equal((await repo.snapshot()).data.events.length,1);
  assert.equal(doc.activeElement,n['ics-preview']);repo.close();
});
test('CAL-13: slow catalog/recovery refresh cannot overwrite newer options or recovery status',async()=>{
  const {doc,win,nodes:n}=createDOMDouble(BACKUP_IDS);let release,first=true;
  const repo={listCalendars:()=>first?new Promise(r=>{release=r;first=false;}):Promise.resolve({records:[{id:'new',name:'New'}]}),readRecovery:async()=>null};
  const controller=createBackupControls({doc,win,getRepository:()=>repo});
  const older=controller.refresh();await controller.refresh();release({records:[{id:'old',name:'Old'}]});await older;
  assert.equal(n['ics-calendar'].value,'new');assert.equal(n['ics-calendar'].children[0].textContent,'New');
});
test('CAL-13: rejects corrupt UTF-8 before creating a preview',async()=>{
  const {repo}=await fixture(),{doc,win,nodes:n}=createDOMDouble(BACKUP_IDS);
  const controller=createBackupControls({doc,win,getRepository:()=>repo});await controller.refresh();
  n['backup-file'].files=[{size:2,arrayBuffer:async()=>Uint8Array.from([0xc3,0x28]).buffer}];
  n['backup-preview'].click();await until(()=>!n['backup-export'].disabled);
  assert.match(n['data-status'].textContent,/UTF-8/);assert(n['data-preview'].hidden);repo.close();
});
test('CAL-13: stale delivery after lock wait is refused without claiming the reminder',async()=>{
  const f=memory(),stores=reminderStores(f),item={key:'event|offset|stamp',at:NOW};let release,started=false;
  const hold=f.locks.request('hold',{},()=>new Promise(r=>{started=true;release=r;}));await until(()=>started);
  let current=true;const claim=stores.claim([item],NOW,{isCurrent:()=>current});current=false;release();await hold;
  assert.deepEqual(await claim,{ok:false,reason:'changed'});
  assert.equal((await stores.claim([item],NOW)).items.length,1);
});
test('CAL-13: deletion and pausing reconcile already-visible reminder alerts',async()=>{
  const {repo,calendar}=await fixture(),f=memory(),stores=reminderStores(f);
  const make=title=>makeEvent({calendarId:calendar.id,title,timing:allDayTiming(TODAY,TOMORROW),reminders:[newReminder(0)]});
  const event=await repo.save('events',make('Delete this'));
  const {doc,win,nodes:n}=createDOMDouble([...REMINDER_IDS,'new-event']);
  const controller=createReminders({doc,win,stores,getRepository:()=>repo,clock:()=>NOW,getZone:()=> 'UTC'});
  await controller.tick();assert.equal(n['reminder-items'].children.length,1);
  await repo.remove('events',event.id,{expectedRevision:event.revision});
  controller.refresh();await until(()=>n['reminder-alerts'].hidden);
  await repo.save('events',make('Pause this'));controller.refresh();await until(()=>!n['reminder-alerts'].hidden);
  n['reminder-items'].children[0].focus();n['reminders-enabled'].checked=false;n['reminders-enabled'].emit('change');
  await until(()=>n['reminder-alerts'].hidden);assert.equal(doc.activeElement,n['new-event']);repo.close();
});
test('CAL-13: same-millisecond hidden-calendar updates publish an accurate private snapshot',async()=>{
  const {repo,calendar}=await fixture(),f=memory();let hidden=[];
  await repo.save('events',makeEvent({calendarId:calendar.id,title:'Secret',timing:allDayTiming(TODAY,TOMORROW)}));
  const a=createIntegrations({...f,getRepository:()=>repo,getHiddenIds:()=>hidden,getZone:()=> 'UTC',clock:()=>NOW});
  assert((await a.setWidget(true)).ok);hidden=[calendar.id];await a.refresh();
  const r=readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:true,now:NOW});
  assert(r.ok);assert.equal(r.value.content.headline.value,'0');assert(!JSON.stringify(r.value).includes('Secret'));repo.close();
});
test('CAL-13: widget query crossing midnight fails closed, then refresh recovers',async()=>{
  const {repo,calendar}=await fixture(),f=memory();let now=Date.parse('2026-12-27T23:59:59.999Z'),roll=true;const statuses=[];
  await repo.save('events',makeEvent({calendarId:calendar.id,title:'Tomorrow',timing:allDayTiming(TOMORROW,'2026-12-29')}));
  const proxy={queryDateWindow:async(...args)=>{const result=await repo.queryDateWindow(...args);if(roll){roll=false;now+=1;}return result;},readRevision:()=>repo.readRevision()};
  const a=createIntegrations({...f,getRepository:()=>proxy,getZone:()=> 'UTC',clock:()=>now,onStatus:m=>statuses.push(m)});
  assert.equal((await a.setWidget(true)).reason,'changed');assert(!f.map.has(widgetKey('calendar','agenda')));
  await Promise.all([a.refresh(),a.refresh()]);
  const r=readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:true,now});
  assert(r.ok);assert.equal(r.value.content.headline.value,'1');repo.close();
});
test('CAL-13: ICS cancellation is case-insensitive; malformed duration and unknown status refused',()=>{
  assert.throws(()=>parseICS(raw('STATUS:cancelled'),{zone:'UTC'}),/No importable events/);
  assert.throws(()=>parseICS(raw('DURATION:P1DT'),{zone:'UTC'}),/duration/i);
  assert.throws(()=>parseICS(raw('STATUS:bogus'),{zone:'UTC'}),/status/i);
  assert(parseICS(raw('STATUS:TENTATIVE'),{zone:'UTC'}).warnings.some(w=>w.includes('Tentative')));
});
test('CAL-13: month chips have a starting-day owner and modified navigation keys are not swallowed',async()=>{
  const {repo,calendar}=await fixture();await repo.save('events',makeEvent({calendarId:calendar.id,title:'Test',timing:allDayTiming(TODAY,TOMORROW)}));
  const {doc,nodes:n}=createDOMDouble(monthIds);
  const controller=createMonthController({doc,clock:()=>new Date(NOW),getZone:()=> 'UTC',onEditEvent:()=>{}});
  await controller.setRepository(repo);
  const cell=n['month-grid'].querySelector('[data-date="'+TODAY+'"]').parentElement,chip=n['month-grid'].querySelector('.month-event');
  assert(chip.id);assert.equal(cell.getAttribute('aria-owns'),chip.id);assert.match(chip.getAttribute('aria-label'),/All day · Test/);
  const b=cell.children[0];assert.equal(b.emit('keydown',{key:'ArrowRight',shiftKey:true}).defaultPrevented,false);assert.equal(controller.selection.selectedDate,TODAY);repo.close();
});
