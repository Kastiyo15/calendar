import {recurrenceRule,validRecurrence,DataError} from '../data/model.js';
import {isoWeekday,parseCivilDate,daysInMonth,instantToLocal,possibleInstants,validCivilDate} from '../data/dates.js';
const WD=['MO','TU','WE','TH','FR','SA','SU'];
const birthdayKinds=['birthday','anniversary','holiday'];
const fail=message=>{throw new DataError('invalid-recurrence',message);};
export const repeatDefaults=()=>({repeatFrequency:'none',repeatInterval:'1',repeatDays:[],repeatMonthly:'date',repeatEnd:'never',repeatCount:'10',repeatUntil:''});
const dateOf=t=>t.kind==='all-day'?t.startDate:t.startLocal.slice(0,10);
const dayCode=date=>WD[isoWeekday(date)-1];
function ordinalDay(date,last=false){
  const p=parseCivilDate(date);return (last?-1:Math.ceil(p.day/7))+dayCode(date);
}
export function recurrenceToForm(rule,timing){
  const defaults=repeatDefaults();if(!rule)return defaults;
  if(!validRecurrence(rule,timing))fail('This repeat rule is not supported.');
  const date=dateOf(timing),freq=rule.frequency;
  let monthly='date',custom=rule.bySetPos.length>0||rule.byMonth.length>0||rule.byMonthDay.length>0||rule.weekStart!=='MO';
  if(freq==='monthly'&&rule.byDay.length){
    if(rule.byDay.length===1&&rule.byDay[0]===ordinalDay(date))monthly='weekday';
    else if(rule.byDay.length===1&&rule.byDay[0]===ordinalDay(date,true))monthly='last-weekday';
    else custom=true;
  }else if(freq!=='weekly'&&rule.byDay.length)custom=true;
  return {...defaults,repeatFrequency:custom?'custom':freq,repeatInterval:String(rule.interval),repeatDays:freq==='weekly'?[...rule.byDay]:[],
    repeatMonthly:monthly,repeatEnd:rule.end.kind,repeatCount:String(rule.end.count??10),
    repeatUntil:rule.end.kind==='until'?(timing.kind==='all-day'?rule.end.value:instantToLocal(rule.end.value,timing.timeZone).slice(0,10)):''};
}
export function recurrenceFromForm(form,timing,originalRule=null,originalTiming=null){
  // A title/location-only edit must not canonicalize or reorder an existing
  // rule (and thereby accidentally invalidate or detach exceptions).
  if(originalRule&&originalTiming&&Object.keys(timing).every(k=>timing[k]===originalTiming[k])){
    const baseline=recurrenceToForm(originalRule,originalTiming);
    const fields=['repeatFrequency','repeatInterval','repeatMonthly','repeatEnd','repeatCount','repeatUntil'];
    if(fields.every(k=>String(form[k]??baseline[k])===String(baseline[k]))&&
      [...(form.repeatDays??[])].sort().join(',')===[...baseline.repeatDays].sort().join(','))return structuredClone(originalRule);
  }
  let frequency=form.repeatFrequency??'none';
  if(frequency==='none')return null;
  if(frequency==='custom'){
    if(!originalRule||!validRecurrence(originalRule,timing))fail('The existing custom repeat rule cannot be applied to these dates. Choose a standard repeat option.');
    return structuredClone(originalRule);
  }
  if(birthdayKinds.includes(frequency)){if(timing.kind!=='all-day')fail('Birthday, anniversary and annual holiday presets must be all-day events.');frequency='yearly';}
  const interval=Number(form.repeatInterval);
  if(!Number.isInteger(interval)||interval<1||interval>366)fail('Repeat interval must be between 1 and 366.');
  const date=dateOf(timing);
  let byDay=[];
  if(frequency==='weekly'&&form.repeatDays?.length)byDay=WD.filter(day=>form.repeatDays.includes(day));
  if(frequency==='monthly'&&form.repeatMonthly==='weekday')byDay=[ordinalDay(date)];
  if(frequency==='monthly'&&form.repeatMonthly==='last-weekday')byDay=[ordinalDay(date,true)];
  let end={kind:'never'};
  if(form.repeatEnd==='count'){
    const count=Number(form.repeatCount);if(!Number.isInteger(count)||count<1||count>100000)fail('Enter an occurrence count from 1 to 100,000.');
    end={kind:'count',count};
  }else if(form.repeatEnd==='until'){
    const until=form.repeatUntil;if(!validCivilDate(until)||until<date)fail('Repeat end must be on or after the first event.');
    let value=until;
    if(timing.kind==='timed'){
      const unchanged=originalRule?.end.kind==='until'&&originalTiming?.kind==='timed'&&originalTiming.timeZone===timing.timeZone&&
        instantToLocal(originalRule.end.value,timing.timeZone).slice(0,10)===until;
      if(unchanged)value=originalRule.end.value;
      else{
        const options=possibleInstants(until+'T23:59:59',timing.timeZone);
        if(!options.length)fail('This repeat end date has no valid end time. Choose a different date.');
        value=options.at(-1).replace('.000Z','.999Z');
      }
    }
    end={kind:'until',value};
  }
  const rule=recurrenceRule({frequency,interval,byDay,end});
  if(!validRecurrence(rule,timing))fail('Choose a valid repeat pattern and end date.');
  return rule;
}
export const isAnnualPreset=value=>birthdayKinds.includes(value);
