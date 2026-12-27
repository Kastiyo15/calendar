import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeDrag,commitEventTiming} from '../js/calendar/drag-model.js';
import {createDragController,dragHandle,edgeVelocity} from '../js/calendar/drag-controller.js';
import {allDayTiming,timedTiming,makeEvent,makeCalendar,recurrenceRule} from '../js/data/model.js';
import {projectEvents,monthGrid,gridQuery} from '../js/calendar/month-model.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {createDOMDouble} from './support/dom-double.js';

const date='2026-12-27',next='2026-12-28';
const at=(date,minute)=>({date,minute});
const propose=(timing,origin,target,mode='move',surface='timed',zone='Europe/London')=>proposeDrag(timing,{origin,target,mode,surface,zone});
const timed=(startLocal,endLocal,timeZone='Europe/London')=>timedTiming({timeZone,startLocal,endLocal});
test('drag: civil date movement and independent all-day endpoints preserve exclusive end',()=>{
  const t=allDayTiming(date,'2026-12-30');
  assert.deepEqual(propose(t,at(next),at('2027-01-01'),'move','date').timing,allDayTiming('2026-12-31','2027-01-03'));
  assert.deepEqual(propose(t,at(date),at(next),'start','date').timing,allDayTiming(next,'2026-12-30'));
  assert.deepEqual(propose(t,at('2026-12-29'),at('2026-12-30'),'end','date').timing,allDayTiming(date,'2026-12-31'));
  assert.throws(()=>propose(t,at(date),at('2026-12-30'),'start','date'),{code:'invalid-range'});
  assert.throws(()=>propose(t,at(date),at(next,600)),{code:'invalid-target'});
  assert.equal(propose(t,at(date),at(date),'move','date').changed,false);
});
test('drag: timed grid snaps actual endpoint and preserves duration across midnight',()=>{
  const t=timed(date+'T22:07:30',date+'T23:22:30');
  const p=propose(t,at(date,1330),at(next,13));
  assert.equal(p.timing.startLocal,next+'T00:15:00');
  assert.equal(p.timing.endLocal,next+'T01:30:00');
  assert.equal(p.start,next);
  const r=propose(t,at(date,1402),at(date,1430),'end');
  assert.equal(r.timing.startInstant,t.startInstant);
  assert.equal(r.timing.endLocal,date+'T23:45:00');
  assert.throws(()=>propose(t,at(date,1402),at(date,1331),'end'),{code:'invalid-range'});
});
test('drag: Month dates preserve display seconds and saved zone; DST elapsed duration and ambiguous endpoints',()=>{
  const t=timed('2026-03-28T22:15:20','2026-03-29T00:15:20','UTC');
  const p=propose(t,at('2026-03-28'),at('2026-03-29'),'move','date');
  assert.equal(p.timing.timeZone,'UTC');
  assert.equal(p.timing.startInstant,'2026-03-29T21:15:20.000Z');
  assert.equal(Date.parse(p.timing.endInstant)-Date.parse(p.timing.startInstant),7200000);
  const gap=timed('2026-03-28T01:30','2026-03-28T02:30');
  assert.throws(()=>propose(gap,at('2026-03-28'),at('2026-03-29'),'move','date'),{code:'clock-gap'});
  const fold=timed('2026-10-24T01:30','2026-10-24T02:30');
  assert.throws(()=>propose(fold,at('2026-10-24'),at('2026-10-25'),'move','date'),{code:'clock-fold'});
  const zoneFold=timed('2026-10-24T01:30','2026-10-24T02:30');
  const moved=propose(zoneFold,at('2026-10-24'),at('2026-10-25'),'move','date','UTC');
  assert.equal(moved.timing.startDisambiguation,'earlier');
  assert.equal(moved.timing.startInstant,'2026-10-25T00:30:00.000Z');
  assert.throws(()=>propose(t,at(date),at(next),'end','date'),{code:'invalid-target'});
});
const C='b0000000-0000-4000-8000-000000000001',E='b0000000-0000-4000-8000-000000000002',R='b0000000-0000-4000-8000-000000000003';
async function fixture(){
  const double=createIndexedDBDouble(),repo=await openCalendarRepository({indexedDB:double.indexedDB,keyRange:double.keyRange});
  await repo.save('calendars',makeCalendar({id:C,name:'Personal',color:'#7AA9EF'}));
  const projected=async()=>{
    const grid=monthGrid(date),window=await repo.queryDateWindow(gridQuery(grid));
    return projectEvents(window.events,window.calendars,grid,'Europe/London',window.exceptions).events;
  };
  return {repo,double,projected};
}
test('drag: ordinary commit preserves content, no-op, stale write and transaction rollback',async()=>{
  const {repo,double,projected}=await fixture();
  const original=await repo.save('events',makeEvent({id:E,calendarId:C,title:'Meeting',description:'Notes',location:'London',
    timing:allDayTiming(date,next),reminders:[{id:R,minutesBefore:15}]}));
  const [e]=await projected();assert.equal(e.revision,original.revision);
  assert.equal(await commitEventTiming(repo,e,e.timing),null);
  const target=allDayTiming(next,'2026-12-29');
  double.failNext('meta','put');
  await assert.rejects(commitEventTiming(repo,e,target),{code:'quota'});
  assert.deepEqual(await repo.get('events',E),original);
  const moved=await commitEventTiming(repo,e,target);
  for(const key of ['id','calendarId','title','description','location','reminders','external','recurrence'])assert.deepEqual(moved[key],original[key]);
  assert.deepEqual(moved.timing,target);
  await assert.rejects(commitEventTiming(repo,e,allDayTiming('2026-12-29','2026-12-30')),{code:'conflict'});
  repo.close();
});
test('drag: recurring moves write one override and reject stale exception/master projections',async()=>{
  const {repo,double,projected}=await fixture();
  const series=await repo.save('events',makeEvent({id:E,calendarId:C,title:'Repeat',description:'Keep notes',location:'Home',
    timing:allDayTiming(date,next),recurrence:recurrenceRule({frequency:'daily',end:{kind:'count',count:3}}),reminders:[{id:R,minutesBefore:5}]}));
  const first=(await projected()).find(x=>x.occurrenceKey===date);
  assert.equal(first.revision,series.revision);assert.equal(first.exceptionRevision,null);
  const shifted=allDayTiming('2027-01-01','2027-01-02');
  await commitEventTiming(repo,first,shifted);
  const after=await projected(),moved=after.find(x=>x.occurrenceKey===date);
  assert.deepEqual(moved.timing,shifted);assert(moved.exceptionRevision>0);
  assert.equal(after.find(x=>x.occurrenceKey===next).startDate,next);
  const ctx=await repo.getSeriesContext(E,date);
  assert.deepEqual(ctx.series,series);assert.equal(ctx.exception.override.description,'Keep notes');
  assert.deepEqual(ctx.exception.override.reminders,series.reminders);
  await assert.rejects(commitEventTiming(repo,first,allDayTiming('2027-01-02','2027-01-03')),{code:'conflict'});
  const before=await repo.snapshot();double.failNext('meta','put');
  await assert.rejects(commitEventTiming(repo,moved,allDayTiming('2027-01-02','2027-01-03')),{code:'quota'});
  assert.deepEqual(await repo.snapshot(),before);
  await commitEventTiming(repo,moved,allDayTiming('2027-01-02','2027-01-03'));
  assert.equal((await repo.snapshot()).data.exceptions.length,1);
  repo.close();
});
const flush=()=>new Promise(r=>setTimeout(r,0));
function pointer(doc,type,props){
  const event=new Event(type,{cancelable:true});Object.assign(event,{pointerId:1,pointerType:'mouse',button:0,clientX:10,clientY:10,detail:1,...props});doc.dispatchEvent(event);return event;
}
test('drag controller: threshold, preview, valid commit, delayed Escape click, touch handle and invalid cancellation',async()=>{
  const {doc,win,nodes,make}=createDOMDouble(['preview','announce']);doc.body=make();
  const source=make('button'),target=make(),handle=dragHandle(doc,'move','drag-handle--move','Move');source.append(handle);
  const timing=allDayTiming(date,next),event={title:'Meeting',timing,color:'#7AA9EF'},commits=[],errors=[];
  let time=0;
  const controller=createDragController({doc,win,preview:nodes.preview,announce:nodes.announce,now:()=>time,onCommit:(e,t)=>commits.push(t),onError:e=>errors.push(e)});
  controller.bind(source,event,{surface:'date',zone:'UTC',geometry:{hit:x=>x>=0&&x<100?{date:x<30?date:next,node:target}:null}});
  const down=(extra={})=>source.emit('pointerdown',{pointerId:1,pointerType:'mouse',button:0,clientX:10,clientY:10,...extra});
  down();pointer(doc,'pointermove',{clientX:12});pointer(doc,'pointerup',{clientX:12});assert.equal(commits.length,0);
  down();pointer(doc,'pointermove',{clientX:40});assert(controller.active);assert.equal(target.dataset.dragTarget,'true');assert.equal(commits.length,0);
  pointer(doc,'pointerup',{clientX:40});await flush();assert.deepEqual(commits,[allDayTiming(next,'2026-12-29')]);assert(nodes.preview.hidden);
  assert(pointer(doc,'click',{clientX:40}).defaultPrevented);
  down();pointer(doc,'pointermove',{clientX:40});pointer(doc,'keydown',{key:'Escape'});time+=3000;
  pointer(doc,'pointerup',{clientX:40});assert(pointer(doc,'click',{clientX:40}).defaultPrevented);assert.equal(commits.length,1);
  down({pointerType:'touch'});pointer(doc,'pointermove',{clientX:40,pointerType:'touch'});assert(!controller.active);
  down({pointerType:'touch',target:handle});pointer(doc,'pointermove',{clientX:40,pointerType:'touch'});assert(controller.active);
  pointer(doc,'pointermove',{clientX:150,pointerType:'touch'});assert.equal(target.dataset.dragTarget,undefined);
  pointer(doc,'pointerup',{clientX:150,pointerType:'touch'});await flush();assert.equal(commits.length,1);assert.equal(errors.length,1);
  down();pointer(doc,'pointermove',{clientX:40});pointer(doc,'pointercancel',{});assert(!controller.active);assert.equal(commits.length,1);
  assert.equal(edgeVelocity(0,0,300),-20);assert.equal(edgeVelocity(150,0,300),0);assert.equal(edgeVelocity(300,0,300),20);
});
