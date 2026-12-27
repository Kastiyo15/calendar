import {newId,validReminders} from '../data/model.js';
import {addCivilDays,civilDateInZone,possibleInstants} from '../data/dates.js';
export const MAX_OFFSET=525600, GRACE=5*60000;
export const REMINDER_OPTIONS=[0,5,10,15,30,60,120,1440,2880,10080];
export const reminderLabel=n=>n===0?'At start':n%10080===0?n/10080+' week(s) before':n%1440===0?n/1440+' day(s) before':n%60===0?n/60+' hour(s) before':n+' min before';
export function newReminder(minutesBefore){const reminder={id:newId(),minutesBefore};if(!validReminders([reminder]))throw Error('Choose a reminder between 0 and 525600 minutes.');return reminder;}
export function reminderStart(timing,zone){
  if(timing.kind==='timed')return Date.parse(timing.startInstant);
  // Civil all-day starts use 09:00 in the current display zone, not a UTC date.
  const options=possibleInstants(timing.startDate+'T09:00:00',zone);
  return options.length?Date.parse(options[0]):NaN;
}
export function reminderWindow(now,zone){
  const today=civilDateInZone(new Date(now).toISOString(),zone);
  return {startDate:addCivilDays(today,-1),endDateExclusive:addCivilDays(today,368)};
}
export function dueReminders(events,now,zone){
  const due=[];
  for(const e of events){
    if(!e.reminders?.length)continue;
    const start=reminderStart(e.timing,zone);
    for(const r of e.reminders){
      const at=start-r.minutesBefore*60000;
      if(at<=now&&at>now-GRACE)due.push({key:e.id+'|'+r.id+'|'+at,at,event:e,start});
    }
  }
  return due.sort((a,b)=>a.at-b.at||a.key.localeCompare(b.key));
}
