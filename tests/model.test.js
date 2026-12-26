import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeCalendar,makeEvent,makeException,allDayTiming,timedTiming,recurrenceRule,validTiming,validDraft,
  validRecord,validSnapshot,recordFromDraft,validExceptionLink,validReminders,newId,validId
} from '../js/data/model.js';
const C='a0000000-0000-4000-8000-000000000001',E='a0000000-0000-4000-8000-000000000002',X='a0000000-0000-4000-8000-000000000003';
const now='2026-12-26T12:00:00.000Z';
const calendar=()=>makeCalendar({id:C,name:'Synthetic calendar',color:'#6E91D2'});
const event=timing=>makeEvent({id:E,calendarId:C,title:'Synthetic event',timing});
const record=(name,draft)=>recordFromDraft(name,draft,null,1,now);

test('all-day dates are civil and end exclusive; invalid or reversed ranges rejected',()=>{
  const t=allDayTiming('2026-03-28','2026-03-30');
  assert.deepEqual(t,{kind:'all-day',startDate:'2026-03-28',endDateExclusive:'2026-03-30'});
  assert(validDraft('events',event(t)));
  assert.throws(()=>allDayTiming('2026-03-28','2026-03-28'),{code:'invalid-range'});
  assert.throws(()=>allDayTiming('2026-03-29','2026-03-28'),{code:'invalid-range'});
  assert.throws(()=>allDayTiming('2026-02-29','2026-03-02'));
});
test('timed records validate actual UTC interval, wall times and fold choices',()=>{
  const t=timedTiming({timeZone:'Europe/London',startLocal:'2026-10-25T01:30',endLocal:'2026-10-25T01:30',startDisambiguation:'earlier',endDisambiguation:'later'});
  assert.equal(t.startInstant,'2026-10-25T00:30:00.000Z');assert.equal(t.endInstant,'2026-10-25T01:30:00.000Z');
  assert(validTiming(t,{verifyZone:true}));
  assert(!validTiming({...t,startInstant:'2026-10-25T00:00:00.000Z'},{verifyZone:true}));
  assert.throws(()=>timedTiming({timeZone:'UTC',startLocal:'2026-01-02T12:00',endLocal:'2026-01-02T11:59'}),{code:'invalid-range'});
  assert.throws(()=>timedTiming({timeZone:'Europe/London',startLocal:'2026-03-29T01:30',endLocal:'2026-03-29T02:30'}),{code:'nonexistent-local-time'});
});
test('strict schema, stable identifiers, record revision and explicit external identifiers',()=>{
  assert(validId(newId()));assert(!validId('fake'));
  assert(validDraft('calendars',calendar()));
  assert(!validDraft('calendars',{...calendar(),token:'private'}));
  assert(!validDraft('__proto__',{}));
  assert.throws(()=>makeCalendar({name:' ',color:'#123456'}));
  assert.throws(()=>makeCalendar({name:'Calendar',color:'blue'}));
  const a=record('calendars',calendar());
  const b=recordFromDraft('calendars',{...calendar(),name:'Updated'},a,2,'2026-12-25T12:00:00.000Z');
  assert.equal(b.id,a.id);assert.equal(b.createdAt,a.createdAt);assert.equal(b.updatedAt,a.updatedAt);assert.equal(b.revision,2);
  assert(!validRecord('calendars',{...a,schemaVersion:2}));assert(!validRecord('calendars',{...a,revision:0}));
  assert(validDraft('calendars',{...calendar(),external:{source:'test',sourceId:'test-123'}}));
  assert(!validDraft('calendars',{...calendar(),external:{source:'test',sourceId:'test-123',credential:'secret'}}));
});
test('recurrence-compatible records and exception keys preserve original slot',()=>{
  const t=allDayTiming('2026-12-26','2026-12-27');
  const e={...event(t),recurrence:recurrenceRule({frequency:'monthly',byDay:['1MO'],end:{kind:'count',count:12}})};
  assert(validDraft('events',e));
  assert(!validDraft('events',{...e,recurrence:{...e.recurrence,frequency:'weekly'}}));
  assert(!validDraft('events',{...e,recurrence:{...e.recurrence,interval:0}}));
  assert(!validDraft('events',{...e,recurrence:{...e.recurrence,end:{kind:'until',value:'2026-12-25'}}}));
  const exception=makeException({id:X,seriesId:E,occurrenceKey:'2027-01-04',kind:'cancel'});
  assert(validExceptionLink(exception,e));assert(!validExceptionLink(exception,{...e,recurrence:null}));
  assert(!validExceptionLink({...exception,occurrenceKey:'2027-01-04T09:00:00'},e));
  const override=makeException({id:X,seriesId:E,occurrenceKey:'2027-01-04',kind:'override',override:{title:'Moved',description:'',location:'',timing:allDayTiming('2027-01-05','2027-01-06'),reminders:[]}});
  assert(validExceptionLink(override,e));assert.equal(override.occurrenceKey,'2027-01-04');
  assert(!validReminders([{id:X,minutesBefore:-1}]));assert(!validReminders([{id:X,minutesBefore:30},{id:X,minutesBefore:5}]));
});
test('backup snapshots reject duplicate IDs, dangling references, duplicate occurrence keys and unknown fields',()=>{
  const c=record('calendars',calendar()),e=record('events',{...event(allDayTiming('2026-12-26','2026-12-27')),recurrence:recurrenceRule({frequency:'daily'})});
  const x=record('exceptions',makeException({id:X,seriesId:E,occurrenceKey:'2026-12-27',kind:'cancel'}));
  const data={calendars:[c],events:[e],exceptions:[x]};
  assert(validSnapshot(data,{verifyZone:true}));
  assert(!validSnapshot({...data,calendars:[]}));
  assert(!validSnapshot({...data,events:[e,e]}));
  assert(!validSnapshot({...data,exceptions:[x,{...x,id:C}]}));
  assert(!validSnapshot({...data,settings:{}}));
  assert(!validSnapshot({...data,events:[{...e,token:'secret'}]}));
});
