// CAL-8 recurrence engine. Date candidates are generated in civil calendar
// periods, then timed endpoints are resolved independently in the series zone.
// Supported RRULE subset is exactly the fields reserved by schema v1.
import {addCivilDays,daysInMonth,isoWeekday,startOfWeek,parseCivilDate,civilDate,validCivilDate,possibleInstants,instantToLocal} from './dates.js';

const WD=['MO','TU','WE','TH','FR','SA','SU'],DAY=86400000;
const MAX_WORK=350000,MAX_RESULTS=5000,MAX_TIMED_RESOLVES=10000;
const dateOf=key=>key.slice(0,10);
const atMidnight=d=>Date.parse(d+'T00:00:00Z');
const dayDiff=(a,b)=>Math.round((atMidnight(b)-atMidnight(a))/DAY);
const safeAdd=(d,n)=>{try{return addCivilDays(d,n);}catch{return n<0?'0001-01-01':'9999-12-31';}};
const anchorKey=s=>s.timing.kind==='all-day'?s.timing.startDate:s.timing.startLocal;
const parts=d=>parseCivilDate(d);
const monthIndex=d=>{const p=parts(d);return (p.year-1)*12+p.month-1;};
const dateAtMonth=(index,day=1)=>{
  if(index<0||index>=9999*12)return null;
  const y=Math.floor(index/12)+1,m=index%12+1;
  return day<=daysInMonth(y,m)?civilDate(y,m,day):null;
};
const weekday=d=>WD[isoWeekday(d)-1];
const ordinal=v=>v.length>2?Number(v.slice(0,-2)):null;
const error=message=>Object.assign(new RangeError(message),{code:'recurrence-limit'});
function matchByDay(d,r){
  if(!r.byDay.length)return true;
  const {year,month,day}=parts(d);
  return r.byDay.some(value=>{
    if(value.slice(-2)!==weekday(d))return false;
    const n=ordinal(value);if(n===null)return true;
    // YEARLY without BYMONTH uses ordinal within the year; otherwise within month.
    const yearly=r.frequency==='yearly'&&!r.byMonth.length;
    const position=yearly?dayDiff(civilDate(year,1,1),d)+1:day;
    const length=yearly?dayDiff(civilDate(year,1,1),civilDate(year,12,31))+1:daysInMonth(year,month);
    return n>0?Math.floor((position-1)/7)+1===n:-(Math.floor((length-position)/7)+1)===n;
  });
}
function matches(d,r){
  const {month,day,year}=parts(d);
  return (!r.byMonth.length||r.byMonth.includes(month))&&
    (!r.byMonthDay.length||r.byMonthDay.some(n=>(n>0?n:daysInMonth(year,month)+n+1)===day))&&matchByDay(d,r);
}
function selectPositions(dates,positions){
  if(!positions.length)return dates;
  return [...new Set(positions.map(n=>dates[n>0?n-1:dates.length+n]).filter(Boolean))].sort();
}
function periodStart(anchor,r,n){
  const i=n*r.interval;
  try{
    if(r.frequency==='daily')return addCivilDays(anchor,i);
    if(r.frequency==='weekly')return addCivilDays(startOfWeek(anchor,WD.indexOf(r.weekStart)+1),i*7);
    if(r.frequency==='monthly')return dateAtMonth(monthIndex(anchor)+i);
    const y=parts(anchor).year+i;return y<=9999?civilDate(y,1,1):null;
  }catch{return null;}
}
function firstPeriod(anchor,r,lower){
  if(lower<=anchor)return 0;
  const difference=r.frequency==='daily'?dayDiff(anchor,lower):r.frequency==='weekly'?Math.floor(dayDiff(periodStart(anchor,r,0),lower)/7):
    r.frequency==='monthly'?monthIndex(lower)-monthIndex(anchor):parts(lower).year-parts(anchor).year;
  return Math.max(0,Math.floor(difference/r.interval)-1);
}
function candidates(anchor,r,start,work){
  const a=parts(anchor),p=parts(start);let dates=[];
  function add(d){if(d){if(++work.count>MAX_WORK)throw error('This repeat rule requires too many calculations. Narrow the date range or shorten the series.');if(matches(d,r))dates.push(d);}}
  if(r.frequency==='daily')add(start);
  else if(r.frequency==='weekly'){
    const days=r.byDay.length?r.byDay:[weekday(anchor)];
    for(let i=0;i<7;i++){const d=safeAdd(start,i);if(days.includes(weekday(d)))add(d);}
  }else{
    let months=r.frequency==='monthly'?[p.month]:r.byMonth.length?r.byMonth:
      (r.byDay.length||r.byMonthDay.length?Array.from({length:12},(_,i)=>i+1):[a.month]);
    for(const month of [...months].sort((x,y)=>x-y)){
      if(r.byMonth.length&&!r.byMonth.includes(month))continue;
      if(!r.byDay.length&&!r.byMonthDay.length){if(a.day<=daysInMonth(p.year,month))add(civilDate(p.year,month,a.day));}
      else for(let day=1;day<=daysInMonth(p.year,month);day++)add(civilDate(p.year,month,day));
    }
  }
  return selectPositions([...new Set(dates)].sort(),r.bySetPos);
}
function resolve(local,zone,choice){
  const options=possibleInstants(local,zone);
  if(!options.length)return null;
  const selected=choice==='later'?'later':options.length>1?'earlier':choice;
  return {instant:selected==='later'?options.at(-1):options[0],choice:selected};
}
export function occurrenceTiming(series,key){
  const t=series.timing,anchor=anchorKey(series);
  if(key===anchor)return {...t};
  const date=dateOf(key),start=dateOf(anchor);
  if(t.kind==='all-day'){
    let end;try{end=addCivilDays(date,dayDiff(start,t.endDateExclusive));}catch{return null;}
    return {kind:'all-day',startDate:date,endDateExclusive:end};
  }
  const startLocal=date+t.startLocal.slice(10);
  let endLocal;try{endLocal=addCivilDays(date,dayDiff(start,dateOf(t.endLocal)))+t.endLocal.slice(10);}catch{return null;}
  const a=resolve(startLocal,t.timeZone,t.startDisambiguation),b=resolve(endLocal,t.timeZone,t.endDisambiguation);
  // A skipped wall time has no exact instant. Omit that occurrence rather than
  // silently shifting it. Future ambiguous folds default to the first instant
  // unless an explicit later choice was stored on the series.
  if(!a||!b||a.instant>=b.instant)return null;
  return {kind:'timed',timeZone:t.timeZone,startLocal,endLocal,startInstant:a.instant,endInstant:b.instant,startDisambiguation:a.choice,endDisambiguation:b.choice};
}
const withinEnd=(r,t,key)=>r.end.kind!=='until'||(t.kind==='all-day'?key:t.startInstant)<=r.end.value;
function endDate(series){
  const r=series.recurrence;if(r.end.kind!=='until')return '9999-12-31';
  if(series.timing.kind==='all-day')return r.end.value;
  return safeAdd(instantToLocal(r.end.value,series.timing.timeZone).slice(0,10),1);
}
// Enumerate keys on/after lower through upper inclusive. DTSTART is always
// retained as the first occurrence even for an imported mismatched BY rule.
export function occurrencesBetween(series,lower,upper,{limit=MAX_RESULTS}={}){
  if(!series.recurrence||!validCivilDate(lower)||!validCivilDate(upper)||lower>upper)return [];
  const anchor=anchorKey(series),start=dateOf(anchor),r=series.recurrence;
  if(upper<start)return [];
  upper=upper<endDate(series)?upper:endDate(series);
  if(upper<lower||upper<start)return [];
  const work={count:0,timed:0},results=[];
  const countLimited=r.end.kind==='count';
  let number=0;
  const push=(key,timing)=>{
    if(!timing||!withinEnd(r,timing,key))return false;
    number++;
    if(countLimited&&number>r.end.count)return true;
    if(dateOf(key)>=lower&&dateOf(key)<=upper){
      if(results.length>=limit)throw error('Too many recurring occurrences in this date range. Narrow the range.');
      results.push({key,timing,ordinal:countLimited?number:null});
    }
    return countLimited&&number===r.end.count;
  };
  if(push(anchor,series.timing))return results;
  let n=countLimited?0:firstPeriod(start,r,lower);
  for(;;n++){
    if(++work.count>MAX_WORK)throw error('This repeating series exceeds the calculation limit.');
    const period=periodStart(start,r,n);if(!period||period>upper)break;
    for(const day of candidates(start,r,period,work)){
      if(day<=start||day>upper||(!countLimited&&day<lower))continue;
      const key=series.timing.kind==='all-day'?day:day+anchor.slice(10);
      if(series.timing.kind==='timed'&&++work.timed>MAX_TIMED_RESOLVES)throw error('This timed series has too many historical occurrences to calculate safely. Use a shorter series or date range.');
      if(push(key,occurrenceTiming(series,key)))return results;
    }
  }
  return results;
}
export function occurrenceInfo(series,key){
  if(!series?.recurrence||typeof key!=='string')return null;
  const d=dateOf(key);if(!validCivilDate(d)||key<anchorKey(series))return null;
  return occurrencesBetween(series,d,d).find(x=>x.key===key)??null;
}
export function occurrenceLookback(series){
  const t=series.timing;
  return Math.max(0,dayDiff(dateOf(anchorKey(series)),t.kind==='all-day'?t.endDateExclusive:dateOf(t.endLocal)))+3;
}
export function expandSeries(series,exceptions,startDate,endDateExclusive){
  // Device and series time zones may differ by up to two civil days.
  const lower=safeAdd(startDate,-occurrenceLookback(series)-2),upper=safeAdd(endDateExclusive,2);
  const byKey=new Map(exceptions.map(x=>[x.occurrenceKey,x]));
  const out=[];
  const emit=(key,timing,exception)=>{
    if(exception?.kind==='cancel')return;
    const override=exception?.override;
    out.push({...series,...(override??{}),timing:override?.timing??timing,recurrence:null,
      id:series.id+'|'+key,seriesId:series.id,occurrenceKey:key,isRecurring:true,exceptionRevision:exception?.revision??null});
  };
  for(const occurrence of occurrencesBetween(series,lower,upper)){
    const exception=byKey.get(occurrence.key);byKey.delete(occurrence.key);
    emit(occurrence.key,occurrence.timing,exception);
  }
  // Moved overrides can land in this window even when their original key is distant.
  for(const exception of byKey.values())if(exception.kind==='override'){
    const t=exception.override.timing,start=t.kind==='all-day'?t.startDate:t.startInstant.slice(0,10),end=t.kind==='all-day'?t.endDateExclusive:t.endInstant.slice(0,10);
    if(start<=upper&&end>=safeAdd(startDate,-2)&&occurrenceInfo(series,exception.occurrenceKey))emit(exception.occurrenceKey,t,exception);
  }
  return out;
}
export function originalKey(series){return anchorKey(series);}
export function truncatedRule(series,key,info=occurrenceInfo(series,key)){
  if(!info||key===anchorKey(series))return null;
  const end=series.recurrence.end.kind==='count'?{kind:'count',count:info.ordinal-1}:
    {kind:'until',value:series.timing.kind==='all-day'?addCivilDays(dateOf(key),-1):new Date(Date.parse(info.timing.startInstant)-1).toISOString()};
  return {...series.recurrence,end};
}
export function remainingRule(series,key,info=occurrenceInfo(series,key)){
  if(!info)return null;
  const r=series.recurrence;
  return r.end.kind==='count'?{...r,end:{kind:'count',count:r.end.count-info.ordinal+1}}:structuredClone(r);
}
