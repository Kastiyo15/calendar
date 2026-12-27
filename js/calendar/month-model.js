import {
  addCivilDays,addCivilMonths,civilDate,daysInMonth,isoWeekday,parseCivilDate,
  startOfWeek,validCivilDate,validTimeZone,civilDateInZone,instantToLocal,
  formatCivilDate
} from '../data/dates.js';

import {expandSeries} from '../data/recurrence.js';

// Full adjacent weeks plus conservative UTC query padding require room on both
// sides of the supported civil-date range.
export const MIN_MONTH='0002-01-01';
export const MAX_MONTH='9998-12-01';
export const DESKTOP_EVENT_LANES=3;
const compare=(a,b)=>a<b?-1:a>b?1:0;
export function monthStart(date){parseCivilDate(date);return date.slice(0,7)+'-01';}
const supported=date=>validCivilDate(date)&&monthStart(date)>=MIN_MONTH&&monthStart(date)<=MAX_MONTH;
export function monthGrid(date,weekStart=1){
  const month=monthStart(date);
  if(!supported(month))throw new RangeError('Month outside supported display range.');
  const {year,month:m}=parseCivilDate(month),last=civilDate(year,m,daysInMonth(year,m));
  const start=startOfWeek(month,weekStart);
  const finalWeek=startOfWeek(last,weekStart);
  const endDateExclusive=addCivilDays(finalWeek,7);
  const weeks=[];
  for(let week=start;week<endDateExclusive;week=addCivilDays(week,7)){
    weeks.push(Array.from({length:7},(_,i)=>{
      const date=addCivilDays(week,i);
      return {date,day:Number(date.slice(-2)),inMonth:date.slice(0,7)===month.slice(0,7),weekend:isoWeekday(date)>=6};
    }));
  }
  return {month,startDate:start,endDateExclusive,weeks};
}
export function createMonthSelection(date){
  if(!supported(date))throw new RangeError('Date outside supported display range.');
  return {selectedDate:date,month:monthStart(date),preferredDay:Number(date.slice(-2))};
}
export function selectDate(state,date){
  if(!supported(date))return state;
  return createMonthSelection(date);
}
export function moveMonth(state,amount){
  if(!Number.isSafeInteger(amount))return state;
  let next;
  try{next=addCivilMonths(state.month,amount);}catch{return state;}
  if(!supported(next))return state;
  const {year,month}=parseCivilDate(next);
  const day=Math.min(state.preferredDay,daysInMonth(year,month));
  return {...state,month:next,selectedDate:civilDate(year,month,day)};
}
export function moveSelection(state,key,weekStart=1){
  try{
    if(key==='PageUp'||key==='PageDown')return moveMonth(state,key==='PageUp'?-1:1);
    const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(Object.hasOwn(offsets,key))return selectDate(state,addCivilDays(state.selectedDate,offsets[key]));
    if(key==='Home')return selectDate(state,startOfWeek(state.selectedDate,weekStart));
    if(key==='End')return selectDate(state,addCivilDays(startOfWeek(state.selectedDate,weekStart),6));
  }catch{}
  return state;
}
export function canMoveMonth(state,amount){return moveMonth(state,amount).month!==state.month;}

