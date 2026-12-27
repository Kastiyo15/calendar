import { makeEvent,makeCalendar,newId,DataError } from '../data/model.js';
import { addCivilDays,validCivilDate,normalizeLocalDateTime,browserTimeZone,possibleInstants } from '../data/dates.js';
import {repeatDefaults,recurrenceToForm,recurrenceFromForm} from './repeat-model.js';
import { allDayTiming,timedTiming } from '../data/model.js';

export const CALENDAR_COLORS=Object.freeze([
  {name:'Blue',value:'#7AA9EF'},
  {name:'Amber',value:'#E9A96D'},
  {name:'Mint',value:'#81C9B1'},
  {name:'Violet',value:'#B5A0E8'},
  {name:'Rose',value:'#E89AA5'},
  {name:'Teal',value:'#69BFCB'},
  {name:'Green',value:'#9ACB79'},
  {name:'Slate',value:'#A3B2C4'}
]);
const fail=(code,message)=>{throw new DataError(code,message);};
const trimmed=(value)=>typeof value==='string'?value.trim():'';
export function newEventForm(date,calendarId,zone=browserTimeZone(),id=newId()){
  if(!validCivilDate(date))fail('invalid-date','Choose a valid event date.');
  return {id,calendarId,title:'',description:'',location:'',allDay:false,startDate:date,endDate:date,
    startTime:'09:00',endTime:'10:00',timeZone:zone,startDisambiguation:'reject',endDisambiguation:'reject',reminders:[],...repeatDefaults()};
}
export function eventToForm(record,displayZone=browserTimeZone()){
  if(!record)fail('unsupported-event','This event is unavailable.');
  const t=record.timing,form={id:record.id,calendarId:record.calendarId,title:record.title,description:record.description,
    location:record.location,reminders:structuredClone(record.reminders??[]),allDay:t.kind==='all-day',...recurrenceToForm(record.recurrence,t)};
  if(form.allDay)return {...form,startDate:t.startDate,endDate:addCivilDays(t.endDateExclusive,-1),
    startTime:'09:00',endTime:'10:00',timeZone:displayZone,startDisambiguation:'reject',endDisambiguation:'reject'};
  return {...form,startDate:t.startLocal.slice(0,10),endDate:t.endLocal.slice(0,10),
    startTime:shortTime(t.startLocal),endTime:shortTime(t.endLocal),timeZone:t.timeZone,
    startDisambiguation:t.startDisambiguation,endDisambiguation:t.endDisambiguation};
}
const shortTime=local=>local.endsWith(':00')?local.slice(11,16):local.slice(11);
export function toggleAllDay(form,next){
  if(form.allDay===next)return {...form};
  const result={...form,allDay:next};
  if(next){
    // An exact midnight end is exclusive; the date-only UI displays the
    // inclusive last day. Do not shift a same-day invalid range into validity.
    if(validCivilDate(form.endDate)&&form.endDate>form.startDate&&/^00:00(?::00)?$/.test(form.endTime))
      result.endDate=addCivilDays(form.endDate,-1);
  }else{
    // A date-only range becomes a sensible timed range on the same civil dates.
    result.startTime='09:00';result.endTime='10:00';
    result.startDisambiguation='reject';result.endDisambiguation='reject';
  }
  return result;
}
function localFrom(date,time){
  return normalizeLocalDateTime(date+'T'+time);
}
export function foldChoices(date,time,zone){
  try{return possibleInstants(localFrom(date,time),zone);}catch{return [];}
}
export function eventDraftFromForm(form,original=null){
  const title=trimmed(form.title);
  if(!title)fail('invalid-title','Enter an event title.');
  if(original&&original.id!==form.id)fail('invalid-id','The event identifier changed.');
  let timing;
  if(!validCivilDate(form.startDate)||!validCivilDate(form.endDate))fail('invalid-date','Choose valid start and end dates.');
  if(form.allDay){
    if(form.endDate<form.startDate)fail('invalid-range','The last day cannot be before the first day.');
    timing=allDayTiming(form.startDate,addCivilDays(form.endDate,1));
  }else{
    const startLocal=localFrom(form.startDate,form.startTime),endLocal=localFrom(form.endDate,form.endTime);
    timing=timedTiming({timeZone:form.timeZone.trim(),startLocal,endLocal,
      startDisambiguation:form.startDisambiguation,endDisambiguation:form.endDisambiguation});
    // Never silently adjust an unchanged imported wall time if the IANA
    // database in this browser no longer agrees with its stored instant.
    const t=original?.timing;
    if(t?.kind==='timed'){
      for(const prefix of ['start','end']){
        if(t.timeZone===timing.timeZone&&t[prefix+'Local']===timing[prefix+'Local']&&
          t[prefix+'Disambiguation']===timing[prefix+'Disambiguation']&&t[prefix+'Instant']!==timing[prefix+'Instant'])
          fail('timezone-review','The stored '+prefix+' time differs from current time-zone rules. Review that date, time or DST choice before saving.');
      }
    }
  }
  return makeEvent({id:form.id,calendarId:form.calendarId,title,description:form.description,location:trimmed(form.location),timing,
    recurrence:recurrenceFromForm(form,timing,original?.recurrence,original?.timing),reminders:form.reminders??original?.reminders??[],external:original?.external??null});
}
export function newCalendarForm(id=newId()){
  return {id,name:'',color:CALENDAR_COLORS[0].value,description:''};
}
export function calendarToForm(record){return {id:record.id,name:record.name,color:record.color,description:record.description};}
export function calendarDraftFromForm(form,original=null){
  const name=trimmed(form.name);
  if(!name)fail('invalid-name','Enter a calendar name.');
  if(original&&original.id!==form.id)fail('invalid-id','Calendar identifier changed.');
  return makeCalendar({id:form.id,name,color:form.color,description:form.description,external:original?.external??null});
}
export function chooseCalendar(calendars,preferredId,hiddenIds=[]){
  if(calendars.some(c=>c.id===preferredId))return preferredId;
  const sorted=[...calendars].sort((a,b)=>a.name.localeCompare(b.name,'en-GB'));
  const hidden=new Set(hiddenIds);
  return sorted.find(c=>!hidden.has(c.id))?.id??sorted[0]?.id??null;
}
