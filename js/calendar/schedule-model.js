import {addCivilDays,startOfWeek,formatCivilDate,instantToLocal,validCivilDate,possibleInstants} from '../data/dates.js';
import {selectDate,moveMonth,MIN_MONTH,MAX_MONTH,monthStart,layoutWeek} from './month-model.js';

export const SLOT_MINUTES=30;
export const HOUR_HEIGHT=64;
export const DAY_MINUTES=1440;
const MS_MIN=60000,MS_DAY=86400000;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export const supportedDate=date=>validCivilDate(date)&&monthStart(date)>=MIN_MONTH&&monthStart(date)<=MAX_MONTH;
export function scheduleDays(view,date){
  const start=view==='week'?startOfWeek(date):date;
  return Array.from({length:view==='week'?7:1},(_,i)=>({date:addCivilDays(start,i)}));
}
export function moveView(selection,view,direction){
  if(view==='month'||view==='year')return moveMonth(selection,direction*(view==='year'?12:1));
  try{return selectDate(selection,addCivilDays(selection.selectedDate,direction*(view==='week'?7:1)));}catch{return selection;}
}
export function viewHeading(view,selection){
  if(view==='year')return selection.month.slice(0,4);
  if(view==='month')return formatCivilDate(selection.month,{month:'long',year:'numeric'});
  if(view==='day')return formatCivilDate(selection.selectedDate,{weekday:'long',day:'numeric',month:'short',year:'numeric'});
  const days=scheduleDays(view,selection.selectedDate),a=days[0].date,b=days.at(-1).date;
  const fmt=(date,opts)=>formatCivilDate(date,opts);
  if(a.slice(0,7)===b.slice(0,7))return Number(a.slice(8))+'–'+fmt(b,{day:'numeric',month:'short',year:'numeric'});
  if(a.slice(0,4)===b.slice(0,4))return fmt(a,{day:'numeric',month:'short'})+' – '+fmt(b,{day:'numeric',month:'short',year:'numeric'});
  return fmt(a,{day:'numeric',month:'short',year:'numeric'})+' – '+fmt(b,{day:'numeric',month:'short',year:'numeric'});
}
export function minuteLabel(minute){
  const total=clamp(Math.floor(minute),0,1440);
  return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
}
export function localMinute(local){
  return Number(local.slice(11,13))*60+Number(local.slice(14,16))+Number(local.slice(17,19))/60;
}
const iso=ms=>new Date(ms).toISOString();
const offsetAt=(epoch,zone)=>Date.parse(instantToLocal(iso(epoch),zone)+'Z')-epoch;
const clockCache=new Map();
// Partition the actual UTC timeline into constant-offset periods. Intersect
// each with the selected civil day, then project onto a 24h wall-clock axis.
// The hour scan matches the existing date model's IANA offset sampling;
// binary search identifies the second at which a clock change takes effect.
export function dayClock(date,zone){
  const key=zone+'|'+date;
  if(clockCache.has(key))return clockCache.get(key);
  const midnight=Date.parse(date+'T00:00:00Z'),from=midnight-2*MS_DAY,to=midnight+3*MS_DAY;
  let start=from,offset=offsetAt(from,zone);
  const periods=[];
  const add=(s,e,o)=>{
    const first=Math.max(s,midnight-o),last=Math.min(e,midnight+MS_DAY-o);
    if(first<last)periods.push({first,last,offset:o,startMinute:(first+o-midnight)/MS_MIN,endMinute:(last+o-midnight)/MS_MIN});
  };
  for(let t=from+3600000;t<=to;t+=3600000){
    const next=offsetAt(t,zone);
    if(next!==offset){
      let low=t-3600000,high=t;
      while(high-low>1000){const mid=Math.floor((low+high)/2000)*1000;if(offsetAt(mid,zone)===offset)low=mid;else high=mid;}
      add(start,high,offset);start=high;offset=next;
    }
  }
  add(start,to,offset);
  const bounds=[...new Set([0,1440,...periods.flatMap(p=>[p.startMinute,p.endMinute])])].sort((a,b)=>a-b);
  const anomalies=[];
  for(let i=1;i<bounds.length;i++){
    const startMinute=bounds[i-1],endMinute=bounds[i],mid=(startMinute+endMinute)/2;
    const count=periods.filter(p=>p.startMinute<=mid&&p.endMinute>mid).length;
    if(count!==1)anomalies.push({startMinute,endMinute,kind:count===0?'gap':'fold'});
  }
  const result={date,periods,anomalies};
  if(clockCache.size>=128)clockCache.delete(clockCache.keys().next().value);
  clockCache.set(key,result);return result;
}
export const validSlot=(clock,minute)=>clock.periods.some(p=>minute>=p.startMinute&&minute<p.endMinute);
export function offsetLabel(offset){
  const minutes=offset/MS_MIN,sign=minutes<0?'−':'+',abs=Math.abs(minutes);
  const hh=String(Math.floor(abs/60)).padStart(2,'0'),mm=String(Math.floor(abs%60)).padStart(2,'0');
  const seconds=Math.round((abs%1)*60);
  return 'UTC'+sign+hh+':'+mm+(seconds?':'+String(seconds).padStart(2,'0'):'');
}
export function timedSegments(events,clock){
  const segments=[];
  for(const event of events){
    if(event.allDay||event.startDate>clock.date||event.lastDate<clock.date)continue;
    const start=Date.parse(event.timing.startInstant),end=Date.parse(event.timing.endInstant);
    for(const p of clock.periods){
      const first=Math.max(start,p.first),last=Math.min(end,p.last);
      if(first>=last)continue;
      const startMinute=p.startMinute+(first-p.first)/MS_MIN,endMinute=p.startMinute+(last-p.first)/MS_MIN;
      const label=minuteLabel(startMinute)+'–'+minuteLabel(endMinute)+(clock.anomalies.length?' · '+offsetLabel(p.offset):'');
      segments.push({event,first,last,startMinute,endMinute,label,
        continuesBefore:first>start,continuesAfter:last<end,key:event.id+'|'+clock.date+'|'+first});
    }
  }
  return segments.sort((a,b)=>a.startMinute-b.startMinute||b.endMinute-a.endMinute||a.first-b.first||a.event.id.localeCompare(b.event.id));
}
// Group visual intervals into connected overlap clusters and allocate lanes.
// Short events get a modest minimum target height, included in collision tests.
export function layoutTimed(segments,limit=3,minMinutes=26){
  const groups=[];let group=[],end=-1;
  for(const segment of segments){
    const visualStart=segment.startMinute;
    const visualEnd=Math.min(1440,Math.max(segment.endMinute,visualStart+minMinutes));
    if(group.length&&visualStart>=end){groups.push(group);group=[];end=-1;}
    group.push({...segment,visualStart,visualEnd});end=Math.max(end,visualEnd);
  }
  if(group.length)groups.push(group);
  const visible=[],hidden=new Set();
  for(const items of groups){
    const ends=[],placed=[];
    for(const s of items){
      let lane=ends.findIndex(value=>value<=s.visualStart);
      if(lane<0)lane=ends.length;
      ends[lane]=s.visualEnd;
      if(lane<limit)placed.push({...s,lane});else hidden.add(s.event.id);
    }
    const lanes=Math.min(ends.length,limit);
    for(const s of placed)visible.push({...s,lanes});
  }
  return {segments:visible,hiddenIds:[...hidden]};
}
export const layoutAllDay=(days,events,limit=3)=>layoutWeek(days,events.filter(e=>e.allDay),limit);
// Slot starts remain wall-clock dates and times: choose the first valid end
// at least one hour later if the default end falls into a DST gap.
export function slotDefaults(date,slot,zone){
  if(slot?.allDay)return {allDay:true,startDate:date,endDate:date};
  if(!Number.isInteger(slot?.minute)||slot.minute<0||slot.minute>=1440||slot.minute%SLOT_MINUTES)throw new RangeError('Choose a valid time slot.');
  if(!possibleInstants(date+'T'+minuteLabel(slot.minute),zone).length)throw new RangeError('This time slot does not exist in this time zone.');
  let end=slot.minute+60;
  for(let i=0;i<=96;i++,end+=SLOT_MINUTES){
    const endDate=addCivilDays(date,Math.floor(end/1440)),endTime=minuteLabel(end%1440);
    if(possibleInstants(endDate+'T'+endTime,zone).length)return {startDate:date,endDate,startTime:minuteLabel(slot.minute),endTime};
  }
  throw new RangeError('Choose an end time in the event editor.');
}
