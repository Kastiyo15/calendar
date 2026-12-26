import test from 'node:test';
import assert from 'node:assert/strict';
import {dayClock,timedSegments,layoutTimed,layoutAllDay,scheduleDays,moveView,viewHeading,slotDefaults,validSlot,offsetLabel} from '../js/calendar/schedule-model.js';
import {createMonthSelection,monthGrid,projectEvents} from '../js/calendar/month-model.js';
import {allDayTiming,timedTiming} from '../js/data/model.js';
import {createMonthController} from '../js/calendar/month-controller.js';
import {createDOMDouble,monthIds} from './support/dom-double.js';

const cal={id:'cal',name:'Personal',color:'#7AA9EF'};
const timed=(id,startLocal,endLocal,zone='Europe/London',startDisambiguation='reject',endDisambiguation='reject')=>({id,calendarId:cal.id,title:id,recurrence:null,timing:timedTiming({timeZone:zone,startLocal,endLocal,startDisambiguation,endDisambiguation})});
const allDay=(id,start,end)=>({id,calendarId:cal.id,title:id,recurrence:null,timing:allDayTiming(start,end)});
const projection=(events,date,zone='Europe/London')=>projectEvents(events,[cal],monthGrid(date),zone).events;
const date='2026-12-26';

test('schedule navigation preserves selected weekday and uses real week/day headings',()=>{
  const sel=createMonthSelection('2026-12-30');
  assert.deepEqual(scheduleDays('week',sel.selectedDate).map(d=>d.date),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
  assert.equal(moveView(sel,'week',1).selectedDate,'2027-01-06');
  assert.equal(moveView(sel,'day',-1).selectedDate,'2026-12-29');
  assert.equal(moveView(sel,'month',1).selectedDate,'2027-01-30');
  assert.match(viewHeading('week',sel),/28 Dec 2026.*3 Jan 2027/);
  assert.match(viewHeading('day',sel),/Wednesday.*30 Dec 2026/);
  const boundary=createMonthSelection('0002-01-01');assert.equal(moveView(boundary,'day',-1),boundary);
});
test('24-hour display shows local DST gaps, repeated wall times, skipped dates and half-hour shifts',()=>{
  const gap=dayClock('2026-03-29','Europe/London'),fold=dayClock('2026-10-25','Europe/London');
  assert.deepEqual(gap.anomalies,[{startMinute:60,endMinute:120,kind:'gap'}]);
  assert.deepEqual(fold.anomalies,[{startMinute:60,endMinute:120,kind:'fold'}]);
  assert(!validSlot(gap,90));assert(validSlot(gap,120));assert(validSlot(fold,90));
  const lh=dayClock('2026-10-04','Australia/Lord_Howe');
  assert.deepEqual(lh.anomalies,[{startMinute:120,endMinute:150,kind:'gap'}]);
  const skipped=dayClock('2011-12-30','Pacific/Apia');
  assert.deepEqual(skipped.anomalies,[{startMinute:0,endMinute:1440,kind:'gap'}]);assert(!validSlot(skipped,720));
  const kt=dayClock(date,'Asia/Kathmandu');assert.equal(kt.periods.length,1);assert.equal(offsetLabel(kt.periods[0].offset),'UTC+05:45');
});
test('timed segments clip midnight, split clock changes, and use device zone',()=>{
  const overnight=timed('Night',date+'T23:30','2026-12-27T00:30');
  let [event]=projection([overnight],date);
  assert.deepEqual(timedSegments([event],dayClock(date,'Europe/London')).map(s=>[s.startMinute,s.endMinute,s.continuesAfter]),[[1410,1440,true]]);
  assert.deepEqual(timedSegments([event],dayClock('2026-12-27','Europe/London')).map(s=>[s.startMinute,s.endMinute,s.continuesBefore]),[[0,30,true]]);
  const exact=projection([timed('Exact midnight',date+'T23:00','2026-12-27T00:00')],date);
  assert.equal(timedSegments(exact,dayClock('2026-12-27','Europe/London')).length,0);
  const spring='2026-03-29',cross=projection([timed('Gap',spring+'T00:30',spring+'T02:30')],spring);
  assert.deepEqual(timedSegments(cross,dayClock(spring,'Europe/London')).map(s=>[s.startMinute,s.endMinute]),[[30,60],[120,150]]);
  const autumn='2026-10-25',repeated=projection([timed('Fold',autumn+'T01:30',autumn+'T01:30','Europe/London','earlier','later')],autumn);
  const parts=timedSegments(repeated,dayClock(autumn,'Europe/London'));
  assert.deepEqual(parts.map(s=>[s.startMinute,s.endMinute]),[[60,90],[90,120]]);
  assert(parts[0].label.includes('UTC+00:00'));assert(parts[1].label.includes('UTC+01:00'));
  const tzEvent=projection([timed('Tokyo',date+'T09:00',date+'T10:00','Asia/Tokyo')],date,'Europe/London');
  assert.deepEqual(timedSegments(tzEvent,dayClock(date,'Europe/London')).map(s=>[s.startMinute,s.endMinute]),[[0,60]]);
});
test('overlapping clusters are packed into stable lanes with short-event target protection and explicit overflow',()=>{
  const records=[timed('A',date+'T09:00',date+'T10:00'),timed('B',date+'T09:30',date+'T10:30'),timed('C',date+'T10:00',date+'T11:00'),timed('D',date+'T12:00',date+'T12:10'),timed('E',date+'T12:12',date+'T12:20')];
  const segments=timedSegments(projection(records,date),dayClock(date,'Europe/London'));
  const layout=layoutTimed(segments,3);
  assert.deepEqual(layout.segments.map(s=>[s.event.id,s.lane,s.lanes]),[['A',0,2],['B',1,2],['C',0,2],['D',0,2],['E',1,2]]);
  assert.deepEqual(layoutTimed(segments,1).hiddenIds,['B','E']);
  assert(layout.segments.find(s=>s.event.id==='D').visualEnd>=746);
  const near=timedSegments(projection([timed('Late',date+'T23:55','2026-12-27T00:00')],date),dayClock(date,'Europe/London'));
  const block=layoutTimed(near).segments[0];assert.equal(block.visualEnd,1440);assert.equal(block.visualStart,1435);
});
test('all-day spans align across week columns and preserve inclusive display dates',()=>{
  const e=projection([allDay('Trip','2026-12-25','2026-12-29'),timed('Timed',date+'T09:00',date+'T10:00')],date);
  const week=layoutAllDay(scheduleDays('week',date),e);
  assert.equal(week.segments.length,1);assert.equal(week.segments[0].startColumn,4);assert.equal(week.segments[0].endColumn,6);assert(week.segments[0].continuesAfter);
  const day=layoutAllDay(scheduleDays('day',date),e);assert.equal(day.segments.length,1);assert(day.segments[0].continuesBefore);
});
test('slot defaults prefill exact wall time, midnight rollover, all-day and daylight saving choices',()=>{
  assert.deepEqual(slotDefaults(date,{minute:1410},'Europe/London'),{startDate:date,endDate:'2026-12-27',startTime:'23:30',endTime:'00:30'});
  assert.deepEqual(slotDefaults(date,{allDay:true},'Europe/London'),{allDay:true,startDate:date,endDate:date});
  assert.throws(()=>slotDefaults('2026-03-29',{minute:90},'Europe/London'));
  assert.equal(slotDefaults('2026-03-29',{minute:30},'Europe/London').endTime,'02:00');
  assert.equal(slotDefaults('2026-10-25',{minute:90},'Europe/London').startTime,'01:30');
});
const allNodes=root=>[root,...root.children.flatMap(allNodes)];
const find=(root,fn)=>allNodes(root).find(fn);
const tick=()=>new Promise(r=>setImmediate(r));
test('live controller: week/day render, selection, slot keyboard navigation, editing and calendar visibility',async()=>{
  let now=new Date(date+'T12:00:00Z');const created=[],edited=[];
  const {doc,nodes:n}=createDOMDouble(monthIds);
  const c=createMonthController({doc,clock:()=>now,getZone:()=> 'Europe/London',onCreateEvent:(d,slot)=>created.push({date:d,slot}),
    onEditEvent:id=>edited.push(id)});
  await c.setRepository({queryDateWindow:async()=>({calendars:[cal],events:[timed('Meeting',date+'T09:00',date+'T10:00'),allDay('Holiday',date,'2026-12-28')]})});
  c.setView('week');const root=n['timeline-scroll'];
  assert.equal(n['month-title'].textContent,'21–27 Dec 2026');
  const head=find(root,x=>x.dataset.scheduleHead==='2026-12-25');head.click();assert.equal(c.selection.selectedDate,'2026-12-25');
  const slot=find(root,x=>x.dataset.slotKey===date+'|630');assert(!slot.disabled);
  const key=slot.emit('keydown',{key:'ArrowDown'});assert(key.defaultPrevented);assert.equal(doc.activeElement.dataset.slotKey,date+'|660');
  slot.click();assert.deepEqual(created,[{date,slot:{minute:630}}]);assert.equal(c.selection.selectedDate,date);
  const allSlot=find(root,x=>x.dataset.slotKey===date+'|all');allSlot.click();assert.deepEqual(created.at(-1),{date,slot:{allDay:true}});
  find(root,x=>x.dataset.eventId==='Meeting').click();assert.deepEqual(edited,['Meeting']);
  const line=find(root,x=>x.className==='schedule-now'&&!x.hidden);assert.equal(line.style.values['--slot-top'],'768px');
  now=new Date(date+'T12:30:00Z');c.tick();assert.equal(line.style.values['--slot-top'],'800px');
  c.setHiddenCalendars(['cal']);assert(!find(root,x=>x.dataset.eventId==='Meeting'));assert(!find(root,x=>x.dataset.eventId==='Holiday'));
  c.setHiddenCalendars([]);assert(find(root,x=>x.dataset.eventId==='Meeting'));
  c.setView('day');assert.equal(n['month-title'].textContent,'Saturday, 26 Dec 2026');
  assert.equal(allNodes(root).filter(x=>x.dataset.scheduleHead).length,1);
  n['next-month'].click();assert.equal(c.selection.selectedDate,'2026-12-27');assert.equal(c.view,'day');
  n['today-button'].click();assert.equal(c.selection.selectedDate,date);assert.equal(c.view,'day');
  c.setView('week');n['next-month'].click();assert.equal(c.selection.selectedDate,'2027-01-02');await tick();
  assert.equal(c.view,'week');assert.equal(n['month-title'].textContent,'28 Dec 2026 – 3 Jan 2027');
  c.setRepository(null,'Storage blocked');assert.equal(n['timeline-status'].textContent,'Storage blocked');assert(find(root,x=>x.dataset.slotKey==='2027-01-02|630').disabled);
});
