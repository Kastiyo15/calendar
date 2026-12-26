import test from 'node:test';
import assert from 'node:assert/strict';
import { openCalendarRepository,openDatabase,DB_NAME,DB_VERSION } from '../js/data/storage.js';
import { makeCalendar,makeEvent,makeException,allDayTiming,timedTiming,recurrenceRule } from '../js/data/model.js';
import { createIndexedDBDouble } from './support/idb-double.js';

const C='b0000000-0000-4000-8000-000000000001',C2='b0000000-0000-4000-8000-000000000002',E='b0000000-0000-4000-8000-000000000003',E2='b0000000-0000-4000-8000-000000000004',X='b0000000-0000-4000-8000-000000000005',X2='b0000000-0000-4000-8000-000000000006';
const now=()=>new Date('2026-12-26T12:00:00.000Z');
const calendar=(id=C)=>makeCalendar({id,name:'Test calendar',color:'#6E91D2'});
const event=(id=E,calendarId=C)=>makeEvent({id,calendarId,title:'Test event',timing:allDayTiming('2026-12-26','2026-12-27')});
const series=()=>({...event(),recurrence:recurrenceRule({frequency:'daily'})});
const exception=(id=X)=>makeException({id,seriesId:E,occurrenceKey:'2026-12-27',kind:'cancel'});
async function fixture(){
  const double=createIndexedDBDouble(),options={indexedDB:double.indexedDB,keyRange:double.keyRange,clock:now};
  return {double,options,repo:await openCalendarRepository(options)};
}
test('IDB double: blank v1 schema, individual record CRUD, reopen persistence and indices',async()=>{
  const {repo,double,options}=await fixture();
  assert.equal(DB_NAME,'myspace-app-calendar');assert.equal(DB_VERSION,1);
  assert.deepEqual(await repo.snapshot(),{revision:0,data:{calendars:[],events:[],exceptions:[]}});
  const db=double.inspect(DB_NAME);
  assert.deepEqual([...db.stores.keys()],['calendars','events','exceptions','meta','recovery']);
  assert.equal(db.stores.get('exceptions').indexes.get('seriesOccurrence').unique,true);
  const c=await repo.save('calendars',calendar());
  const e=await repo.save('events',event());
  assert.equal(c.revision,1);assert.equal(e.revision,2);
  assert.equal(db.stores.get('events').data.size,1);
  repo.close();
  const reopened=await openCalendarRepository(options);
  assert.deepEqual(await reopened.get('events',E),e);
  const updated=await reopened.save('events',{...event(),title:'Edited'},{expectedRevision:e.revision});
  assert.equal(updated.revision,3);assert.equal(updated.id,E);assert.equal(updated.createdAt,e.createdAt);
  assert.equal(await reopened.remove('events',E,{expectedRevision:updated.revision}),4);
  assert.equal(await reopened.get('events',E),null);
  assert.equal(await reopened.remove('calendars',C,{expectedRevision:c.revision}),5);
  reopened.close();
});
test('IDB double: missing records, stale edits in two connections, and revision-bound pagination',async()=>{
  const {repo,options}=await fixture(),other=await openCalendarRepository(options);
  await assert.rejects(repo.save('events',event()),{code:'missing-calendar'});
  const a=await repo.save('calendars',calendar());
  const c2=await other.save('calendars',calendar(C2));
  await assert.rejects(repo.save('calendars',calendar()),{code:'conflict'});
  const outcomes=await Promise.allSettled([
    repo.save('calendars',{...calendar(),name:'Edit A'},{expectedRevision:a.revision}),
    other.save('calendars',{...calendar(),name:'Edit B'},{expectedRevision:a.revision})
  ]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.find(r=>r.status==='rejected').reason.code,'conflict');
  const first=await repo.page('calendars',{limit:1});
  assert.equal(first.records[0].id,C);assert.equal(first.nextAfter,C);
  const second=await repo.page('calendars',{limit:1,afterId:C,expectedRevision:first.revision});
  assert.equal(second.records[0].id,C2);assert.equal(second.nextAfter,null);
  await other.save('calendars',{...calendar(C2),name:'Changed'},{expectedRevision:c2.revision});
  await assert.rejects(repo.page('calendars',{afterId:C,expectedRevision:first.revision}),{code:'conflict'});
  await assert.rejects(repo.page('calendars',{afterId:C}),{code:'invalid-revision'});
  other.close();repo.close();
});
test('IDB double: calendar/series references, duplicate occurrence keys, and immutable exception anchor',async()=>{
  const {repo}=await fixture();
  const c=await repo.save('calendars',calendar());
  const e=await repo.save('events',series());
  const x=await repo.save('exceptions',exception());
  await assert.rejects(repo.save('exceptions',exception(X2)),{code:'conflict'});
  await assert.rejects(repo.save('exceptions',{...exception(),occurrenceKey:'2026-12-28'},{expectedRevision:x.revision}),{code:'immutable-occurrence'});
  await assert.rejects(repo.save('events',{...series(),recurrence:null},{expectedRevision:e.revision}),{code:'series-has-exceptions'});
  await assert.rejects(repo.remove('calendars',C,{expectedRevision:c.revision}),{code:'referenced'});
  await assert.rejects(repo.remove('events',E,{expectedRevision:e.revision}),{code:'referenced'});
  await repo.remove('exceptions',X,{expectedRevision:x.revision});
  await repo.remove('events',E,{expectedRevision:e.revision});
  await repo.remove('calendars',C,{expectedRevision:c.revision});
  assert.equal((await repo.snapshot()).data.calendars.length,0);
});
test('IDB double: failed writes abort atomically and preserve record/revision',async()=>{
  const {repo,double}=await fixture();
  await repo.save('calendars',calendar());
  const e=await repo.save('events',event());
  const before=await repo.snapshot();
  double.failNext('meta','put');
  await assert.rejects(repo.save('events',{...event(),title:'Failed edit'},{expectedRevision:e.revision}),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),before);
  double.failNext('events','delete');
  await assert.rejects(repo.remove('events',E,{expectedRevision:e.revision}),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),before);
});
test('IDB double: malformed or newer data is refused, never silently repaired',async()=>{
  const {repo,double,options}=await fixture();
  const c=await repo.save('calendars',calendar());
  const records=double.inspect(DB_NAME).stores.get('calendars').data;
  const corrupt={...c,schemaVersion:99};records.set(C,corrupt);
  await assert.rejects(repo.get('calendars',C),{code:'unreadable-data'});
  await assert.rejects(repo.save('calendars',calendar(),{expectedRevision:c.revision}),{code:'unreadable-data'});
  await assert.rejects(repo.snapshot(),{code:'unreadable-data'});
  assert.deepEqual(records.get(C),corrupt);
  repo.close();double.setVersion(DB_NAME,2);
  await assert.rejects(openCalendarRepository(options),{code:'unsupported-version'});
  assert.deepEqual(records.get(C),corrupt);
});
test('IDB double: unreadable metadata, missing IDB, blocked open and unsupported layout are surfaced',async()=>{
  await assert.rejects(openDatabase({indexedDB:null}),{code:'storage-unavailable'});
  const double=createIndexedDBDouble();
  double.blockNextOpen();
  await assert.rejects(openDatabase({indexedDB:double.indexedDB}),{code:'blocked'});
  const {repo,options,double:db}=await fixture();
  repo.close();db.inspect(DB_NAME).stores.get('meta').data.set('state',{id:'state',schemaVersion:9,revision:1});
  await assert.rejects(openCalendarRepository(options),{code:'unreadable-data'});
  db.inspect(DB_NAME).stores.delete('events');
  await assert.rejects(openCalendarRepository(options),{code:'unsupported-version'});
});
test('IDB double: backup envelope, invalid import, stale preview, atomic restore and recovery',async()=>{
  const {repo,double}=await fixture();
  const c=await repo.save('calendars',calendar());
  const e=await repo.save('events',{...event(),timing:timedTiming({timeZone:'Europe/London',startLocal:'2026-12-28T09:00',endLocal:'2026-12-28T10:00'})});
  const raw=await repo.exportBackup(),envelope=JSON.parse(raw);
  assert.equal(envelope.appId,'calendar');assert.equal(envelope.schemaVersion,1);
  assert.deepEqual(Object.keys(envelope.data),['calendars','events','exceptions']);
  assert(!raw.includes('preferences'));assert(!raw.includes('credentials'));
  await assert.rejects(repo.previewRestore(raw.replace('"calendar"','"stubs"')),{code:'invalid-backup'});
  await assert.rejects(repo.previewRestore('not-json'),{code:'invalid-backup'});
  await assert.rejects(repo.previewRestore(JSON.stringify({...envelope,data:{...envelope.data,events:[{...e,timing:{...e.timing,startInstant:'2026-12-28T08:00:00.000Z'}}]}})),{code:'invalid-backup'});
  const stale=await repo.previewRestore(raw);
  const updated=await repo.save('events',{...event(),title:'Current edit'},{expectedRevision:e.revision});
  await assert.rejects(repo.restore(stale),{code:'conflict'});
  const current=await repo.snapshot(),preview=await repo.previewRestore(raw);
  assert.equal(await repo.readRecovery(),null);
  double.failNext('events','put');
  await assert.rejects(repo.restore(preview),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),current);
  assert.equal(await repo.readRecovery(),null);
  const revision=await repo.restore(preview);
  assert.equal(revision,current.revision+1);
  const restored=await repo.snapshot();
  assert.equal(restored.data.events[0].title,e.title);
  assert.equal(restored.data.events[0].id,e.id);
  assert.equal(restored.data.events[0].revision,revision);
  assert.equal(restored.data.calendars[0].revision,revision);
  const recovery=await repo.readRecovery();
  assert.deepEqual(recovery.data,current.data);
  await assert.rejects(repo.save('events',event(),{expectedRevision:updated.revision}),{code:'conflict'});
  const recoveryPreview=await repo.previewRecovery();
  await repo.restore(recoveryPreview);
  assert.equal((await repo.get('events',E)).title,'Current edit');
  assert.equal((await repo.readRecovery()).data.events[0].title,e.title);
});
test('IDB double: backup restore refuses unreadable existing recovery snapshot',async()=>{
  const {repo,double}=await fixture();
  await repo.save('calendars',calendar());
  const preview=await repo.previewRestore(await repo.exportBackup());
  const bad={id:'latest',schemaVersion:2};
  const records=double.inspect(DB_NAME).stores.get('recovery').data;records.set('latest',bad);
  const before=await repo.snapshot();
  await assert.rejects(repo.restore(preview),{code:'unreadable-recovery'});
  assert.deepEqual(await repo.snapshot(),before);assert.deepEqual(records.get('latest'),bad);
});

