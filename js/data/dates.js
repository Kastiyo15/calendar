// Civil dates and explicit-zone wall time. No implicit local Date parsing.
export class DateValueError extends RangeError {
  constructor(code,message){super(message);this.name='DateValueError';this.code=code;}
}
const fail=(code,message)=>{throw new DateValueError(code,message);};
const pad=(n,w=2)=>String(n).padStart(w,'0');
const DAY=86400000;
const dateRE=/^(\d{4})-(\d{2})-(\d{2})$/;
const localRE=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const instantRE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function isLeapYear(year){
  if(!Number.isInteger(year)||year<1||year>9999)fail('invalid-year','Year must be between 1 and 9999.');
  return year%4===0&&(year%100!==0||year%400===0);
}
export function daysInMonth(year,month){
  if(!Number.isInteger(month)||month<1||month>12)fail('invalid-month','Invalid month.');
  return [31,isLeapYear(year)?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
}
export function parseCivilDate(value){
  const match=typeof value==='string'&&dateRE.exec(value);
  if(!match)fail('invalid-date','Use YYYY-MM-DD.');
  const [,y,m,d]=match,year=Number(y),month=Number(m),day=Number(d);
  if(year<1||month<1||month>12||day<1||day>daysInMonth(year,month))fail('invalid-date','Invalid calendar date.');
  return {year,month,day};
}
export function civilDate(year,month,day){
  if(![year,month,day].every(Number.isInteger))fail('invalid-date','Invalid calendar date.');
  const value=pad(year,4)+'-'+pad(month)+'-'+pad(day);
  parseCivilDate(value);return value;
}
export function validCivilDate(value){try{parseCivilDate(value);return true;}catch{return false;}}
function utcFromParts({year,month,day,hour=0,minute=0,second=0}){
  // setUTCFullYear avoids Date.UTC's special handling of years 0–99.
  const date=new Date(0);date.setUTCFullYear(year,month-1,day);date.setUTCHours(hour,minute,second,0);
  return date.getTime();
}
const civilFromUTC=ms=>{
  const d=new Date(ms);
  return civilDate(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate());
};
export function addCivilDays(value,count){
  if(!Number.isSafeInteger(count))fail('invalid-offset','Day offset must be an integer.');
  return civilFromUTC(utcFromParts(parseCivilDate(value))+count*DAY);
}
export function addCivilMonths(value,count){
  if(!Number.isSafeInteger(count))fail('invalid-offset','Month offset must be an integer.');
  const {year,month,day}=parseCivilDate(value),index=(year-1)*12+month-1+count;
  if(index<0||index>=9999*12)fail('invalid-date','Date is outside the supported range.');
  const y=Math.floor(index/12)+1,m=index%12+1;
  return civilDate(y,m,Math.min(day,daysInMonth(y,m)));
}
export function isoWeekday(value){
  return (new Date(utcFromParts(parseCivilDate(value))).getUTCDay()+6)%7+1;
}
export function startOfWeek(value,weekStart=1){
  if(!Number.isInteger(weekStart)||weekStart<1||weekStart>7)fail('invalid-week-start','Week start must be 1–7 (Monday–Sunday).');
  return addCivilDays(value,-((isoWeekday(value)-weekStart+7)%7));
}
export function formatCivilDate(value,options={day:'numeric',month:'long',year:'numeric'},locale='en-GB'){
  return new Intl.DateTimeFormat(locale,{...options,timeZone:'UTC',calendar:'gregory'}).format(utcFromParts(parseCivilDate(value)));
}
export function parseLocalDateTime(value){
  const match=typeof value==='string'&&localRE.exec(value);
  if(!match)fail('invalid-local-time','Use YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss.');
  const [,date,h,m,s='00']=match,hour=Number(h),minute=Number(m),second=Number(s);
  if(hour>23||minute>59||second>59)fail('invalid-local-time','Invalid wall-clock time.');
  return {...parseCivilDate(date),hour,minute,second};
}
const localString=p=>civilDate(p.year,p.month,p.day)+'T'+pad(p.hour)+':'+pad(p.minute)+':'+pad(p.second);
export const normalizeLocalDateTime=value=>localString(parseLocalDateTime(value));
export function addLocalDays(value,count){
  const local=normalizeLocalDateTime(value);
  return addCivilDays(local.slice(0,10),count)+local.slice(10);
}
export function parseInstant(value){
  if(typeof value!=='string'||!instantRE.test(value))fail('invalid-instant','Use a canonical UTC instant with milliseconds.');
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())||date.toISOString()!==value||value.startsWith('0000-'))fail('invalid-instant','Invalid UTC instant.');
  return date.getTime();
}
export function validInstant(value){try{parseInstant(value);return true;}catch{return false;}}

