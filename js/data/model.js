import { shape } from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import {
  validCivilDate,validInstant,validTimeZone,normalizeLocalDateTime,resolveLocalDateTime
} from './dates.js';

import {occurrenceInfo} from './recurrence.js';

export const DATA_VERSION=1;
export const RECORD_STORES=Object.freeze(['calendars','events','exceptions']);
export const SNAPSHOT_LIMITS=Object.freeze({calendars:1000,events:50000,exceptions:50000});
export const MAX_BACKUP_BYTES=20*1024*1024;
export const DEFAULT_REGION=Object.freeze({locale:'en-GB',weekStart:1,hourCycle:'h23'});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const validId=value=>typeof value==='string'&&UUID.test(value);
export const newId=()=>crypto.randomUUID();
export const validRevision=value=>Number.isSafeInteger(value)&&value>=0;
const positiveRevision=value=>validRevision(value)&&value>0;
export class DataError extends Error{
  constructor(code,message){super(message);this.name='DataError';this.code=code;}
}
const fail=(code,message)=>{throw new DataError(code,message);};
const text=(v,max,{required=false}={})=>typeof v==='string'&&v.length<=max&&(!required||(v.trim()===v&&v.length>0));
const color=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v);
const local=v=>{try{return normalizeLocalDateTime(v)===v;}catch{return false;}};
const disamb=v=>['reject','earlier','later'].includes(v);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const unique=(arr,validate,max)=>Array.isArray(arr)&&arr.length<=max&&arr.every(validate)&&new Set(arr).size===arr.length;
const validExternal=v=>v===null||shape(v,['source','sourceId'],['calendarSourceId'])&&
  typeof v.source==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(v.source)&&text(v.sourceId,512,{required:true})&&
  (!Object.hasOwn(v,'calendarSourceId')||text(v.calendarSourceId,512,{required:true}));

export function allDayTiming(startDate,endDateExclusive){
  const timing={kind:'all-day',startDate,endDateExclusive};
  if(!validTiming(timing))fail('invalid-range','All-day end date must be after the start date (exclusive).');
  return timing;
}
export function timedTiming({timeZone,startLocal,endLocal,startDisambiguation='reject',endDisambiguation='reject'}){
  const start=resolveLocalDateTime(startLocal,timeZone,startDisambiguation);
  const end=resolveLocalDateTime(endLocal,timeZone,endDisambiguation);
  const timing={kind:'timed',timeZone,startLocal:start.local,endLocal:end.local,
    startInstant:start.instant,endInstant:end.instant,startDisambiguation,endDisambiguation};
  if(!validTiming(timing))fail('invalid-range','Timed event end must be after its start.');
  return timing;
}
export function validTiming(v,{verifyZone=false}={}){
  if(v?.kind==='all-day'){
    return shape(v,['kind','startDate','endDateExclusive'])&&validCivilDate(v.startDate)&&validCivilDate(v.endDateExclusive)&&v.startDate<v.endDateExclusive;
  }
  if(v?.kind!=='timed'||!shape(v,['kind','timeZone','startLocal','endLocal','startInstant','endInstant','startDisambiguation','endDisambiguation'])||
    !validTimeZone(v.timeZone)||!local(v.startLocal)||!local(v.endLocal)||
    !validInstant(v.startInstant)||!validInstant(v.endInstant)||v.startInstant>=v.endInstant||
    !disamb(v.startDisambiguation)||!disamb(v.endDisambiguation))return false;
  // Validate against current tzdata on writes/import. Stored wall time and
  // instant are retained on reads even if a future IANA data revision changes.
  if(verifyZone){
    try{
      return resolveLocalDateTime(v.startLocal,v.timeZone,v.startDisambiguation).instant===v.startInstant&&
        resolveLocalDateTime(v.endLocal,v.timeZone,v.endDisambiguation).instant===v.endInstant;
    }catch{return false;}
  }
  return true;
}
const weekdays=['MO','TU','WE','TH','FR','SA','SU'];
const byDay=v=>{
  if(typeof v!=='string')return false;
  if(weekdays.includes(v))return true;
  const m=/^(-?[1-9]\d?)(MO|TU|WE|TH|FR|SA|SU)$/.exec(v);
  return !!m&&Math.abs(Number(m[1]))<=53;
};
const nonzero=(min,max)=>v=>int(v,min,max)&&v!==0;
export function recurrenceRule({frequency,interval=1,weekStart='MO',byDay=[],byMonthDay=[],byMonth=[],bySetPos=[],end={kind:'never'}}){
  return {frequency,interval,weekStart,byDay:[...byDay],byMonthDay:[...byMonthDay],byMonth:[...byMonth],bySetPos:[...bySetPos],end:{...end}};
}
export function validRecurrence(r,timing){
  if(r===null)return true;
  if(!shape(r,['frequency','interval','weekStart','byDay','byMonthDay','byMonth','bySetPos','end'])||
    !['daily','weekly','monthly','yearly'].includes(r.frequency)||!int(r.interval,1,366)||!weekdays.includes(r.weekStart)||
    !unique(r.byDay,byDay,14)||!unique(r.byMonthDay,nonzero(-31,31),62)||
    !unique(r.byMonth,v=>int(v,1,12),12)||!unique(r.bySetPos,nonzero(-366,366),32))return false;
  if(r.byDay.some(v=>!weekdays.includes(v))&&!['monthly','yearly'].includes(r.frequency))return false;
  if(r.frequency==='weekly'&&r.byMonthDay.length)return false;
  if(r.bySetPos.length&&!r.byDay.length&&!r.byMonthDay.length&&!r.byMonth.length)return false;
  const e=r.end;
  if(e?.kind==='never')return shape(e,['kind']);
  if(e?.kind==='count')return shape(e,['kind','count'])&&int(e.count,1,100000);
  if(e?.kind!=='until'||!shape(e,['kind','value']))return false;
  return timing.kind==='all-day'?validCivilDate(e.value)&&e.value>=timing.startDate:
    validInstant(e.value)&&e.value>=timing.startInstant;
}
export function validReminders(v){
  return Array.isArray(v)&&v.length<=20&&v.every(x=>shape(x,['id','minutesBefore'])&&validId(x.id)&&int(x.minutesBefore,0,525600))&&
    new Set(v.map(x=>x.id)).size===v.length;
}
export const calendarFields=['id','name','color','description','external'];
export const eventFields=['id','calendarId','title','description','location','timing','recurrence','reminders','external'];
export const exceptionFields=['id','seriesId','occurrenceKey','kind','override'];
const metaFields=['schemaVersion','revision','createdAt','updatedAt'];
const metadata=v=>v.schemaVersion===DATA_VERSION&&positiveRevision(v.revision)&&validInstant(v.createdAt)&&validInstant(v.updatedAt)&&v.updatedAt>=v.createdAt;
const calendarContent=v=>validId(v.id)&&text(v.name,120,{required:true})&&color(v.color)&&text(v.description,2000)&&validExternal(v.external);
const eventContent=(v,options)=>validId(v.id)&&validId(v.calendarId)&&validOccurrenceContent(v,options)&&validRecurrence(v.recurrence,v.timing)&&validExternal(v.external);
function validOccurrenceContent(v,options){
  return text(v.title,240,{required:true})&&text(v.description,20000)&&text(v.location,2000)&&validTiming(v.timing,options)&&validReminders(v.reminders);
}
const exceptionContent=(v,options)=>validId(v.id)&&validId(v.seriesId)&&(validCivilDate(v.occurrenceKey)||local(v.occurrenceKey))&&
  (v.kind==='cancel'&&v.override===null||v.kind==='override'&&shape(v.override,['title','description','location','timing','reminders'])&&validOccurrenceContent(v.override,options));