test('IDB double: indexed date-window returns only overlapping candidates, no schema upgrade',async()=>{
  const {repo}=await fixture();
  await repo.save('calendars',calendar());
  const id=n=>'c0000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const add=(n,timing)=>repo.save('events',makeEvent({id:id(n),calendarId:C,title:'Window '+n,timing}));
  await add(1,allDayTiming('2026-11-20','2026-11-30')); // touches start, excluded
  await add(2,allDayTiming('2026-11-20','2026-12-02')); // long overlap
  await add(3,allDayTiming('2027-01-03','2027-01-04')); // last displayed date
  await add(4,allDayTiming('2027-01-04','2027-01-06')); // touches end, excluded
  await add(5,timedTiming({timeZone:'UTC',startLocal:'2026-11-27T23:00',endLocal:'2026-11-28T00:00'}));
  await add(6,timedTiming({timeZone:'UTC',startLocal:'2026-11-27T23:00',endLocal:'2026-11-28T01:00'})); // conservative envelope
  await add(7,timedTiming({timeZone:'UTC',startLocal:'2027-01-06T00:00',endLocal:'2027-01-06T01:00'}));
  await add(8,timedTiming({timeZone:'UTC',startLocal:'2026-12-01T10:00',endLocal:'2026-12-01T11:00'}));
  const bounds={startDate:'2026-11-30',endDateExclusive:'2027-01-04',startInstant:'2026-11-28T00:00:00.000Z',endInstant:'2027-01-06T00:00:00.000Z'};
  const result=await repo.queryDateWindow(bounds);
  assert.deepEqual(result.events.map(e=>e.id).sort(),[id(2),id(3),id(6),id(8)]);
  assert.equal(result.calendars[0].id,C);assert.equal(result.revision,9);
  assert.equal(DB_VERSION,1);
  await assert.rejects(repo.queryDateWindow({...bounds,endDateExclusive:'2027-05-04'}),{code:'invalid-window'});
  await assert.rejects(repo.queryDateWindow({...bounds,endInstant:bounds.startInstant}),{code:'invalid-window'});
});
