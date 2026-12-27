import {addCivilDays,validCivilDate,formatCivilDate} from '../data/dates.js';
import {gridQuery,projectEvents,eventTimeLabel} from './month-model.js';
const DAY=86400000;
export const MAX_RANGE_DAYS=366;
export const daysBetween=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/DAY);
export function dateRange(from,to){
  if(!validCivilDate(from)||!validCivilDate(to)||to<from||from<'0002-01-01'||to>'9998-12-31')throw new RangeError('Choose a valid start and end date.');
  if(daysBetween(from,to)>=MAX_RANGE_DAYS)throw new RangeError('Choose a date range of up to 366 days.');
  return {startDate:from,endDateExclusive:addCivilDays(to,1)};
}
export function rangeChunks(range){
  const chunks=[];
  for(let start=range.startDate;start<range.endDateExclusive;){
    const next=addCivilDays(start,62),end=next<range.endDateExclusive?next:range.endDateExclusive;
    chunks.push({startDate:start,endDateExclusive:end});start=end;
  }
  return chunks;
}
export async function readEventRange(repo,range,zone,isCurrent=()=>true){
  let revision=null,calendars=[];const events=new Map();
  for(const chunk of rangeChunks(range)){
    if(!isCurrent())return null;
    const result=await repo.queryDateWindow(gridQuery(chunk));
    if(!isCurrent())return null;
    if(revision!==null&&revision!==result.revision)throw new Error('Calendar changed while loading this date range. Refresh to try again.');
    revision=result.revision;calendars=result.calendars;
    for(const event of projectEvents(result.events,result.calendars,chunk,zone,result.exceptions??[]).events){
      events.set(event.id,event);
      if(events.size>20000)throw new RangeError('Too many events in this range. Shorten your date range.');
    }
  }
  return {events:[...events.values()],calendars,revision};
}
const normalized=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('en-GB');
export function filterEvents(events,{query='',calendar='',type='all',hiddenIds=[],includeHidden=false}={},startDate){
  const words=normalized(query).trim().split(/\s+/).filter(Boolean),hidden=new Set(hiddenIds);
  return events.filter(e=>{
    if(!includeHidden&&hidden.has(e.calendarId)||calendar&&e.calendarId!==calendar)return false;
    if(type==='timed'&&e.allDay||type==='all-day'&&!e.allDay||type==='recurring'&&!e.isRecurring)return false;
    const text=normalized([e.title,e.description,e.location,e.calendarName].join(' '));
    return words.every(word=>text.includes(word));
  }).map(e=>({...e,groupDate:e.startDate<startDate?startDate:e.startDate})).sort((a,b)=>
    a.groupDate.localeCompare(b.groupDate)||Number(b.allDay)-Number(a.allDay)||
    a.startDate.localeCompare(b.startDate)||a.startTime.localeCompare(b.startTime)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
export function listTimeLabel(event){
  const label=eventTimeLabel(event,event.groupDate);
  if(!event.multiDay)return label;
  const end=formatCivilDate(event.lastDate,{day:'numeric',month:'short'});
  return label+' · through '+end;
}