// Use the host's bundled IANA database (Intl), not fixed offsets or network services.
// Cache formatters and day-level offset candidates; keep the cache bounded.
const formatters=new Map(),offsetCache=new Map(),sampledOffsets=new Map();
function cachePut(cache,key,value,limit){
  if(cache.size>=limit)cache.delete(cache.keys().next().value);
  cache.set(key,value);return value;
}
function zoneFormatter(zone){
  if(typeof zone!=='string'||zone.length>100||!/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(zone))
    fail('invalid-time-zone','Choose an IANA time zone.');
  if(formatters.has(zone))return formatters.get(zone);
  try{
    return cachePut(formatters,zone,new Intl.DateTimeFormat('en-GB-u-ca-iso8601-nu-latn',{
      timeZone:zone,calendar:'iso8601',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',era:'short'
    }),64);
  }catch{fail('invalid-time-zone','Time zone is not supported by this browser.');}
}
export function validTimeZone(zone){try{zoneFormatter(zone);return true;}catch{return false;}}
export function browserTimeZone(){const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;return validTimeZone(zone)?zone:'UTC';}
function zoneParts(ms,zone){
  const p=Object.fromEntries(zoneFormatter(zone).formatToParts(ms).map(x=>[x.type,x.value]));
  const year=Number(p.year);
  return {year:/^b/i.test(p.era)?1-year:year,month:Number(p.month),day:Number(p.day),
    hour:Number(p.hour),minute:Number(p.minute),second:Number(p.second)};
}
export function instantToLocal(value,zone){return localString(zoneParts(parseInstant(value),zone));}
export function civilDateInZone(value,zone){return instantToLocal(value,zone).slice(0,10);}
export function todayInZone(zone=browserTimeZone(),now=new Date()){
  return civilDateInZone(now.toISOString(),zone);
}
export function formatInstant(value,zone,options={dateStyle:'medium',timeStyle:'short'},locale='en-GB'){
  zoneFormatter(zone);
  return new Intl.DateTimeFormat(locale,{hourCycle:'h23',...options,timeZone:zone,calendar:'gregory'}).format(parseInstant(value));
}
function dayOffsets(local,zone){
  const key=zone+'|'+local.slice(0,10);
  if(offsetCache.has(key))return offsetCache.get(key);
  const naive=utcFromParts(parseCivilDate(local.slice(0,10)));
  const offsets=new Set();
  // Sample every hour over five days around the civil day. This covers modern
  // IANA DST transitions (including half-hour shifts and date-line jumps).
  // The round-trip below, never the sampled offset alone, establishes validity.
  for(let h=-48;h<=72;h++){
    const instant=naive+h*3600000;
    const sampleKey=zone+'|'+instant;
    let offset=sampledOffsets.get(sampleKey);
    if(offset===undefined){const parts=zoneParts(instant,zone);offset=cachePut(sampledOffsets,sampleKey,utcFromParts(parts)-instant,4096);}
    offsets.add(offset);
  }
  return cachePut(offsetCache,key,[...offsets],128);
}
export function possibleInstants(value,zone){
  zoneFormatter(zone);
  const local=normalizeLocalDateTime(value);
  const naive=utcFromParts(parseLocalDateTime(local));
  const matches=[];
  for(const offset of dayOffsets(local,zone)){
    const ms=naive-offset;
    const iso=new Date(ms).toISOString();
    if(validInstant(iso)&&instantToLocal(iso,zone)===local)matches.push(iso);
  }
  return [...new Set(matches)].sort();
}
// Reject gaps (there is no intended exact instant). Ambiguous folds need an
// explicit earlier/later choice. Never silently move a recurring wall time.
export function resolveLocalDateTime(value,zone,disambiguation='reject'){
  if(!['reject','earlier','later'].includes(disambiguation))fail('invalid-disambiguation','Invalid DST disambiguation.');
  const local=normalizeLocalDateTime(value),choices=possibleInstants(local,zone);
  if(!choices.length)fail('nonexistent-local-time','This wall-clock time does not exist in the selected time zone.');
  if(choices.length>1&&disambiguation==='reject')fail('ambiguous-local-time','This wall-clock time occurs more than once. Choose earlier or later.');
  return {local,instant:disambiguation==='later'?choices.at(-1):choices[0],ambiguous:choices.length>1,disambiguation};
}
