import {createLocalStore,withAppLock} from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
import {shape} from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import {validId,newId} from '../data/model.js';
import {addCivilDays,validCivilDate} from '../data/dates.js';
import {eventDraftFromForm} from './editor-model.js';
import {newReminder} from './reminder-model.js';
import {repeatDefaults} from './repeat-model.js';

const fields=['id','title','location','description','allDay','dayOffset','startTime','endTime','reminderMinutes'];
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v);
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validTemplate(v){
  return shape(v,fields)&&validId(v.id)&&text(v.title,240)&&!!v.title.trim()&&text(v.location,2000)&&text(v.description,20000)&&
    typeof v.allDay==='boolean'&&integer(v.dayOffset,0,365)&&time(v.startTime)&&time(v.endTime)&&
    Array.isArray(v.reminderMinutes)&&v.reminderMinutes.length<=20&&v.reminderMinutes.every(n=>integer(n,0,525600))&&new Set(v.reminderMinutes).size===v.reminderMinutes.length;
}
export const validTemplates=v=>Array.isArray(v)&&v.length<=12&&v.every(validTemplate)&&new Set(v.map(x=>x.id)).size===v.length;
export function templateFromForm(form){
  const record=eventDraftFromForm(form),offset=Math.round((Date.parse(form.endDate+'T00:00:00Z')-Date.parse(form.startDate+'T00:00:00Z'))/86400000);
  const draft={id:newId(),title:record.title,location:record.location,description:record.description,allDay:form.allDay,dayOffset:offset,
    startTime:form.allDay?'09:00':form.startTime,endTime:form.allDay?'10:00':form.endTime,reminderMinutes:record.reminders.map(r=>r.minutesBefore)};
  if(!validTemplate(draft))throw Error('Templates support event spans up to 366 days and valid event details.');
  return draft;
}
export function applyTemplate(form,template){
  if(!validTemplate(template)||!validCivilDate(form.startDate))throw Error('Choose a valid template and start date.');
  // The current calendar, selected date and zone remain authoritative. Wall
  // times are reviewed on the new date; fold choices and recurrence are reset.
  return {...form,...repeatDefaults(),title:template.title,location:template.location,description:template.description,
    allDay:template.allDay,endDate:addCivilDays(form.startDate,template.dayOffset),
    startTime:template.startTime,endTime:template.endTime,startDisambiguation:'reject',endDisambiguation:'reject',
    reminders:template.reminderMinutes.map(newReminder)};
}
export function createTemplates({storage,locks}={}){
  const store=createLocalStore({appId:'calendar',purpose:'event-templates',validate:validTemplates,maxBytes:131072,...(storage?{storage}:{})});
  const read=()=>{const r=store.read();return r.ok?{ok:true,value:r.missing?[]:r.value,raw:r.raw}:r;};
  async function change(fn){
    try{return await withAppLock('calendar','event-templates',()=>{
      const before=read();if(!before.ok)return before;
      const next=fn(before.value);if(!next)return {ok:false,reason:'missing-or-limit'};
      return store.write(next,{expectedRaw:before.raw??null});
    },locks===undefined?{}:{locks});}catch{return {ok:false,reason:'coordination-unavailable'};}
  }
  return {read,key:store.key,add:template=>change(items=>items.length<12&&validTemplate(template)?[...items,template]:null),
    remove:id=>change(items=>items.some(x=>x.id===id)?items.filter(x=>x.id!==id):null)};
}
