import test from 'node:test';
import assert from 'node:assert/strict';
import {parseICS,exportICS} from '../js/data/ics.js';
import {makeCalendar,makeEvent,allDayTiming,timedTiming,recurrenceRule,newId} from '../js/data/model.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {createDOMDouble} from './support/dom-double.js';
import {newReminder,dueReminders,reminderWindow} from '../js/calendar/reminder-model.js';
import {reminderStores,readReminderRange,createReminders,REMINDER_IDS} from '../js/calendar/reminders.js';
import {eventToForm,eventDraftFromForm} from '../js/calendar/editor-model.js';
import {agendaSnapshot,createIntegrations,validRecoveryReport,RECOVERY_KEY,RECOVERY_PREF,EXPORT_KEY} from '../js/calendar/integrations.js';
import {readWidget,widgetKey} from '../vendor/dashboard-core-1.0.0/js/widgets/widgets.js';
import {createBackupControls,BACKUP_IDS} from '../js/calendar/backup-controller.js';

const NOW=Date.parse('2026-12-27T09:00:00.000Z'),TODAY='2026-12-27',TOMORROW='2026-12-28';
const ics=(...events)=>['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Tests//EN',...events.flat(),'END:VCALENDAR',''].join('\r\n');
const event=(uid,...lines)=>['BEGIN:VEVENT','UID:'+uid,...lines,'END:VEVENT'];
const simple=ics(event('stable@example','DTSTART;VALUE=DATE:20261227','DTEND;VALUE=DATE:20261229','SUMMARY:Holiday'));
const fixture=async()=>{
  const double=createIndexedDBDouble();
  const repo=await openCalendarRepository({indexedDB:double.indexedDB,keyRange:double.keyRange,clock:()=>new Date(NOW)});
  return {double,repo};
};
const memory=()=>{
  const map=new Map();const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  let chain=Promise.resolve();const locks={request:(name,opts,fn)=>{const p=chain.then(()=>fn({name}));chain=p.catch(()=>{});return p;}};
  return {map,storage,locks};
};
const pause=()=>new Promise(r=>setTimeout(r,0));
async function waitFor(fn){for(let i=0;i<100;i++){if(fn())return;await pause();}assert.fail('Async operation did not finish.');}
test('ICS civil dates, UTC and floating times, text escapes, folds, durations and relative alarms',()=>{
  const parsed=parseICS(ics(
    event('civil','DTSTART;VALUE=DATE:20261227','SUMMARY:Holiday\\, lunch\\; café','DESCRIPTION:First\\nsecond','LOCATION:London','BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Reminder','TRIGGER:PT9H','END:VALARM'),
    event('timed','DTSTART:20261227T100000Z','DURATION:PT1H30M','SUMMARY:Meet','BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT15M','END:VALARM'),
    event('floating','DTSTART:20260701T100000','DTEND:20260701T110000','SUMMARY:Floating')
  ),{zone:'Europe/London'});
  assert.deepEqual(parsed.events[0].timing,allDayTiming(TODAY,TOMORROW));assert.equal(parsed.events[0].title,'Holiday, lunch; café');assert.equal(parsed.events[0].description,'First\nsecond');
  assert.equal(parsed.events[0].reminders[0].minutesBefore,0);
  assert.equal(parsed.events[1].timing.endInstant,'2026-12-27T11:30:00.000Z');assert.equal(parsed.events[1].reminders[0].minutesBefore,15);
  assert.equal(parsed.events[2].timing.startInstant,'2026-07-01T09:00:00.000Z');assert(parsed.warnings.some(x=>x.includes('Floating')));
});
test('ICS recurrence, EXDATE and moved RECURRENCE-ID roundtrip, Unicode folding and saved zone',()=>{
  const parsed=parseICS(ics(
    event('series','DTSTART;TZID=Europe/London:20260322T090000','DTEND;TZID=Europe/London:20260322T100000','RRULE:FREQ=WEEKLY;COUNT=4','EXDATE;TZID=Europe/London:20260329T090000','SUMMARY:Repeat'),
    event('series','RECURRENCE-ID;TZID=Europe/London:20260405T090000','DTSTART:20260406T120000Z','DTEND:20260406T130000Z','SUMMARY:Moved'),
    event('one','DTSTART:20261227T090000Z','DTEND:20261227T100000Z','X-MYSPACE-TZID:Asia/Shanghai','SUMMARY:'+'中文é'.repeat(35))
  ),{zone:'UTC'});
  assert.equal(parsed.events[0].recurrence.end.count,4);assert.equal(parsed.exceptions[0].occurrenceKey,'2026-03-29T09:00:00');assert.equal(parsed.exceptions[1].override.title,'Moved');
  const raw=exportICS({calendars:[parsed.calendar],events:parsed.events,exceptions:parsed.exceptions},parsed.calendar.id,{clock:()=>new Date(NOW)});
  assert(raw.includes('RRULE:FREQ=WEEKLY'));assert(raw.split('\r\n').every(x=>Buffer.byteLength(x)<=75));assert(raw.includes('\r\n '));
  const reopened=parseICS(raw,{zone:'UTC'});assert.deepEqual(reopened.events.map(e=>e.timing),parsed.events.map(e=>e.timing));
  assert.deepEqual(reopened.events[0].recurrence,parsed.events[0].recurrence);
  assert.deepEqual(reopened.exceptions.map(x=>[x.kind,x.occurrenceKey,x.override?.timing]),parsed.exceptions.map(x=>[x.kind,x.occurrenceKey,x.override?.timing]));
  assert.equal(reopened.events[1].title,parsed.events[1].title);
});
test('ICS malformed, unsupported recurrence, unknown zones, clock gap and zero duration rejected',()=>{
  const bad=[
    'BEGIN:VCALENDAR\r\nVERSION:2.0',
    ics(event('x','DTSTART;VALUE=DATE:20260230')),
    ics(event('x','DTSTART:20261227T100000Z')),
    ics(event('x','DTSTART;TZID=No/Such_Zone:20261227T100000','DTEND:20261227T110000Z')),
    ics(event('x','DTSTART;TZID=Europe/London:20260329T013000','DTEND;TZID=Europe/London:20260329T023000')),
    ics(event('x','DTSTART;VALUE=DATE:20261227','RRULE:FREQ=HOURLY')),
    ics(event('x','DTSTART;VALUE=DATE:20261227','RDATE;VALUE=DATE:20261228')),
    ics(event('x','DTSTART;VALUE=DATE:20261227'),event('x','DTSTART;VALUE=DATE:20261228')),
    ics(event('x','RECURRENCE-ID;VALUE=DATE:20261227','DTSTART;VALUE=DATE:20261228'))
  ];for(const raw of bad)assert.throws(()=>parseICS(raw,{zone:'UTC'}));
});
test('ICS append is atomic, duplicate and stale previews are refused, recovery retains prior snapshot',async()=>{
  const {repo,double}=await fixture();
  const c=await repo.save('calendars',makeCalendar({name:'Existing',color:'#7AA9EF'}));
  const before=await repo.snapshot(),parsed=parseICS(simple,{zone:'UTC'});
  const preview={...parsed,expectedRevision:before.revision};
  double.failNext('meta','put');await assert.rejects(repo.importCalendar(preview),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),before);assert.equal(await repo.readRecovery(),null);
  await repo.importCalendar(preview);
  const saved=await repo.snapshot();assert.equal(saved.data.calendars.length,2);assert.equal(saved.data.events.length,1);
  assert.deepEqual((await repo.readRecovery()).data,before.data);assert.equal((await repo.get('calendars',c.id)).revision,c.revision);
  await assert.rejects(repo.importCalendar(preview),{code:'conflict'});
  await assert.rejects(repo.importCalendar({...parseICS(simple),expectedRevision:saved.revision}),{code:'duplicate-import'});
  await repo.restore(await repo.previewRecovery());assert.equal((await repo.snapshot()).data.events.length,0);
  repo.close();
});
test('reminder model respects all-day local 09:00, timed zone, offset, editor preservation and grace',()=>{
  const reminder=newReminder(15),c=newId(),e=makeEvent({calendarId:c,title:'Private',timing:allDayTiming(TODAY,TOMORROW),reminders:[reminder]});
  const due=dueReminders([e],NOW-15*60000,'Europe/London');assert.equal(due.length,1);
  assert.equal(dueReminders([e],NOW-10*60000,'Europe/London').length,0);
  assert.equal(dueReminders([e],NOW-15*60000-3600000,'Europe/London').length,0);
  const timed=makeEvent({calendarId:c,title:'Timed',timing:timedTiming({timeZone:'Asia/Shanghai',startLocal:TODAY+'T17:15',endLocal:TODAY+'T18:15'}),reminders:[reminder]});
  assert.equal(dueReminders([timed],NOW,'Europe/London').length,1);
  assert.deepEqual(eventDraftFromForm(eventToForm(e),e).reminders,[reminder]);
});
test('reminder claims serialize across tabs, are opt-out aware, and fail closed on malformed data',async()=>{
  const {storage,locks,map}=memory(),a=reminderStores({storage,locks}),b=reminderStores({storage,locks});
  const item={key:'event|reminder|time',at:NOW};
  const [first,second]=await Promise.all([a.claim([item],NOW),b.claim([item],NOW)]);
  assert.equal(first.items.length+second.items.length,1);
  await a.change({enabled:false});assert.equal((await b.claim([{key:'next',at:NOW}],NOW)).items.length,0);
  await a.change({enabled:true,defaultMinutes:15});assert.equal(b.read().value.defaultMinutes,15);
  map.set(a.key,'invalid');assert(!a.read().ok);assert(!(await a.change({enabled:false})).ok);
  const unsafe=reminderStores({storage,locks:null});assert(!(await unsafe.claim([item],NOW)).ok);
});
test('reminders project recurring overrides and skip cancelled occurrences without querying sibling stores',async()=>{
  const {repo}=await fixture(),c=await repo.save('calendars',makeCalendar({name:'Test',color:'#7AA9EF'}));
  const series=await repo.save('events',makeEvent({calendarId:c.id,title:'Recurring',timing:allDayTiming(TODAY,TOMORROW),recurrence:recurrenceRule({frequency:'daily',end:{kind:'count',count:3}}),reminders:[]}));
  const reminder=newReminder(0);
  await repo.saveOccurrence(series.id,TODAY,{override:{title:'Moved reminder',description:'',location:'',timing:allDayTiming(TODAY,TOMORROW),reminders:[reminder]},expectedSeriesRevision:series.revision});
  await repo.saveOccurrence(series.id,TOMORROW,{cancel:true,expectedSeriesRevision:series.revision});
  const result=await readReminderRange(repo,reminderWindow(NOW,'UTC'),'UTC');
  assert.equal(result.events.length,1);assert.equal(dueReminders(result.events,NOW,'UTC')[0].event.title,'Moved reminder');
  const {doc,win,nodes}=createDOMDouble(REMINDER_IDS),f=memory(),stores=reminderStores(f),alerts=[];
  const controller=createReminders({doc,win,stores,getRepository:()=>repo,clock:()=>NOW,getZone:()=> 'UTC',notify:x=>alerts.push(x)});
  await controller.tick();assert.equal(nodes['reminder-items'].children.length,1);assert.equal(alerts.length,1);
  nodes['reminder-dismiss'].click();await controller.tick();assert(nodes['reminder-alerts'].hidden);assert.equal(alerts.length,1);
  repo.close();
});
test('agenda widget uses bounded private counts and INF-7 emits exact opted-in metadata only',async()=>{
  const {repo}=await fixture(),f=memory(),c=await repo.save('calendars',makeCalendar({name:'SECRET CALENDAR',color:'#7AA9EF'}));
  await repo.save('events',makeEvent({calendarId:c.id,title:'SECRET TITLE',location:'SECRET LOCATION',timing:allDayTiming(TODAY,TOMORROW)}));
  let time=NOW,hidden=[],hints=0;
  const a=createIntegrations({...f,getRepository:()=>repo,getHiddenIds:()=>hidden,getZone:()=> 'UTC',clock:()=>time,onWidget:()=>hints++});
  await a.refresh();assert(!f.map.has(widgetKey('calendar','agenda')));assert(!f.map.has(RECOVERY_KEY));
  assert((await a.setWidget(true)).ok);
  let snapshot=readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:true,now:time});
  assert(snapshot.ok);assert.equal(snapshot.value.content.headline.value,'1');assert(!JSON.stringify(snapshot.value).includes('SECRET'));
  assert(!readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:false,now:time}).ok);
  hidden=[c.id];time+=1000;await a.refresh();snapshot=readWidget(f.storage,'calendar','agenda',{enabled:true,allowPrivate:true,now:time});assert.equal(snapshot.value.content.headline.value,'0');
  assert((await a.setRecovery(true)).ok);assert.equal(f.map.get(RECOVERY_PREF),'yes');
  const report=JSON.parse(f.map.get(RECOVERY_KEY));assert(validRecoveryReport(report,time));assert.equal(report.sync,'local');assert.equal(report.recovery,'none');assert.equal(report.exportRequestedAt,null);
  await a.noteExport();assert.equal(JSON.parse(f.map.get(RECOVERY_KEY)).exportRequestedAt,new Date(time).toISOString());assert(f.map.has(EXPORT_KEY));
  assert(!JSON.stringify(report).includes('SECRET'));
  await Promise.all([a.refresh(),a.setWidget(false),a.setRecovery(false)]);
  assert(!f.map.has(widgetKey('calendar','agenda')));assert(!f.map.has(RECOVERY_KEY));assert(hints>0);
  repo.close();
});
test('backup UI preview/cancel/confirm, export requests, JSON restore and recovery',async()=>{
  const {repo}=await fixture(),{doc,win,nodes:n}=createDOMDouble(BACKUP_IDS),exports=[],mutations=[];
  const controller=createBackupControls({doc,win,getRepository:()=>repo,saveFile:(_d,_w,name,text)=>exports.push([name,text]),onMutation:m=>mutations.push(m),onExport:()=>{}});
  await controller.refresh();
  n['ics-file'].files=[{size:simple.length,text:async()=>simple}];n['ics-name'].value='Imported';
  n['ics-preview'].click();await waitFor(()=>!n['data-preview'].hidden&&!n['data-confirm'].disabled);assert.equal((await repo.snapshot()).data.events.length,0);
  n['data-cancel'].click();assert(n['data-preview'].hidden);assert.equal((await repo.snapshot()).data.events.length,0);
  n['ics-preview'].click();await waitFor(()=>!n['data-confirm'].disabled);n['data-confirm'].click();
  await waitFor(()=>mutations.length===1&&!n['backup-export'].disabled);assert.equal((await repo.snapshot()).data.events.length,1);
  n['backup-export'].click();await waitFor(()=>exports.length===1&&!n['backup-export'].disabled);
  assert(exports[0][0].endsWith('.json'));n['ics-export'].click();await waitFor(()=>exports.length===2&&!n['backup-export'].disabled);
  assert(exports[1][1].startsWith('BEGIN:VCALENDAR'));
  n['recovery-preview'].click();await waitFor(()=>!n['data-confirm'].disabled);n['data-confirm'].click();
  await waitFor(()=>mutations.length===2&&!n['backup-export'].disabled);assert.equal((await repo.snapshot()).data.events.length,0);
  n['backup-file'].files=[{size:exports[0][1].length,text:async()=>exports[0][1]}];n['backup-preview'].click();
  await waitFor(()=>!n['data-confirm'].disabled);n['data-confirm'].click();await waitFor(()=>mutations.length===3&&!n['backup-export'].disabled);
  assert.equal((await repo.snapshot()).data.events.length,1);repo.close();
});