// UTC envelope intentionally wider than the civil grid. Display-zone projection
// below determines exact day coverage, including non-hour offsets and DST.
export function gridQuery(grid){
  return {startDate:grid.startDate,endDateExclusive:grid.endDateExclusive,
    startInstant:addCivilDays(grid.startDate,-2)+'T00:00:00.000Z',
    endInstant:addCivilDays(grid.endDateExclusive,2)+'T00:00:00.000Z'};
}
function eventSpan(event,zone){
  const t=event.timing;
  if(t.kind==='all-day')return {startDate:t.startDate,lastDate:addCivilDays(t.endDateExclusive,-1),startTime:'',endTime:'',endLocalDate:t.endDateExclusive,allDay:true};
  const first=instantToLocal(t.startInstant,zone);
  const end=instantToLocal(t.endInstant,zone);
  const lastDate=civilDateInZone(new Date(Date.parse(t.endInstant)-1).toISOString(),zone);
  return {startDate:first.slice(0,10),lastDate,startTime:first.slice(11,16),endTime:end.slice(11,16),endLocalDate:end.slice(0,10),allDay:false,clockFold:end<=first};
}
export function projectEvents(events,calendars,grid,zone,exceptions=[]){
  if(!validTimeZone(zone))throw new RangeError('Invalid display zone.');
  const calendarById=new Map(calendars.map(c=>[c.id,c]));
  const bySeries=new Map();
  for(const x of exceptions){const list=bySeries.get(x.seriesId)??[];list.push(x);bySeries.set(x.seriesId,list);}
  const projected=[];
  function add(event,calendar){
    const span=eventSpan(event,zone);
    if(span.lastDate<grid.startDate||span.startDate>=grid.endDateExclusive)return;
    if(projected.length>=5000)throw new RangeError('Too many events in this date range. Narrow the range.');
    projected.push({id:event.id,title:event.title,calendarId:calendar.id,calendarName:calendar.name,color:calendar.color,
      description:event.description??'',location:event.location??'',seriesId:event.seriesId??null,occurrenceKey:event.occurrenceKey??null,isRecurring:!!event.isRecurring,
      reminders:event.reminders??[],revision:event.revision??null,exceptionRevision:event.exceptionRevision??null,timing:event.timing,...span,multiDay:span.startDate!==span.lastDate});
  }
  for(const event of events){
    const calendar=calendarById.get(event.calendarId);
    if(!calendar)throw new Error('Event calendar is missing.');
    if(event.recurrence)for(const instance of expandSeries(event,bySeries.get(event.id)??[],grid.startDate,grid.endDateExclusive))add(instance,calendar);
    else add(event,calendar);
  }
  return {events:projected,recurringPending:false};
}
const ordering=(a,b)=>Number(b.allDay)-Number(a.allDay)||Number(b.multiDay)-Number(a.multiDay)||
  compare(a.startDate,b.startDate)||compare(a.startTime,b.startTime)||compare(a.title,b.title)||compare(a.id,b.id);
export function eventsOnDate(events,date){
  return events.filter(e=>e.startDate<=date&&e.lastDate>=date).sort(ordering);
}
export function eventTimeLabel(event,date){
  if(event.allDay)return event.multiDay?'All day · Multiple days':'All day';
  const begins=date===event.startDate,ends=date===event.lastDate;
  if(begins&&ends)return event.startTime+' – '+(event.endLocalDate!==date?'midnight':event.endTime)+(event.clockFold?' · Clock change':'');
  if(begins)return 'From '+event.startTime;
  if(ends)return event.endLocalDate===date?'Until '+event.endTime:'Until midnight';
  return 'Continues all day';
}
export function eventDetailLabel(event,date){
  return event.title+' · '+eventTimeLabel(event,date)+' · '+event.calendarName;
}
// Pack non-overlapping spans onto week-wide lanes. Multi-day events split at
// week boundaries; the visible lanes are bounded and the rest counted per day.
export function layoutWeek(week,events,limit=DESKTOP_EVENT_LANES){
  if(!Number.isInteger(limit)||limit<1)throw new RangeError('Invalid lane limit.');
  const start=week[0].date,end=week.at(-1).date;
  const segments=events.filter(e=>e.startDate<=end&&e.lastDate>=start).map(event=>{
    const startColumn=week.findIndex(d=>d.date>=event.startDate);
    const endColumn=week.findLastIndex(d=>d.date<=event.lastDate);
    return {event,startColumn,endColumn,continuesBefore:event.startDate<start,continuesAfter:event.lastDate>end};
  }).sort((a,b)=>Number(b.event.allDay||b.event.multiDay)-Number(a.event.allDay||a.event.multiDay)||
    a.startColumn-b.startColumn||(b.endColumn-b.startColumn)-(a.endColumn-a.startColumn)||ordering(a.event,b.event));
  const masks=[],visible=[],hidden=Array(7).fill(0);
  for(const segment of segments){
    const mask=((1<<(segment.endColumn-segment.startColumn+1))-1)<<segment.startColumn;
    let lane=masks.findIndex(used=>(used&mask)===0);
    if(lane<0){lane=masks.length;masks.push(0);}
    masks[lane]|=mask;
    if(lane<limit)visible.push({...segment,lane});
    else for(let c=segment.startColumn;c<=segment.endColumn;c++)hidden[c]++;
  }
  return {segments:visible,hidden};
}
export function formatSelectedDate(date){return formatCivilDate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});}
