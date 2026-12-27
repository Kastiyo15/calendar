// Bounded, deliberately strict iCalendar VEVENT subset. Unsupported scheduling
// semantics fail the entire preview rather than quietly losing occurrences.
import {makeCalendar,makeEvent,makeException,allDayTiming,timedTiming,recurrenceRule,validExceptionLink,MAX_BACKUP_BYTES,newId} from './model.js';
import {validCivilDate,normalizeLocalDateTime,validTimeZone,instantToLocal,possibleInstants,addCivilDays,browserTimeZone} from './dates.js';
import {occurrenceInfo} from './recurrence.js';
const fail=message=>{throw Error('ICS: '+message);};
const bytes=s=>new TextEncoder().encode(s).length;
const UTC='UTC';
const one=(node,name,required=false)=>{const list=node.props.filter(p=>p.name===name);if(list.length>1||required&&!list.length)fail('Expected one '+name+'.');return list[0];};
const many=(node,name)=>node.props.filter(p=>p.name===name);
function property(line){
  let i=0,quote=false;
  for(;i<line.length;i++){if(line[i]==='"')quote=!quote;else if(line[i]===':'&&!quote)break;}
  if(i===line.length||quote)fail('Malformed content line.');
  const head=line.slice(0,i).match(/(?:[^;"]|"[^"]*")+/g)??[],name=head.shift()?.toUpperCase(),params={};
  if(!/^[A-Z0-9-]+$/.test(name??''))fail('Malformed property name.');
  for(const part of head){const eq=part.indexOf('=');if(eq<=0)fail('Malformed parameter.');const k=part.slice(0,eq).toUpperCase(),v=part.slice(eq+1).replace(/^"|"$/g,'');if(Object.hasOwn(params,k))fail('Duplicate parameter.');params[k]=v;}
  return {name,params,value:line.slice(i+1)};
}
function tree(raw){
  if(typeof raw!=='string'||bytes(raw)>MAX_BACKUP_BYTES||raw.includes('\0'))fail('File is too large or invalid.');
  const lines=raw.replace(/^\uFEFF/,'').replace(/\r\n|\r/g,'\n').replace(/\n[ \t]/g,'').split('\n');
  if(lines.length>300000)fail('Too many content lines.');
  const root={name:'ROOT',props:[],children:[]},stack=[root];
  for(const line of lines){
    if(!line)continue;if(line.length>100000)fail('A content line is too long.');
    const p=property(line),node=stack.at(-1);
    if(p.name==='BEGIN'){const child={name:p.value.toUpperCase(),props:[],children:[]};node.children.push(child);stack.push(child);if(stack.length>8)fail('Invalid component nesting.');}
    else if(p.name==='END'){if(stack.length<2||node.name!==p.value.toUpperCase())fail('Unmatched component.');stack.pop();}
    else node.props.push(p);
  }
  if(stack.length!==1||root.props.length||root.children.length!==1||root.children[0].name!=='VCALENDAR')fail('Expected one complete VCALENDAR.');
  const cal=root.children[0];if(one(cal,'VERSION',true).value!=='2.0')fail('Only iCalendar 2.0 is supported.');
  const method=one(cal,'METHOD')?.value;if(method&&method.toUpperCase()!=='PUBLISH')fail('Meeting invitations and cancellation messages are not imported as calendars.');
  return cal;
}
const unescapeText=s=>s.replace(/\\([nN,;\\])/g,(_,c)=>'nN'.includes(c)?'\n':c);
const esc=s=>String(s).replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
function dateValue(p,zone,warning){
  if(!p)fail('Missing date.');
  const v=p.value,kind=p.params.VALUE?.toUpperCase(),tz=p.params.TZID;
  if(Object.keys(p.params).some(k=>!['VALUE','TZID'].includes(k)))fail('Unsupported date parameter on '+p.name+'.');
  if(/^\d{8}$/.test(v)){
    if(tz||kind&&kind!=='DATE')fail('Invalid DATE.');
    const date=v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6);if(!validCivilDate(date))fail('Invalid date.');return {kind:'all-day',date};
  }
  const m=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if(!m||kind&&kind!=='DATE-TIME'||m[7]&&tz)fail('Invalid DATE-TIME.');
  const local=normalizeLocalDateTime(m[1]+'-'+m[2]+'-'+m[3]+'T'+m[4]+':'+m[5]+':'+m[6]),timeZone=m[7]?UTC:tz??zone;
  if(!validTimeZone(timeZone))fail('Unsupported time zone '+timeZone+'.');
  if(!m[7]&&!tz)warning?.('Floating times interpreted in '+zone+'.');
  if(tz)warning?.('Named time zones use this browser’s IANA time-zone rules.');
  const possible=possibleInstants(local,timeZone);
  if(!possible.length)fail('A local time does not exist in '+timeZone+'.');
  if(possible.length>1)warning?.('Repeated local times use the first occurrence.');
  return {kind:'timed',local,zone:timeZone,instant:possible[0],choice:possible.length>1?'earlier':'reject'};
}
function duration(value){
  const m=/^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/.exec(value);
  if(!m||value.endsWith('T')||!m.slice(2).some(x=>x!==undefined))fail('Unsupported duration.');
  const days=Number(m[2]??0)*7+Number(m[3]??0),seconds=Number(m[4]??0)*3600+Number(m[5]??0)*60+Number(m[6]??0);
  if(!Number.isSafeInteger(days*86400+seconds)||days>3660||seconds>3660*86400)fail('Duration outside supported range.');
  return {days,seconds,sign:m[1]==='-'?-1:1,total:(days*86400+seconds)*(m[1]==='-'?-1:1)};
}
function endpoint(instant,zone){
  const local=instantToLocal(instant,zone),p=possibleInstants(local,zone),index=p.indexOf(instant);
  if(index<0)fail('Unsupported endpoint.');return {local,choice:p.length>1?(index===0?'earlier':'later'):'reject'};
}
function timing(node,zone,warn){
  const start=dateValue(one(node,'DTSTART',true),zone,warn),endProp=one(node,'DTEND'),d=one(node,'DURATION');
  if(endProp&&d)fail('DTEND and DURATION cannot both be present.');
  const end=endProp?dateValue(endProp,start.zone??zone,warn):null;
  if(end&&end.kind!==start.kind)fail('Mixed DATE and DATE-TIME.');
  if(start.kind==='all-day'){
    const dur=d?duration(d.value):null;
    if(dur&&(dur.sign<0||dur.seconds||dur.days<1))fail('Invalid all-day duration.');
    return allDayTiming(start.date,end?.date??addCivilDays(start.date,dur?.days??1));
  }
  let finish=end?.instant;
  if(d){
    const dur=duration(d.value);if(dur.total<=0)fail('Duration must be positive.');
    // RFC nominal days are evaluated in the event zone, hours in elapsed time.
    const nominal=addCivilDays(start.local.slice(0,10),dur.days)+start.local.slice(10),poss=possibleInstants(nominal,start.zone);
    if(!poss.length)fail('Duration ends in a clock gap.');
    finish=new Date(Date.parse(poss.includes(start.instant)?start.instant:poss[0])+dur.seconds*1000).toISOString();
  }
  if(!finish)fail('Timed events require DTEND or positive DURATION.');
  const hint=one(node,'X-MYSPACE-TZID')?.value;
  if(hint&&(!validTimeZone(hint)||start.zone!==UTC||end?.zone!==UTC))fail('Invalid Calendar time-zone hint.');
  const targetZone=hint??start.zone,a=endpoint(start.instant,targetZone),b=endpoint(finish,targetZone);
  return timedTiming({timeZone:targetZone,startLocal:a.local,endLocal:b.local,startDisambiguation:a.choice,endDisambiguation:b.choice});
}
function rule(node,t,zone,warn){
  const prop=one(node,'RRULE');if(!prop)return null;
  if(t.kind==='timed')warn('Timed series follow Calendar’s local wall-clock start/end policy across clock changes.');
  if(Object.keys(prop.params).length)fail('Invalid RRULE parameters.');
  const v={};for(const pair of prop.value.toUpperCase().split(';')){const [k,x,...rest]=pair.split('=');if(!x||rest.length||Object.hasOwn(v,k)||!['FREQ','INTERVAL','WKST','BYDAY','BYMONTHDAY','BYMONTH','BYSETPOS','COUNT','UNTIL'].includes(k))fail('Unsupported or malformed RRULE: '+k+'.');v[k]=x;}
  if(v.COUNT&&v.UNTIL)fail('RRULE cannot combine COUNT and UNTIL.');
  const num=(x)=>{if(!/^[+-]?\d+$/.test(x))fail('Invalid RRULE number.');return Number(x);};
  const list=k=>v[k]?.split(',').map(num)??[];
  let end={kind:'never'};
  if(v.COUNT)end={kind:'count',count:num(v.COUNT)};
  if(v.UNTIL){const u=dateValue({name:'UNTIL',value:v.UNTIL,params:{}},t.timeZone??zone,warn);if(u.kind!==t.kind)fail('UNTIL type does not match DTSTART.');end={kind:'until',value:u.kind==='all-day'?u.date:u.instant};}
  return recurrenceRule({frequency:v.FREQ?.toLowerCase(),interval:v.INTERVAL?num(v.INTERVAL):1,weekStart:v.WKST??'MO',byDay:v.BYDAY?.split(',')??[],byMonthDay:list('BYMONTHDAY'),byMonth:list('BYMONTH'),bySetPos:list('BYSETPOS'),end});
}
function keyFor(p,series,zone,warn){
  const x=dateValue(p,series.timing.timeZone??zone,warn);if(x.kind!==series.timing.kind)fail('Occurrence date type mismatch.');
  const key=x.kind==='all-day'?x.date:instantToLocal(x.instant,series.timing.timeZone);
  const info=occurrenceInfo(series,key);
  if(!info||x.kind==='timed'&&info.timing.startInstant!==x.instant)fail('Exception does not match an original occurrence.');
  return key;
}
function alarms(node,t,warn){
  const list=[];
  for(const a of node.children){
    if(a.name!=='VALARM')fail('Unsupported event component '+a.name+'.');
    if(a.children.length||one(a,'ACTION',true).value.toUpperCase()!=='DISPLAY'||one(a,'REPEAT')||one(a,'DURATION')||one(a,'ATTACH'))fail('Only simple display alarms are supported.');
    const trigger=one(a,'TRIGGER',true);
    if(trigger.params.RELATED&&trigger.params.RELATED!=='START'||trigger.params.VALUE&&trigger.params.VALUE!=='DURATION'||Object.keys(trigger.params).some(k=>!['RELATED','VALUE'].includes(k)))fail('Only start-relative alarms are supported.');
    const minutesBefore=(t.kind==='all-day'?540:0)-duration(trigger.value).total/60;
    if(!Number.isInteger(minutesBefore)||minutesBefore<0||minutesBefore>525600)fail('Alarm offset is outside supported range.');
    list.push({id:newId(),minutesBefore});
  }
  if(list.length>20)fail('Too many alarms.');
  return list;
}
function content(node,t,warn,base=null){
  const read=(k,def)=>one(node,k)?unescapeText(one(node,k).value):def;
  const title=read('SUMMARY',base?.title??'Untitled event').trim()||'Untitled event';
  return {title,description:read('DESCRIPTION',base?.description??''),location:read('LOCATION',base?.location??''),timing:t,reminders:alarms(node,t,warn)};
}
const unsupported=['RDATE','EXRULE'];
function checkNode(node,warn){
  for(const p of node.props){
    if(unsupported.includes(p.name))fail('Unsupported recurrence property '+p.name+'.');
    if(['ATTACH','ATTENDEE','ORGANIZER','URL','CATEGORIES','GEO','CLASS','TRANSP','CONTACT','RELATED-TO','CONFERENCE'].includes(p.name))warn('Calendar imports event details only; ancillary metadata is not retained.');
    else if(!['UID','DTSTAMP','DTSTART','DTEND','DURATION','SUMMARY','LOCATION','DESCRIPTION','RRULE','EXDATE','RECURRENCE-ID','STATUS','SEQUENCE','CREATED','LAST-MODIFIED','PRIORITY'].includes(p.name)&&!p.name.startsWith('X-'))warn('Some ancillary ICS properties are not retained.');
  }
  const status=one(node,'STATUS')?.value.toUpperCase();if(status&&!['CANCELLED','CONFIRMED','TENTATIVE'].includes(status))fail('Unsupported event status.');if(status==='TENTATIVE')warn('Tentative events are imported as ordinary events.');
  const rid=one(node,'RECURRENCE-ID');if(rid?.params.RANGE)fail('RANGE recurrence changes are not supported.');
}
export function parseICS(raw,{name='Imported calendar',color='#7AA9EF',zone=browserTimeZone()}={}){
  const warnings=new Set(),warn=s=>warnings.add(s),cal=tree(raw);
  const calendar=makeCalendar({name:name.trim(),color});
  const groups=new Map();let total=0;
  for(const node of cal.children){
    if(node.name==='VTIMEZONE'){const tz=one(node,'TZID',true).value;if(!validTimeZone(tz))fail('Custom time zone '+tz+' is unsupported.');warn('Named time zones use this browser’s IANA rules; custom VTIMEZONE definitions are not imported.');continue;}
    if(node.name!=='VEVENT')fail('Only VEVENT components are supported, not '+node.name+'.');
    if(++total>10000)fail('Maximum 10,000 VEVENT components.');
    checkNode(node,warn);const uid=unescapeText(one(node,'UID',true).value).trim();if(!uid||uid.length>512)fail('Invalid UID.');
    const group=groups.get(uid)??{base:null,overrides:[]};
    if(one(node,'RECURRENCE-ID'))group.overrides.push(node);else{if(group.base)fail('Duplicate master UID '+uid+'.');group.base=node;}groups.set(uid,group);
  }
  const events=[],exceptions=[];
  for(const [uid,{base,overrides}] of groups){
    if(!base)fail('An exception has no series master.');
    if(one(base,'STATUS')?.value.toUpperCase()==='CANCELLED'){if(overrides.length)fail('Cancelled master has exceptions.');warn('Cancelled standalone events are omitted.');continue;}
    const t=timing(base,zone,warn),event=makeEvent({calendarId:calendar.id,...content(base,t,warn),recurrence:rule(base,t,zone,warn),external:{source:'ics',sourceId:uid}});
    const byKey=new Map();
    function add(key,kind,override=null){
      if(!event.recurrence)fail('Exceptions require RRULE.');
      if(byKey.has(key))fail('Duplicate exception on '+key+'.');
      const item=makeException({seriesId:event.id,occurrenceKey:key,kind,override});
      if(!validExceptionLink(item,event))fail('Invalid recurrence exception.');byKey.set(key,item);
    }
    for(const p of many(base,'EXDATE'))for(const value of p.value.split(','))add(keyFor({...p,value},event,zone,warn),'cancel');
    const seenOverrides=new Set();
    for(const n of overrides){
      if(one(n,'RRULE')||many(n,'EXDATE').length)fail('Nested recurrence on an exception is unsupported.');
      const rid=one(n,'RECURRENCE-ID'),key=keyFor(rid,event,zone,warn);
      if(seenOverrides.has(key))fail('Duplicate occurrence override.');seenOverrides.add(key);
      if(one(n,'STATUS')?.value.toUpperCase()==='CANCELLED'){if(!byKey.has(key))add(key,'cancel');continue;}
      if(byKey.get(key)?.kind==='cancel')byKey.delete(key); // EXDATE + moved override is common
      const ot=timing(n,zone,warn);add(key,'override',content(n,ot,warn,event));
    }
    events.push(event);exceptions.push(...byKey.values());
  }
  if(!events.length)fail('No importable events.');
  return {calendar,events,exceptions,warnings:[...warnings]};
}
const compactDate=s=>s.replace(/-/g,'');
const compactTime=s=>s.replace(/[-:]/g,'').replace(/\.000Z$/,'Z');
const dateLine=(name,t,isEnd=false,recurring=false)=>{
  if(t.kind==='all-day')return name+';VALUE=DATE:'+compactDate(isEnd?t.endDateExclusive:t.startDate);
  const prefix=isEnd?'end':'start',local=t[prefix+'Local'],instant=t[prefix+'Instant'];
  // Nonrecurring UTC is lossless in instant terms. A recurring named zone
  // must be expressed in local time to keep the wall-clock pattern.
  if(recurring&&t.timeZone!==UTC){
    if(t[prefix+'Disambiguation']==='later')fail('Recurring later-fold times require a JSON backup for lossless export.');
    if(!validTimeZone(t.timeZone)||/[;:"\r\n]/.test(t.timeZone))fail('Invalid time zone.');
    return name+';TZID='+t.timeZone+':'+compactTime(local);
  }
  if(!instant.endsWith('.000Z'))fail('Subsecond event times require JSON backup.');
  return name+':'+compactTime(instant);
};
function ruleLine(r){
  const parts=['FREQ='+r.frequency.toUpperCase(),'INTERVAL='+r.interval,'WKST='+r.weekStart];
  for(const [prop,key] of [['BYDAY','byDay'],['BYMONTHDAY','byMonthDay'],['BYMONTH','byMonth'],['BYSETPOS','bySetPos']])if(r[key].length)parts.push(prop+'='+r[key].join(','));
  if(r.end.kind==='count')parts.push('COUNT='+r.end.count);
  if(r.end.kind==='until')parts.push('UNTIL='+(r.end.value.includes('T')?compactTime(r.end.value):compactDate(r.end.value)));
  return 'RRULE:'+parts.join(';');
}
function fold(line){
  let result='',size=0;
  for(const c of line){const cp=c.codePointAt(0),n=cp<128?1:cp<2048?2:cp<65536?3:4;if(size+n>75){result+='\r\n ';size=1;}result+=c;size+=n;}
  return result;
}
function keysLine(name,series,key){
  const t=series.timing;if(t.kind==='all-day')return name+';VALUE=DATE:'+compactDate(key);
  return t.timeZone===UTC?name+':'+compactTime(key)+'Z':name+';TZID='+t.timeZone+':'+compactTime(key);
}
export function exportICS(data,calendarId,{clock=()=>new Date()}={}){
  const cal=data.calendars.find(c=>c.id===calendarId);if(!cal)fail('Choose a calendar.');
  const stamp=compactTime(clock().toISOString().replace(/\.\d{3}Z$/,'.000Z')),lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MySpace//Calendar//EN','CALSCALE:GREGORIAN','X-WR-CALNAME:'+esc(cal.name)];
  const emit=(event,uid,extra=[],recurring=false)=>{
    lines.push('BEGIN:VEVENT','UID:'+esc(uid),'DTSTAMP:'+stamp,dateLine('DTSTART',event.timing,false,recurring),dateLine('DTEND',event.timing,true,recurring),'SUMMARY:'+esc(event.title),'DESCRIPTION:'+esc(event.description),'LOCATION:'+esc(event.location),...extra);
    if(!recurring&&event.timing.kind==='timed'&&event.timing.timeZone!==UTC)lines.push('X-MYSPACE-TZID:'+event.timing.timeZone);
    for(const r of event.reminders){
      const minutes=(event.timing.kind==='all-day'?540:0)-r.minutesBefore;
      lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Calendar reminder','TRIGGER:'+(minutes<0?'-':'')+'PT'+Math.abs(minutes)+'M','END:VALARM');
    }
    lines.push('END:VEVENT');
  };
  const all=data.events.filter(e=>e.calendarId===calendarId),uids=new Set(),bySeries=new Map();
  for(const x of data.exceptions){const list=bySeries.get(x.seriesId)??[];list.push(x);bySeries.set(x.seriesId,list);}
  for(const e of all){
    const uid=e.external?.source==='ics'?e.external.sourceId:e.id;if(uids.has(uid))fail('Duplicate UID in calendar.');uids.add(uid);
    const exceptions=bySeries.get(e.id)??[],extra=e.recurrence?[ruleLine(e.recurrence)]:[];
    for(const x of exceptions)if(x.kind==='cancel')extra.push(keysLine('EXDATE',e,x.occurrenceKey));
    emit(e,uid,extra,!!e.recurrence);
    for(const x of exceptions)if(x.kind==='override')emit(x.override,uid,[keysLine('RECURRENCE-ID',e,x.occurrenceKey)]);
  }
  lines.push('END:VCALENDAR');const result=lines.map(fold).join('\r\n')+'\r\n';if(bytes(result)>MAX_BACKUP_BYTES)fail('Export too large.');return result;
}