const checks={calendars:[calendarFields,calendarContent],events:[eventFields,eventContent],exceptions:[exceptionFields,exceptionContent]};
export function validDraft(store,v,options={verifyZone:true}){
  const check=Object.hasOwn(checks,store)?checks[store]:null;
  return !!check&&shape(v,check[0])&&check[1](v,options);
}
export function validRecord(store,v,options={verifyZone:false}){
  const check=Object.hasOwn(checks,store)?checks[store]:null;
  return !!check&&shape(v,[...check[0],...metaFields])&&metadata(v)&&check[1](v,options);
}
export function makeCalendar({id=newId(),name,color,description='',external=null}){
  const v={id,name,color,description,external};
  if(!validDraft('calendars',v))fail('invalid-calendar','Invalid calendar record.');
  return v;
}
export function makeEvent({id=newId(),calendarId,title,description='',location='',timing,recurrence=null,reminders=[],external=null}){
  const v={id,calendarId,title,description,location,timing,recurrence,reminders,external};
  if(!validDraft('events',v))fail('invalid-event','Invalid event record.');
  return v;
}
export function makeException({id=newId(),seriesId,occurrenceKey,kind,override=null}){
  const v={id,seriesId,occurrenceKey,kind,override};
  if(!validDraft('exceptions',v))fail('invalid-exception','Invalid recurrence exception.');
  return v;
}
export function validExceptionLink(exception,series){
  if(!series||series.id!==exception.seriesId||!series.recurrence)return false;
  const timing=series.timing;
  if(!(timing.kind==='all-day'?validCivilDate(exception.occurrenceKey)&&exception.occurrenceKey>=timing.startDate:
    local(exception.occurrenceKey)&&exception.occurrenceKey>=timing.startLocal))return false;
  try{return !!occurrenceInfo(series,exception.occurrenceKey);}catch{return false;}
}
export function recordFromDraft(store,draft,current,revision,now){
  if(!validDraft(store,draft)||!positiveRevision(revision)||!validInstant(now))fail('invalid-record','Invalid record or revision.');
  const record={...structuredClone(draft),schemaVersion:DATA_VERSION,revision,
    createdAt:current?.createdAt??now,updatedAt:current&&current.updatedAt>now?current.updatedAt:now};
  if(!validRecord(store,record))fail('invalid-record','Invalid record.');
  return record;
}
export const validMeta=v=>shape(v,['id','schemaVersion','revision'])&&v.id==='state'&&v.schemaVersion===DATA_VERSION&&validRevision(v.revision);
export function validSnapshot(data,options={verifyZone:false}){
  if(!shape(data,RECORD_STORES))return false;
  for(const store of RECORD_STORES){
    const records=data[store];
    if(!Array.isArray(records)||records.length>SNAPSHOT_LIMITS[store]||!records.every(v=>validRecord(store,v,options))||
      new Set(records.map(v=>v.id)).size!==records.length)return false;
  }
  const calendars=new Set(data.calendars.map(v=>v.id)),events=new Map(data.events.map(v=>[v.id,v]));
  if(data.events.some(v=>!calendars.has(v.calendarId)))return false;
  const occurrences=new Set();
  for(const exception of data.exceptions){
    if(!validExceptionLink(exception,events.get(exception.seriesId)))return false;
    const key=exception.seriesId+'|'+exception.occurrenceKey;
    if(occurrences.has(key))return false;
    occurrences.add(key);
  }
  return true;
}
