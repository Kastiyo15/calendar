import test from 'node:test';
import assert from 'node:assert/strict';
import {createMonthController} from '../js/calendar/month-controller.js';
import {allDayTiming,timedTiming} from '../js/data/model.js';
import {createDOMDouble,monthIds} from './support/dom-double.js';

const calendar={id:'cal',name:'Synthetic calendar',color:'#7195CC'};
const event=(id,title,timing)=>({id,calendarId:calendar.id,title,timing,recurrence:null});
const initial=new Date('2026-12-26T12:00:00.000Z');
const tick=()=>new Promise(r=>setImmediate(r));
function fixture({now=()=>initial,getZone=()=> 'Europe/London'}={}){
  const {doc,nodes}=createDOMDouble(monthIds);
  let revealed=0,controller;
  controller=createMonthController({doc,clock:now,getZone,revealMonth:()=>{revealed++;controller.setView('month');}});
  return {doc,nodes,controller,revealed:()=>revealed};
}
function day(root,date){return root.querySelector('[data-date="'+date+'"]');}
test('controller: month/mini sync, date navigation, Today, selection and keyboard focus (DOM double)',async()=>{
  const {doc,nodes:n,controller:c,revealed}=fixture();
  assert.equal(n['month-title'].textContent,'December 2026');assert.equal(n['mini-month-title'].textContent,'December 2026');
  assert.equal(day(n['month-grid'],'2026-12-26').tabIndex,0);
  assert.equal(day(n['mini-grid'],'2026-12-26').getAttribute('aria-current'),'date');
  await c.setRepository({queryDateWindow:async()=>({events:[],calendars:[calendar]})});
  assert.equal(n['day-status'].textContent,'No events on this day.');
  day(n['mini-grid'],'2026-12-29').click();
  assert.equal(c.selection.selectedDate,'2026-12-29');assert.equal(n['day-heading'].textContent,'Tuesday');
  assert.equal(day(n['month-grid'],'2026-12-29').parentElement.getAttribute('aria-selected'),'true');
  assert.equal(doc.activeElement,day(n['mini-grid'],'2026-12-29'));
  const key=day(n['month-grid'],'2026-12-29').emit('keydown',{key:'ArrowDown'});
  assert(key.defaultPrevented);assert.equal(c.selection.selectedDate,'2027-01-05');
  assert.equal(n['mini-month-title'].textContent,'January 2027');await tick();
  n['previous-month'].click();assert.equal(c.selection.month,'2026-12-01');
  n['today-button'].click();assert.equal(c.selection.selectedDate,'2026-12-26');assert.equal(n['day-heading'].textContent,'Today');
  c.setView('week');assert(n['month-grid'].hidden);assert(!n['view-placeholder'].hidden);assert(n['previous-month'].disabled);
  n['mini-next'].click();assert(!n['month-grid'].hidden);assert.equal(c.selection.month,'2027-01-01');assert(revealed()>=3);
});
test('controller: stale async month query cannot replace current month; event agenda and counts (DOM double)',async()=>{
  const {nodes:n,controller:c}=fixture();
  const pending=[];
  const initialLoad=c.setRepository({queryDateWindow:bounds=>new Promise(resolve=>pending.push({bounds,resolve}))});
  assert.equal(pending.length,1);
  n['next-month'].click();assert.equal(pending.length,2);
  const newEvent=event('new','New month event',allDayTiming('2027-01-26','2027-01-27'));
  pending[1].resolve({calendars:[calendar],events:[newEvent]});
  await tick();
  assert.equal(n['month-title'].textContent,'January 2027');
  assert.equal(n['day-events'].children.length,1);
  assert.equal(n['day-count'].textContent,'1 event');
  assert.equal(n['day-events'].children[0].children[1].children[0].textContent,'New month event');
  pending[0].resolve({calendars:[calendar],events:[event('old','Old month event',allDayTiming('2026-12-26','2026-12-27'))]});
  await initialLoad;
  assert.equal(n['day-events'].children[0].children[1].children[0].textContent,'New month event');
  assert.equal(n['calendar-list'].children.length,1);
  const cell=day(n['month-grid'],'2027-01-26');
  assert(cell.getAttribute('aria-label').includes('1 event'));
  c.setRepository(null,'Storage blocked');
  assert.equal(n['day-status'].textContent,'Storage blocked');assert.equal(n['day-events'].children.length,0);
});
test('controller: day rollover follows today only if today was selected; zone and focus reload (DOM double)',async()=>{
  let now=initial,zone='Europe/London',reads=0;
  const {nodes:n,controller:c}=fixture({now:()=>now,getZone:()=>zone});
  await c.setRepository({queryDateWindow:async()=>{reads++;return {calendars:[calendar],events:[]};}});
  now=new Date('2026-12-27T01:00:00.000Z');await c.refresh();
  assert.equal(c.selection.selectedDate,'2026-12-27');
  day(n['month-grid'],'2026-12-15').click();
  now=new Date('2026-12-28T01:00:00.000Z');await c.refresh();
  assert.equal(c.selection.selectedDate,'2026-12-15');
  zone='Asia/Tokyo';await c.refresh();
  assert(reads>=4);assert.equal(c.selection.selectedDate,'2026-12-15');
});
test('controller: Today recomputes current date even without prior focus refresh',()=>{
  let now=initial;
  const {nodes:n,controller:c}=fixture({now:()=>now});
  now=new Date('2027-01-01T00:01:00.000Z');
  n['today-button'].click();
  assert.equal(c.selection.selectedDate,'2027-01-01');assert.equal(n['month-title'].textContent,'January 2027');
});
test('controller: calendar visibility filters month and agenda and edit entry point',async()=>{
  const {doc,nodes:n}=createDOMDouble(monthIds);
  const edits=[];
  let c;
  c=createMonthController({doc,clock:()=>initial,getZone:()=> 'Europe/London',
    onToggleCalendar:(id,visible)=>c.setHiddenCalendars(visible?[]:[id]),onEditCalendar:()=>{},onEditEvent:id=>edits.push(id)});
  await c.setRepository({queryDateWindow:async()=>({events:[event('one','Test',allDayTiming('2026-12-26','2026-12-27'))],calendars:[calendar]})});
  n['day-events'].children[0].children[0].click();assert.deepEqual(edits,['one']);
  const checkbox=n['calendar-list'].children[0].children[0].children[0];checkbox.focus();checkbox.checked=false;checkbox.emit('change');
  assert.equal(n['day-events'].children.length,0);assert.equal(n['day-status'].textContent,'No visible events on this day.');
  assert.equal(doc.activeElement,n['calendar-list'].children[0].children[0].children[0]);
  assert.equal(day(n['month-grid'],'2026-12-26').getAttribute('aria-label').includes('0 events'),true);
  c.setHiddenCalendars([]);assert.equal(n['day-events'].children.length,1);
});
