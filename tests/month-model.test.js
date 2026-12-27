import test from 'node:test';
import assert from 'node:assert/strict';
import {
 monthGrid,createMonthSelection,selectDate,moveMonth,moveSelection,canMoveMonth,gridQuery,
 projectEvents,eventsOnDate,eventTimeLabel,layoutWeek,MIN_MONTH,MAX_MONTH
} from '../js/calendar/month-model.js';
import { allDayTiming,timedTiming,recurrenceRule } from '../js/data/model.js';
const calendar={id:'c',name:'Work',color:'#608FD7'};
const event=(id,timing,extra={})=>({id,calendarId:calendar.id,title:'Event '+id,timing,recurrence:null,...extra});
test('month grids are Monday-start, complete 4/5/6 week rows and include adjacent dates',()=>{
  const feb=monthGrid('2027-02-10');assert.equal(feb.weeks.length,4);
  assert.equal(feb.startDate,'2027-02-01');assert.equal(feb.endDateExclusive,'2027-03-01');
  const dec=monthGrid('2026-12-15');assert.equal(dec.weeks.length,5);
  assert.equal(dec.startDate,'2026-11-30');assert.equal(dec.weeks[0][0].inMonth,false);
  assert.equal(dec.weeks.at(-1).at(-1).date,'2027-01-03');assert.equal(dec.endDateExclusive,'2027-01-04');
  const aug=monthGrid('2026-08-01');assert.equal(aug.weeks.length,6);assert.equal(aug.startDate,'2026-07-27');assert.equal(aug.endDateExclusive,'2026-09-07');
  assert(aug.weeks.every(w=>w.length===7&&w[5].weekend&&w[6].weekend));
  assert.equal(monthGrid('2024-02-29').weeks.flat().filter(d=>d.inMonth).length,29);
});
test('navigation retains preferred day, handles year rollover and date selection',()=>{
  let state=createMonthSelection('2026-01-31');
  state=moveMonth(state,1);assert.equal(state.selectedDate,'2026-02-28');
  state=moveMonth(state,1);assert.equal(state.selectedDate,'2026-03-31');
  state=selectDate(state,'2026-04-02');assert.equal(state.month,'2026-04-01');assert.equal(state.preferredDay,2);
  state=moveMonth(createMonthSelection('2026-12-31'),1);assert.equal(state.selectedDate,'2027-01-31');
  assert(!canMoveMonth(createMonthSelection(MIN_MONTH),-1));assert(!canMoveMonth(createMonthSelection(MAX_MONTH),1));
});
test('keyboard moves civil dates, week starts/ends and months',()=>{
  const state=createMonthSelection('2026-12-31');
  assert.equal(moveSelection(state,'ArrowRight').selectedDate,'2027-01-01');
  assert.equal(moveSelection(state,'ArrowLeft').selectedDate,'2026-12-30');
  assert.equal(moveSelection(state,'ArrowDown').selectedDate,'2027-01-07');
  assert.equal(moveSelection(state,'Home').selectedDate,'2026-12-28');
  assert.equal(moveSelection(state,'End').selectedDate,'2027-01-03');
  assert.equal(moveSelection(state,'PageDown').selectedDate,'2027-01-31');
});
test('query UTC envelope covers leading/trailing dates and projection excludes non-overlapping records',()=>{
  const grid=monthGrid('2026-12-10');
  assert.deepEqual(gridQuery(grid),{startDate:'2026-11-30',endDateExclusive:'2027-01-04',startInstant:'2026-11-28T00:00:00.000Z',endInstant:'2027-01-06T00:00:00.000Z'});
  const events=[
    event('before',allDayTiming('2026-11-28','2026-11-30')),
    event('after',allDayTiming('2027-01-04','2027-01-05')),
    event('span',allDayTiming('2026-11-29','2026-12-03')),
    event('last',allDayTiming('2027-01-03','2027-01-04'))
  ];
  assert.deepEqual(projectEvents(events,[calendar],grid,'Europe/London').events.map(e=>e.id),['span','last']);
});
test('all-day half-open dates remain invariant across zones; timed cross-midnight uses display zone',()=>{
  const grid=monthGrid('2026-12-01');
  const all=event('all',allDayTiming('2026-12-26','2026-12-28'));
  const overnight=event('timed',timedTiming({timeZone:'UTC',startLocal:'2026-12-26T23:30',endLocal:'2026-12-27T02:00'}));
  const london=projectEvents([all,overnight],[calendar],grid,'Europe/London').events;
  const tokyo=projectEvents([all,overnight],[calendar],grid,'Asia/Tokyo').events;
  assert.equal(london[0].startDate,'2026-12-26');assert.equal(tokyo[0].startDate,'2026-12-26');
  assert.equal(tokyo[0].lastDate,'2026-12-27');
  assert.equal(london[1].startDate,'2026-12-26');assert.equal(london[1].lastDate,'2026-12-27');
  assert.equal(tokyo[1].startDate,'2026-12-27');assert.equal(tokyo[1].lastDate,'2026-12-27');
  assert.equal(eventTimeLabel(london[1],'2026-12-26'),'From 23:30');
  assert.equal(eventTimeLabel(london[1],'2026-12-27'),'Until 02:00');
  assert.equal(eventTimeLabel(tokyo[1],'2026-12-27'),'08:30 – 11:00');
  assert.equal(eventsOnDate(london,'2026-12-28').length,0);
});
test('timed exact-midnight end occupies preceding day only and DST day displays correctly',()=>{
  const grid=monthGrid('2026-03-01');
  const midnight=event('midnight',timedTiming({timeZone:'Europe/London',startLocal:'2026-03-29T22:00',endLocal:'2026-03-30T00:00'}));
  const dst=event('dst',timedTiming({timeZone:'Europe/London',startLocal:'2026-03-29T00:30',endLocal:'2026-03-29T03:30'}));
  const items=projectEvents([midnight,dst],[calendar],grid,'Europe/London').events;
  assert.equal(items[0].lastDate,'2026-03-29');
  assert.equal(eventTimeLabel(items[0],'2026-03-29'),'22:00 – midnight');
  assert.equal(eventTimeLabel(items[1],'2026-03-29'),'00:30 – 03:30');
  assert.equal(eventsOnDate(items,'2026-03-30').length,0);
});
test('week packing spans and clips multi-day events; hides overflow only on occupied days',()=>{
  const grid=monthGrid('2026-12-01');
  const input=[
    event('span',allDayTiming('2026-11-29','2026-12-09')),
    event('b',allDayTiming('2026-12-01','2026-12-03')),
    event('c',allDayTiming('2026-12-01','2026-12-02')),
    event('d',allDayTiming('2026-12-01','2026-12-02')),
    event('e',allDayTiming('2026-12-05','2026-12-06'))
  ];
  const events=projectEvents(input,[calendar],grid,'Europe/London').events;
  const layout=layoutWeek(grid.weeks[0],events,3);
  const span=layout.segments.find(s=>s.event.id==='span');
  assert.equal(span.startColumn,0);assert.equal(span.endColumn,6);assert(span.continuesBefore);assert(span.continuesAfter);
  assert.deepEqual(layout.hidden,[0,1,0,0,0,0,0]);
  assert(layout.segments.some(s=>s.event.id==='e'));
  for(const a of layout.segments)for(const b of layout.segments)if(a!==b&&a.lane===b.lane)
    assert(a.endColumn<b.startColumn||b.endColumn<a.startColumn,'overlapping lane');
  const next=layoutWeek(grid.weeks[1],events);
  assert.equal(next.segments.find(s=>s.event.id==='span').endColumn,1);
  assert(next.segments.find(s=>s.event.id==='span').continuesBefore);
});
test('recurring masters project stable weekly occurrences and missing calendars are rejected',()=>{
  const grid=monthGrid('2026-12-01'),series=event('series',allDayTiming('2026-12-01','2026-12-02'),{recurrence:recurrenceRule({frequency:'weekly'})});
  const projection=projectEvents([series],[calendar],grid,'UTC');
  assert.deepEqual(projection.events.map(e=>e.occurrenceKey),['2026-12-01','2026-12-08','2026-12-15','2026-12-22','2026-12-29']);assert(!projection.recurringPending);
  assert.throws(()=>projectEvents([series],[],grid,'UTC'),/missing/);
});
test('fold-spanning timed event labels the clock change, not a zero-length event',()=>{
  const grid=monthGrid('2026-10-01');
  const folded=event('fold',timedTiming({timeZone:'Europe/London',startLocal:'2026-10-25T01:30',endLocal:'2026-10-25T01:30',startDisambiguation:'earlier',endDisambiguation:'later'}));
  const [item]=projectEvents([folded],[calendar],grid,'Europe/London').events;
  assert.equal(eventTimeLabel(item,'2026-10-25'),'01:30 – 01:30 · Clock change');
});
