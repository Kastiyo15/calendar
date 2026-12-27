import {addCivilDays,validCivilDate,instantToLocal,possibleInstants,formatCivilDate} from '../data/dates.js';
import {DataError,validTiming,eventFields} from '../data/model.js';
import {supportedDate} from './schedule-model.js';

export const SNAP_MINUTES=15;
const MINUTE=60000,DAY=86400000;
const fail=(code,message)=>{throw new DataError(code,message);};
const utcDate=date=>Date.parse(date+'T00:00:00Z');
const dayDelta=(from,to)=>Math.round((utcDate(to)-utcDate(from))/DAY);
const wallEpoch=local=>Date.parse(local+'Z');
const wallString=epoch=>new Date(epoch).toISOString().slice(0,19);
export const sameTiming=(a,b)=>!!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k]);
function wallInstant(local,zone,oldInstant=null){
  // An unchanged endpoint keeps its exact stored instant, including a fold.
  if(oldInstant&&instantToLocal(oldInstant,zone)===local)return oldInstant;
  let options;try{options=possibleInstants(local,zone);}catch{fail('invalid-target','That time is outside the supported calendar range.');}
  if(!options.length)fail('clock-gap','That wall-clock time does not exist.');
  if(options.length>1)fail('clock-fold','That time occurs twice. Use the event editor to choose an occurrence.');
  return options[0];
}
function eventEndpoint(instant,zone,original,prefix){
  const local=instantToLocal(instant,zone),options=possibleInstants(local,zone);
  if(!options.includes(instant))fail('timezone-review','Time-zone rules changed. Review this event in the editor.');
  const choice=options.length>1?(options[0]===instant?'earlier':'later'):
    original[prefix+'Instant']===instant&&original[prefix+'Local']===local?original[prefix+'Disambiguation']:'reject';
  return {local,choice};
}
function newTimed(t,start,end){
  if(start>=end)fail('invalid-range','End time must be after start time.');
  const a=eventEndpoint(start,t.timeZone,t,'start'),b=eventEndpoint(end,t.timeZone,t,'end');
  const timing={kind:'timed',timeZone:t.timeZone,startLocal:a.local,endLocal:b.local,startInstant:start,endInstant:end,
    startDisambiguation:a.choice,endDisambiguation:b.choice};
  if(!validTiming(timing,{verifyZone:true}))fail('invalid-target','This time range is not supported. Use the event editor.');
  return timing;
}
export function displayDates(timing,zone){
  if(timing.kind==='all-day')return {start:timing.startDate,last:addCivilDays(timing.endDateExclusive,-1)};
  return {start:instantToLocal(timing.startInstant,zone).slice(0,10),
    last:instantToLocal(new Date(Date.parse(timing.endInstant)-1).toISOString(),zone).slice(0,10)};
}
export function dragLabel(timing,zone){
  const fmt=date=>formatCivilDate(date,{weekday:'short',day:'numeric',month:'short'});
  if(timing.kind==='all-day'){
    const {start,last}=displayDates(timing,zone);return fmt(start)+(start===last?'':' – '+fmt(last))+' · All day';
  }
  const a=instantToLocal(timing.startInstant,zone),b=instantToLocal(timing.endInstant,zone);
  return fmt(a.slice(0,10))+' · '+a.slice(11,16)+' – '+(a.slice(0,10)===b.slice(0,10)?'':fmt(b.slice(0,10))+' · ')+b.slice(11,16);
}
export function proposeDrag(timing,{mode='move',surface,origin,target,zone}){
  if(!['move','start','end'].includes(mode)||!['date','timed'].includes(surface)||!origin||!target||
    !validCivilDate(origin.date)||!supportedDate(target.date))fail('invalid-target','Drop on a visible calendar date or time slot.');
  const delta=dayDelta(origin.date,target.date);
  let result=timing;
  if(timing.kind==='all-day'){
    if(surface!=='date')fail('invalid-target','Drop all-day events in the all-day row.');
    if(delta!==0){
      const startDate=mode==='end'?timing.startDate:addCivilDays(timing.startDate,delta);
      const endDateExclusive=mode==='start'?timing.endDateExclusive:addCivilDays(timing.endDateExclusive,delta);
      result={kind:'all-day',startDate,endDateExclusive};
      if(!validTiming(result))fail('invalid-range','An all-day event must last at least one day.');
    }
  }else if(surface==='date'){
    if(mode!=='move')fail('invalid-target','Resize timed events in Week or Day.');
    if(delta!==0){
      const first=instantToLocal(timing.startInstant,zone);
      const local=addCivilDays(first.slice(0,10),delta)+first.slice(10);
      const start=wallInstant(local,zone,timing.startInstant),end=new Date(Date.parse(start)+Date.parse(timing.endInstant)-Date.parse(timing.startInstant)).toISOString();
      result=newTimed(timing,start,end);
    }
  }else{
    if(!Number.isFinite(origin.minute)||!Number.isFinite(target.minute)||origin.minute<0||origin.minute>1440||target.minute<0||target.minute>1440)
      fail('invalid-target','Drop on a time slot.');
    const minutes=delta*1440+target.minute-origin.minute;
    if(Math.abs(minutes)>=.05){
      const old=mode==='end'?timing.endInstant:timing.startInstant;
      const wall=wallEpoch(instantToLocal(old,zone));
      // Round the destination endpoint, not just the pointer displacement.
      const snapped=Math.round((wall+minutes*MINUTE)/(SNAP_MINUTES*MINUTE))*SNAP_MINUTES*MINUTE;
      const local=wallString(snapped);
      const changed=wallInstant(local,zone,old);
      if(changed!==old){
        let start=timing.startInstant,end=timing.endInstant;
        if(mode==='move'){
          start=changed;end=new Date(Date.parse(start)+Date.parse(timing.endInstant)-Date.parse(timing.startInstant)).toISOString();
        }else if(mode==='start')start=changed;else end=changed;
        if(mode!=='move'&&Date.parse(end)-Date.parse(start)<SNAP_MINUTES*MINUTE)
          fail('invalid-range','Resize to at least 15 minutes.');
        result=newTimed(timing,start,end);
      }
    }
  }
  const dates=displayDates(result,zone);
  if(!supportedDate(dates.start)||!supportedDate(dates.last))fail('invalid-target','That event would be outside the supported calendar range.');
  return {timing:result,changed:!sameTiming(result,timing),label:dragLabel(result,zone),...dates};
}

