import test from 'node:test';
import assert from 'node:assert/strict';
import {makeEvent,makeCalendar,makeException,allDayTiming,timedTiming,recurrenceRule,validExceptionLink} from '../js/data/model.js';
import {occurrencesBetween,occurrenceInfo,expandSeries,remainingRule,truncatedRule} from '../js/data/recurrence.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {projectEvents,monthGrid,gridQuery} from '../js/calendar/month-model.js';
import {recurrenceFromForm,recurrenceToForm,repeatDefaults} from '../js/calendar/repeat-model.js';
import {readEventRange,dateRange,rangeChunks,filterEvents} from '../js/calendar/list-model.js';

const C='b0000000-0000-4000-8000-000000000001',E='b0000000-0000-4000-8000-000000000002',N='b0000000-0000-4000-8000-000000000003';
const calendar=makeCalendar({id:C,name:'Personal',color:'#7AA9EF'});
const all=(start,end,rule)=>makeEvent({id:E,calendarId:C,title:'Repeat',timing:allDayTiming(start,end),recurrence:recurrenceRule(rule)});
const timed=(start,end,rule)=>makeEvent({id:E,calendarId:C,title:'Repeat',timing:timedTiming({timeZone:'Europe/London',startLocal:start,endLocal:end}),recurrence:recurrenceRule(rule)});
const keys=(s,a,b)=>occurrencesBetween(s,a,b).map(x=>x.key);
test('daily interval, count, until and stable occurrence membership',()=>{
  const s=all('2026-12-26','2026-12-27',{frequency:'daily',interval:2,end:{kind:'count',count:4}});
  assert.deepEqual(keys(s,'2026-12-26','2027-01-10'),['2026-12-26','2026-12-28','2026-12-30','2027-01-01']);
  assert.deepEqual(keys(s,'2026-12-29','2027-01-10'),['2026-12-30','2027-01-01']);
  assert.equal(occurrenceInfo(s,'2026-12-30').ordinal,3);assert.equal(occurrenceInfo(s,'2026-12-31'),null);
  assert.equal(remainingRule(s,'2026-12-30').end.count,2);assert.equal(truncatedRule(s,'2026-12-30').end.count,2);
  assert.deepEqual(keys(all('2026-12-26','2026-12-27',{frequency:'daily',end:{kind:'until',value:'2026-12-28'}}),'2026-12-26','2027-01-01'),['2026-12-26','2026-12-27','2026-12-28']);
});
test('weekly selected weekdays with Monday anchor and interval; monthly missing dates, nth/last weekday and BYSETPOS',()=>{
  const weekly=all('2026-12-21','2026-12-22',{frequency:'weekly',interval:2,byDay:['MO','WE']});
  assert.deepEqual(keys(weekly,'2026-12-21','2027-01-10'),['2026-12-21','2026-12-23','2027-01-04','2027-01-06']);
  assert.deepEqual(keys(all('2026-01-31','2026-02-01',{frequency:'monthly'}),'2026-01-01','2026-04-30'),['2026-01-31','2026-03-31']);
  assert.deepEqual(keys(all('2026-01-05','2026-01-06',{frequency:'monthly',byDay:['1MO']}),'2026-01-01','2026-04-30'),['2026-01-05','2026-02-02','2026-03-02','2026-04-06']);
  assert.deepEqual(keys(all('2026-01-30','2026-01-31',{frequency:'monthly',byDay:['MO','TU','WE','TH','FR'],bySetPos:[-1]}),'2026-01-01','2026-03-31'),['2026-01-30','2026-02-27','2026-03-31']);
  assert.deepEqual(keys(all('2026-01-26','2026-01-27',{frequency:'monthly',byDay:['-1MO']}),'2026-01-01','2026-03-31'),['2026-01-26','2026-02-23','2026-03-30']);
});
test('yearly leap-day birthday skips invalid years; fixed day, ordinal yearly and negative monthday',()=>{
  const s=all('2024-02-29','2024-03-01',{frequency:'yearly'});
  assert.deepEqual(keys(s,'2024-01-01','2032-12-31'),['2024-02-29','2028-02-29','2032-02-29']);
  assert.deepEqual(keys(all('2026-12-25','2026-12-26',{frequency:'yearly'}),'2027-01-01','2028-12-31'),['2027-12-25','2028-12-25']);
  assert.deepEqual(keys(all('2026-01-05','2026-01-06',{frequency:'yearly',byDay:['1MO']}),'2026-01-01','2028-12-31'),['2026-01-05','2027-01-04','2028-01-03']);
  assert.deepEqual(keys(all('2026-01-31','2026-02-01',{frequency:'monthly',byMonthDay:[-1]}),'2026-01-01','2026-03-31'),['2026-01-31','2026-02-28','2026-03-31']);
});
test('timed series preserve local time across DST; skipped times do not consume COUNT; folds use earlier by default',()=>{
  const s=timed('2026-03-22T09:00','2026-03-22T10:00',{frequency:'weekly',end:{kind:'count',count:3}});
  const dates=occurrencesBetween(s,'2026-03-22','2026-04-12');
  assert.deepEqual(dates.map(x=>x.timing.startInstant),['2026-03-22T09:00:00.000Z','2026-03-29T08:00:00.000Z','2026-04-05T08:00:00.000Z']);
  const gap=timed('2026-03-28T01:30','2026-03-28T02:30',{frequency:'daily',end:{kind:'count',count:3}});
  assert.deepEqual(keys(gap,'2026-03-28','2026-04-02'),['2026-03-28T01:30:00','2026-03-30T01:30:00','2026-03-31T01:30:00']);
  const fold=timed('2026-10-24T01:30','2026-10-24T02:30',{frequency:'daily'});
  assert.equal(occurrenceInfo(fold,'2026-10-25T01:30:00').timing.startInstant,'2026-10-25T00:30:00.000Z');
});
test('moved overrides enter unrelated windows, cancellations suppress originals, multi-day spans overlap',()=>{
  const s=all('2026-01-01','2026-01-04',{frequency:'monthly'});
  const cancel=makeException({seriesId:E,occurrenceKey:'2026-12-01',kind:'cancel'});
  const moved=makeException({seriesId:E,occurrenceKey:'2026-06-01',kind:'override',override:{title:'Moved',location:'',description:'',timing:allDayTiming('2026-12-25','2026-12-28'),reminders:[]}});
  assert(validExceptionLink(moved,s));assert(!validExceptionLink({...moved,occurrenceKey:'2026-06-02'},s));
  const p=projectEvents([s],[calendar],monthGrid('2026-12-26'),'Europe/London',[cancel,moved]).events;
  assert(!p.some(e=>e.occurrenceKey==='2026-12-01'));
  assert(p.some(e=>e.id===E+'|2026-06-01'&&e.startDate==='2026-12-25'&&e.lastDate==='2026-12-27'));
  assert(p.some(e=>e.occurrenceKey==='2027-01-01'));
});
test('repeat form supports yearly templates, weekly selection, custom preservation and inclusive timed end',()=>{
  const t=allDayTiming('2026-12-26','2026-12-27');
  assert.equal(recurrenceFromForm({...repeatDefaults(),repeatFrequency:'birthday'},t).frequency,'yearly');
  assert.deepEqual(recurrenceFromForm({...repeatDefaults(),repeatFrequency:'weekly',repeatDays:['MO','SA']},t).byDay,['MO','SA']);
  const r=recurrenceRule({frequency:'monthly',byMonthDay:[-1]});
  const form=recurrenceToForm(r,t);assert.equal(form.repeatFrequency,'custom');assert.deepEqual(recurrenceFromForm(form,t,r,t),r);
  const z=timedTiming({timeZone:'Europe/London',startLocal:'2026-07-01T09:00',endLocal:'2026-07-01T10:00'});
  assert.equal(recurrenceFromForm({...repeatDefaults(),repeatFrequency:'daily',repeatEnd:'until',repeatUntil:'2026-07-02'},z).end.value,'2026-07-02T22:59:59.999Z');
});
async function fixture(){
  const double=createIndexedDBDouble(),repo=await openCalendarRepository({indexedDB:double.indexedDB,keyRange:double.keyRange});
  await repo.save('calendars',calendar);return {repo,double};
}
test('repository includes older recurring masters, occurrence updates are revision-checked, split and deletion atomic',async()=>{
  const {repo,double}=await fixture();
  const series=await repo.save('events',all('2026-12-01','2026-12-02',{frequency:'daily',end:{kind:'count',count:8}}));
  await assert.rejects(repo.saveOccurrence(E,'2026-12-10',{cancel:true,expectedSeriesRevision:series.revision}),{code:'missing-occurrence'});
  const context=await repo.getSeriesContext(E,'2026-12-03');
  const x=await repo.saveOccurrence(E,'2026-12-03',{cancel:true,expectedSeriesRevision:series.revision,expectedExceptionRevision:null});
  await assert.rejects(repo.saveOccurrence(E,'2026-12-03',{cancel:true,expectedSeriesRevision:series.revision,expectedExceptionRevision:null}),{code:'conflict'});
  await repo.saveOccurrence(E,'2026-12-08',{override:{title:'Moved',description:'',location:'London',timing:allDayTiming('2027-02-02','2027-02-03'),reminders:[]},expectedSeriesRevision:series.revision});
  const bounds=gridQuery(monthGrid('2027-02-01')),window=await repo.queryDateWindow(bounds);
  assert(window.events.some(e=>e.id===E));assert(projectEvents(window.events,window.calendars,monthGrid('2027-02-01'),'UTC',window.exceptions).events.some(e=>e.title==='Moved'));
  const ctx=await repo.getSeriesContext(E,'2026-12-05');
  const next=makeEvent({id:N,calendarId:C,title:'New series',timing:allDayTiming('2026-12-05','2026-12-06'),recurrence:remainingRule(series,'2026-12-05',ctx.info)});
  await assert.rejects(repo.changeSeries(E,'2026-12-05',{action:'split',draft:next,expectedSeriesRevision:series.revision,expectedDataRevision:context.dataRevision}),{code:'conflict'});
  const before=await repo.snapshot();
  const incompatible={...next,recurrence:recurrenceRule({frequency:'weekly'})};
  await assert.rejects(repo.changeSeries(E,'2026-12-05',{action:'split',draft:incompatible,expectedSeriesRevision:series.revision,expectedDataRevision:ctx.dataRevision}),{code:'series-has-exceptions'});
  assert.deepEqual(await repo.snapshot(),before);
  double.failNext('meta','put');
  await assert.rejects(repo.changeSeries(E,'2026-12-05',{action:'split',draft:next,expectedSeriesRevision:series.revision,expectedDataRevision:ctx.dataRevision}),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),before);
  const result=await repo.changeSeries(E,'2026-12-05',{action:'split',draft:next,expectedSeriesRevision:series.revision,expectedDataRevision:ctx.dataRevision});
  assert.equal(result.record.id,N);assert.equal((await repo.get('events',E)).recurrence.end.count,4);
  const after=await repo.snapshot();assert.equal(after.data.exceptions.find(e=>e.occurrenceKey==='2026-12-08').seriesId,N);assert.equal(after.data.exceptions.find(e=>e.id===x.id).seriesId,E);
  const nextCtx=await repo.getSeriesContext(N,'2026-12-06');
  await repo.changeSeries(N,'2026-12-06',{action:'delete-following',expectedSeriesRevision:nextCtx.series.revision,expectedDataRevision:nextCtx.dataRevision});
  assert.equal((await repo.get('events',N)).recurrence.end.count,1);
  assert.equal((await repo.snapshot()).data.exceptions.length,1);
  const oldCtx=await repo.getSeriesContext(E,'2026-12-01');
  await repo.changeSeries(E,'2026-12-01',{action:'delete-series',expectedSeriesRevision:oldCtx.series.revision,expectedDataRevision:oldCtx.dataRevision});
  assert.equal(await repo.get('events',E),null);assert.equal((await repo.snapshot()).data.exceptions.length,0);repo.close();
});
test('Agenda and Search chunking deduplicates multi-day records and filters recurring/location/hidden calendars',async()=>{
  const {repo}=await fixture();
  await repo.save('events',makeEvent({id:E,calendarId:C,title:'Café appointment',description:'New client',location:'Brighton',timing:allDayTiming('2026-01-01','2026-03-05')}));
  await repo.save('events',makeEvent({id:N,calendarId:C,title:'Meeting',timing:allDayTiming('2026-01-05','2026-01-06'),recurrence:recurrenceRule({frequency:'monthly'})}));
  const range=dateRange('2026-01-01','2026-12-31');assert.equal(rangeChunks(range).length,6);
  const {events}=await readEventRange(repo,range,'Europe/London');assert.equal(events.length,13);
  assert.equal(filterEvents(events,{query:'cafe brighton'},range.startDate).length,1);
  assert.equal(filterEvents(events,{type:'recurring'},range.startDate).length,12);
  assert.equal(filterEvents(events,{hiddenIds:[C]},range.startDate).length,0);
  assert.equal(filterEvents(events,{hiddenIds:[C],includeHidden:true,query:'client'},range.startDate).length,1);
  assert.throws(()=>dateRange('2026-01-01','2027-02-01'));repo.close();
});
