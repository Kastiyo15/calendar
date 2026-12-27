import { createMonthController } from '../../js/calendar/month-controller.js';
import { allDayTiming,timedTiming,makeCalendar,makeEvent,recurrenceRule } from '../../js/data/model.js';
// Test-only fixture, never opens or writes IndexedDB. Fixed date allows repeatable
// screenshot/viewport comparisons. No personal data or real calendar is used.
const work=makeCalendar({name:'Work',color:'#7AA9EF'});
const personal=makeCalendar({name:'Personal',color:'#E9A96D'});
const travel=makeCalendar({name:'Travel',color:'#81C9B1'});
const all=(calendar,title,start,end)=>makeEvent({calendarId:calendar.id,title,timing:allDayTiming(start,end)});
const timed=(calendar,title,start,end,timeZone='Europe/London')=>makeEvent({calendarId:calendar.id,title,timing:timedTiming({timeZone,startLocal:start,endLocal:end})});
const events=[
  makeEvent({calendarId:work.id,title:'Weekly planning',timing:timedTiming({timeZone:'Europe/London',startLocal:'2026-10-06T10:00',endLocal:'2026-10-06T10:45'}),recurrence:recurrenceRule({frequency:'weekly'})}),
  all(travel,'Trip across the weekend','2026-12-04','2026-12-09'),
  all(work,'Project delivery','2026-12-14','2026-12-18'),
  all(personal,'Annual leave','2026-12-23','2027-01-04'),
  timed(work,'Planning session','2026-12-02T09:30','2026-12-02T10:30'),
  timed(personal,'Lunch reservation','2026-12-06T12:00','2026-12-06T13:30'),
  timed(work,'Design review','2026-12-15T09:00','2026-12-15T10:00'),
  timed(personal,'Coffee','2026-12-15T11:00','2026-12-15T11:30'),
  timed(work,'Team meeting','2026-12-15T13:30','2026-12-15T14:30'),
  timed(personal,'Appointment','2026-12-15T13:45','2026-12-15T15:00'),
  timed(travel,'Travel reminder','2026-12-15T14:00','2026-12-15T14:15'),
  timed(personal,'Evening plans','2026-12-15T19:00','2026-12-15T21:00'),
  timed(travel,'Overnight journey','2026-12-19T22:30','2026-12-20T02:00'),
  timed(work,'International call','2026-12-21T09:00','2026-12-21T10:00','America/New_York')
];
const controller=createMonthController({clock:()=>new Date('2026-12-15T12:00:00.000Z'),getZone:()=> 'Europe/London',onOpenMonth:()=>document.querySelector('[data-view-target=month]').click()});
void controller.setRepository({queryDateWindow:async()=>({calendars:[work,personal,travel],events,revision:1})});

for(const button of document.querySelectorAll('[data-view-target]'))button.addEventListener('click',()=>{
  const view=button.dataset.viewTarget;
  document.querySelector('.app').dataset.view=view;
  for(const peer of document.querySelectorAll('[data-view-target]'))peer.setAttribute('aria-pressed',String(peer===button));
  controller.setView(view);
});