// The pointer gesture never edits a record itself. Commit exactly one timing
// change using the revision captured by the projection at pointer-down.
export async function commitEventTiming(repo,event,timing){
  if(!repo||!validTiming(timing,{verifyZone:true})||timing.kind!==event.timing.kind)fail('invalid-target','The event could not be rescheduled.');
  if(sameTiming(event.timing,timing))return null;
  if(!Number.isSafeInteger(event.revision)||event.revision<1)fail('conflict','Refresh the calendar before moving this event.');
  if(event.seriesId){
    const ctx=await repo.getSeriesContext(event.seriesId,event.occurrenceKey),exception=ctx.exception;
    const original=exception?.kind==='override'?exception.override:{...ctx.series,timing:ctx.info.timing};
    if(ctx.series.revision!==event.revision||(exception?.revision??null)!==(event.exceptionRevision??null)||
      exception?.kind==='cancel'||!sameTiming(original.timing,event.timing))
      fail('conflict','This occurrence changed in another tab. Refresh before moving it.');
    const override=Object.fromEntries(['title','description','location','reminders'].map(k=>[k,original[k]]));override.timing=timing;
    await repo.saveOccurrence(event.seriesId,event.occurrenceKey,{override,expectedSeriesRevision:event.revision,expectedExceptionRevision:event.exceptionRevision??null});
    return {...ctx.series,...override,recurrence:null};
  }
  const original=await repo.get('events',event.id);
  if(!original||original.revision!==event.revision||original.recurrence||!sameTiming(original.timing,event.timing))
    fail('conflict','This event changed in another tab. Refresh before moving it.');
  const draft=Object.fromEntries(eventFields.map(k=>[k,original[k]]));draft.timing=timing;
  return repo.save('events',draft,{expectedRevision:event.revision});
}
