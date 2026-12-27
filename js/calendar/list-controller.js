import {addCivilDays,todayInZone,browserTimeZone,formatCivilDate} from '../data/dates.js';
import {dateRange,readEventRange,filterEvents,listTimeLabel} from './list-model.js';

const PAGE_SIZE=50;
const safeAdd=(date,n)=>{try{const d=addCivilDays(date,n);return d<'0002-01-01'?'0002-01-01':d>'9998-12-31'?'9998-12-31':d;}catch{return n<0?'0002-01-01':'9998-12-31';}};
export const LIST_IDS=['agenda-date','agenda-prev','agenda-next','agenda-today','agenda-range','agenda-query','agenda-calendar','agenda-type','agenda-include-hidden','agenda-reset','agenda-status','agenda-results','agenda-more','agenda-refresh',
  'event-search','search-from','search-to','search-calendar','search-type','search-include-hidden','search-reset','search-status','search-results','search-more','search-refresh'];
export function createEventLists({doc=document,getRepository,getHiddenIds=()=>[],getZone=browserTimeZone,clock=()=>new Date(),onEdit,onViewPayment,onShowDate}={}){
  const $=id=>doc.getElementById(id);
  const el=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
  const today=()=>todayInZone(getZone(),clock());
  let route=null,agendaStart=today(),generation=0,readOnly={events:[],calendars:[]};
  const state={agenda:{data:null,range:null,status:'',limit:PAGE_SIZE},search:{data:null,range:null,status:'',limit:PAGE_SIZE}};
  $('agenda-range').value='30';
  function defaultSearch(){const d=today();$('search-from').value=safeAdd(d,-90);$('search-to').value=safeAdd(d,275);}
  defaultSearch();
  $('agenda-type').value='all';$('search-type').value='all';
  const inputId=kind=>kind==='agenda'?'agenda-query':'event-search';
  function settings(kind){return {query:$(inputId(kind)).value,calendar:$(kind+'-calendar').value,type:$(kind+'-type').value||'all',
    includeHidden:$(kind+'-include-hidden').checked,hiddenIds:getHiddenIds()};}
  function rangeFor(kind){
    if(kind==='agenda'){
      const count=Number($('agenda-range').value)||30;
      return dateRange(agendaStart,safeAdd(agendaStart,count-1));
    }
    return dateRange($('search-from').value,$('search-to').value);
  }
  function updateCalendarOptions(kind,localCalendars){
    const calendars=[...localCalendars,...readOnly.calendars];
    const select=$(kind+'-calendar'),previous=select.value;
    const option=el('option','','All calendars');option.value='';
    select.replaceChildren(option,...[...calendars].sort((a,b)=>a.name.localeCompare(b.name,'en-GB')).map(c=>{
      const opt=el('option','',c.name+(c.readOnly?' (read-only)':getHiddenIds().includes(c.id)?' (hidden)':''));opt.value=c.id;return opt;
    }));
    select.value=calendars.some(c=>c.id===previous)?previous:'';
  }
  function render(kind){
    const s=state[kind],result=$(kind+'-results'),status=$(kind+'-status'),more=$(kind+'-more');
    const previous=result.contains(doc.activeElement)?doc.activeElement?.dataset:null;
    let restore=null;
    const rows=s.data?filterEvents([...s.data.events,...readOnly.events.filter(e=>e.startDate<s.range.endDateExclusive&&e.lastDate>=s.range.startDate)],settings(kind),s.range.startDate):[];
    const display=rows.slice(0,s.limit);
    const sections=[];let groupDate=null,list=null;
    for(const event of display){
      if(event.groupDate!==groupDate){
        groupDate=event.groupDate;const group=el('section','event-list-group');
        const dateButton=el('button','event-list-date',formatCivilDate(groupDate,{weekday:'long',day:'numeric',month:'long',year:'numeric'}));dateButton.type='button';dateButton.dataset.listDate=groupDate;if(previous?.listDate===groupDate)restore=dateButton;dateButton.setAttribute('aria-label','Open '+dateButton.textContent+' in calendar');
        const date=groupDate;dateButton.addEventListener('click',()=>onShowDate?.(date));
        group.append(dateButton);list=el('ul','event-list-rows');group.append(list);sections.push(group);
      }
      const item=el('li','event-list-item'),button=el(event.readOnly&&!onViewPayment?'div':'button','event-list-row');if(event.readOnly)button.dataset.readOnly='true';if(!event.readOnly||onViewPayment){button.type='button';button.dataset.listEvent=event.id;}
      const when=el('span','event-list-time',listTimeLabel(event));
      const content=el('span','event-list-content');content.append(el('strong','event-list-title',event.title));
      const meta=el('span','event-list-meta',event.calendarName+(event.readOnly?' · Read-only':event.isRecurring?' · Repeats':'')+(event.location?' · '+event.location:''));
      content.append(meta);
      if(kind==='search'&&event.description)content.append(el('span','event-list-description',event.description));
      const dot=el('span','event-dot');dot.style.setProperty('--event-color',event.color);dot.setAttribute('aria-hidden','true');
      const arrow=el('span','event-list-arrow','›');arrow.setAttribute('aria-hidden','true');
      button.append(when,dot,content);if(!event.readOnly){button.append(arrow);button.addEventListener('click',()=>onEdit?.(event.seriesId??event.id,button,event.occurrenceKey));}else if(onViewPayment){button.append(arrow);button.setAttribute('aria-label','View '+event.title+' · '+event.calendarName+' · Read-only');button.addEventListener('click',()=>onViewPayment(event,button));}
      if(previous?.listEvent===event.id)restore=button;
      item.append(button);list.append(item);
    }
    result.replaceChildren(...sections);if(previous)(restore??status).focus({preventScroll:true});
    if(s.status)status.textContent=s.status;
    else if(rows.length)status.textContent=rows.length+' '+(rows.length===1?'event':'events')+(display.length<rows.length?' · Showing '+display.length:'');
    else status.textContent=s.data?'No matching events in this date range.':'Choose a date range.';
    more.hidden=display.length>=rows.length||!!s.status;
  }
  async function load(kind=route){
    if(!kind||!state[kind])return;
    const token=++generation,s=state[kind],repo=getRepository();
    s.status='Loading events…';
    try{
      const range=rangeFor(kind);
      if(s.range?.startDate!==range.startDate||s.range?.endDateExclusive!==range.endDateExclusive){s.data=null;s.limit=PAGE_SIZE;}
      else if(s.data)s.status='Refreshing events…';
      s.range=range;
      if(kind==='agenda')$('agenda-date').textContent=formatCivilDate(range.startDate,{day:'numeric',month:'short',year:'numeric'})+' – '+formatCivilDate(addCivilDays(range.endDateExclusive,-1),{day:'numeric',month:'short',year:'numeric'});
      if(!repo)throw new Error('Calendar storage is unavailable.');
      render(kind);
      const result=await readEventRange(repo,range,getZone(),()=>generation===token&&route===kind&&getRepository()===repo);
      if(!result||token!==generation||route!==kind)return;
      s.data=result;s.status='';updateCalendarOptions(kind,result.calendars);
    }catch(e){if(token!==generation||route!==kind)return;s.data=null;s.status=e.message||'Could not load events.';}
    render(kind);
  }
  function setReady(value){const ready=!!value;for(const id of ['agenda-prev','agenda-next','agenda-today','agenda-range','agenda-query','agenda-calendar','agenda-type','agenda-include-hidden','agenda-reset','agenda-refresh','event-search','search-from','search-to','search-calendar','search-type','search-include-hidden','search-reset','search-refresh'])$(id).disabled=!ready;}
  for(const kind of ['agenda','search']){
    for(const id of [inputId(kind),kind+'-calendar',kind+'-type',kind+'-include-hidden']){
      $(id).addEventListener(id===inputId(kind)?'input':'change',()=>{state[kind].limit=PAGE_SIZE;render(kind);});
    }
    $(kind+'-reset').addEventListener('click',()=>{
      $(inputId(kind)).value='';$(kind+'-calendar').value='';$(kind+'-type').value='all';$(kind+'-include-hidden').checked=false;
      if(kind==='agenda'){$('agenda-range').value='30';agendaStart=today();}else defaultSearch();
      void load(kind);
    });
    $(kind+'-refresh').addEventListener('click',()=>void load(kind));
    $(kind+'-more').addEventListener('click',()=>{state[kind].limit+=PAGE_SIZE;render(kind);if($(kind+'-more').hidden)$(kind+'-refresh').focus({preventScroll:true});});
  }
  $('agenda-prev').addEventListener('click',()=>{agendaStart=safeAdd(agendaStart,-Number($('agenda-range').value));void load('agenda');});
  $('agenda-next').addEventListener('click',()=>{agendaStart=safeAdd(agendaStart,Number($('agenda-range').value));void load('agenda');});
  $('agenda-today').addEventListener('click',()=>{agendaStart=today();void load('agenda');});
  $('agenda-range').addEventListener('change',()=>void load('agenda'));
  for(const id of ['search-from','search-to'])$(id).addEventListener('change',()=>void load('search'));
  setReady(false);
  return {setReady,activate(kind){route=state[kind]?kind:null;++generation;if(route)void load(route);},
    refresh(){if(route)return load(route);},setReadOnlySources(value){readOnly=value;if(route&&state[route].data){updateCalendarOptions(route,state[route].data.calendars);render(route);}},visibilityChanged(){if(route&&state[route].data){updateCalendarOptions(route,state[route].data.calendars);render(route);}},
    defaultDate(kind){return kind==='agenda'?agendaStart:today();}};
}
