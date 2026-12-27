import { browserTimeZone,todayInZone,formatCivilDate } from '../data/dates.js';
import {
  monthGrid,createMonthSelection,selectDate,moveMonth,moveSelection,canMoveMonth,
  gridQuery,projectEvents,eventsOnDate,eventTimeLabel,layoutWeek,MIN_MONTH,MAX_MONTH,monthStart
} from './month-model.js';

import {containsPoint,dragHandle} from './drag-controller.js';
import {createScheduleView} from './schedule-view.js';
import {viewHeading,moveView} from './schedule-model.js';
import {yearMonths,yearRange} from './year-model.js';
import {readEventRange} from './list-model.js';
import {bindSwipeNavigation} from './swipe-navigation.js';

const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const keys=new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown']);
const safeColor=value=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value)?value:null;
export function createMonthController({doc=document,clock=()=>new Date(),getZone=browserTimeZone,revealMonth=()=>{},onEditEvent=null,onViewPayment=null,onEditSource=null,onToggleCalendar=null,onEditCalendar=null,onCreateEvent=null,onShowAgenda=null,onOpenMonth=null,swipeEnabled=()=>true,drag=null}={}){
  const $=id=>doc.getElementById(id);
  const mainGrid=$('month-grid'),miniGrid=$('mini-grid'),yearGrid=$('year-grid'),yearStatus=$('year-status'),yearView=$('year-view');
  const el=(tag,className,text)=>{
    const node=doc.createElement(tag);
    if(className)node.className=className;
    if(text!==undefined)node.textContent=text;
    return node;
  };
  function color(node,value){const validated=safeColor(value);if(validated)node.style.setProperty('--event-color',validated);}
  let zone=getZone();
  let today=todayInZone(zone,clock());
  let selection=createMonthSelection(today),grid=monthGrid(selection.month),activeView='month';
  let repository=null,storageError=null,requestId=0;
  let data={status:'loading',events:[],calendars:[],recurringPending:false,error:''};
  let hiddenIds=new Set(),readOnly={calendars:[],events:[]};
  const visibleEvents=()=>[...data.events.filter(event=>!hiddenIds.has(event.calendarId)),...readOnly.events];
  const buttonFor=(root,date)=>root.querySelector('[data-date="'+date+'"]');
  const monthCells=new Map();
  const monthGeometry={pageScroll:true,hit(x,y){
    if(mainGrid.hidden||activeView!=='month')return null;
    for(const [date,node] of monthCells)if(date>=MIN_MONTH&&monthStart(date)<=MAX_MONTH&&containsPoint(node.getBoundingClientRect?.(),x,y))return {date,node};
    return null;
  }};
  const scheduleRoot=$('timeline-view');
  const schedule=createScheduleView({doc,root:scheduleRoot,scroller:$('timeline-scroll'),status:$('timeline-status'),
    onSelect:(date,target)=>{transition(selectDate(selection,date));if(target==='agenda'){onShowAgenda?.();$('day-heading').focus?.({preventScroll:false});}else schedule.focusSelected();},
    onCreate:onCreateEvent?(date,slot,trigger)=>{
      if(date!==selection.selectedDate){transition(selectDate(selection,date));trigger=schedule.slot(date,slot)??trigger;}
      onCreateEvent(date,slot,trigger);
    }:null,
    onEdit:onEditEvent,onViewPayment,drag});
  const focusedRoot=()=>mainGrid.contains(doc.activeElement)?mainGrid:miniGrid.contains(doc.activeElement)?miniGrid:yearGrid.contains(doc.activeElement)?yearGrid:null;
  const labelCache=new Map();
  const labelDate=date=>{
    if(labelCache.has(date))return labelCache.get(date);
    if(labelCache.size>=500)labelCache.delete(labelCache.keys().next().value);
    const label=formatCivilDate(date,{weekday:'long',day:'numeric',month:'long',year:'numeric'});labelCache.set(date,label);return label;
  };

  function header(mini){
    const row=el('div',mini?'mini-weekdays':'month-weekdays');
    row.setAttribute('role','row');
    for(const name of weekdays){
      const cell=el('span','',mini?name[0]:name.slice(0,3));
      cell.setAttribute('role','columnheader');cell.setAttribute('aria-label',name);row.append(cell);
    }
    return row;
  }
  function dayCell(day,index,mini,events){
    const cell=el('div',mini?'mini-day':'month-day');
    cell.setAttribute('role','gridcell');cell.setAttribute('aria-selected',String(day.date===selection.selectedDate));
    cell.dataset.inMonth=String(day.inMonth);cell.dataset.weekend=String(day.weekend);
    cell.style.setProperty('--day-column',String(index+1));
    const button=el('button',mini?'mini-day-button':'month-day-button');
    button.type='button';button.dataset.date=day.date;button.tabIndex=day.date===selection.selectedDate?0:-1;
    if(monthStart(day.date)<MIN_MONTH||monthStart(day.date)>MAX_MONTH)button.disabled=true;
    const isToday=day.date===today;
    if(isToday)button.setAttribute('aria-current','date');
    button.setAttribute('aria-label',labelDate(day.date)+(isToday?', today':'')+(data.status==='ready'?', '+events.length+' '+(events.length===1?'event':'events'):''));
    button.append(el('span','date-number',String(day.day)));
    if(events.length){
      const indicators=el('span',mini?'mini-indicators':'month-indicators');indicators.setAttribute('aria-hidden','true');
      // Mini calendar uses a single dot; the mobile grid represents each of
      // the first events and a compact overflow count.
      const max=mini?1:events.length>3?2:3;
      for(const event of events.slice(0,max)){const dot=el('span','event-dot');color(dot,event.color);indicators.append(dot);}
      if(!mini&&events.length>max)indicators.append(el('span','indicator-overflow',events.length-max>99?'99+':'+'+(events.length-max)));
      button.append(indicators);
    }
    cell.append(button);if(!mini)monthCells.set(day.date,cell);
    return cell;
  }
  function eventChip(segment,date){
    const {event,startColumn,endColumn,lane,continuesBefore,continuesAfter}=segment;
    const editable=!!onEditEvent&&!event.readOnly,viewable=!!onViewPayment&&event.readOnly,chip=el(editable||viewable?'button':'div','month-event');
    if(event.readOnly){chip.dataset.readOnly='true';chip.setAttribute('aria-label','View '+event.title+' · '+labelDate(date)+' · '+event.calendarName+' · Read-only');if(viewable){chip.type='button';chip.dataset.eventId=event.id;chip.addEventListener('click',()=>onViewPayment(event,chip));}}
    if(editable){chip.type='button';chip.tabIndex=-1;chip.dataset.eventId=event.id;chip.setAttribute('aria-label','Edit '+event.title+' · '+eventTimeLabel(event,date)+' · '+event.calendarName);chip.addEventListener('click',()=>onEditEvent(event.seriesId??event.id,chip,event.occurrenceKey));}
    else if(!event.readOnly)chip.setAttribute('aria-hidden','true');
    chip.title=event.title+(event.readOnly?' · '+event.calendarName+' · Read-only':'');
    chip.dataset.continuesBefore=String(continuesBefore);chip.dataset.continuesAfter=String(continuesAfter);
    chip.style.setProperty('--event-start',String(startColumn+1));chip.style.setProperty('--event-span',String(endColumn-startColumn+1));
    chip.style.setProperty('--event-lane',String(lane+2));color(chip,event.color);
    const dot=el('span','event-dot');color(dot,event.color);chip.append(dot);
    if(!event.allDay&&!event.multiDay)chip.append(el('span','event-time',event.startTime));
    chip.append(el('span','event-title',event.title));if(event.isRecurring)chip.append(el('span','event-repeat-mark','↻'));
    if(drag&&editable&&data.status==='ready'&&Number.isSafeInteger(event.revision)){
      const modes=['move'];
      chip.append(dragHandle(doc,'move','drag-handle--move','Drag to move'));
      if(event.allDay&&!continuesBefore){modes.push('start');chip.append(dragHandle(doc,'start','drag-handle--left','Drag to resize start'));}
      if(event.allDay&&!continuesAfter){modes.push('end');chip.append(dragHandle(doc,'end','drag-handle--right','Drag to resize end'));}
      chip.title+=' · Drag to move'+(event.allDay?' or resize':'')+(event.isRecurring?' this occurrence':'');
      drag.bind(chip,event,{surface:'date',geometry:monthGeometry,zone,modes});
    }
    return chip;
  }
  function paintGrid(root,mini,byDate){
    const parts=[header(mini)];if(!mini)monthCells.clear();
    for(const week of grid.weeks){
      const row=el('div',mini?'mini-week':'month-week');row.setAttribute('role','row');
      for(let i=0;i<week.length;i++)row.append(dayCell(week[i],i,mini,byDate.get(week[i].date)));
      if(!mini){
        const layout=layoutWeek(week,visibleEvents());
        for(const segment of layout.segments){
          const chip=eventChip(segment,week[segment.startColumn].date),cell=monthCells.get(week[segment.startColumn].date);
          // The chip spans CSS columns, but belongs to its starting day in the accessibility tree.
          chip.id='month-chip-'+week[segment.startColumn].date+'-'+segment.lane;
          if((onEditEvent||onViewPayment)&&cell)cell.setAttribute('aria-owns',[cell.getAttribute('aria-owns'),chip.id].filter(Boolean).join(' '));
          row.append(chip);
        }
        layout.hidden.forEach((count,column)=>{
          if(!count)return;
          const more=el('span','month-more','+'+count+' more');more.setAttribute('aria-hidden','true');
          more.style.setProperty('--day-column',String(column+1));row.append(more);
        });
      }
      parts.push(row);
    }
    root.replaceChildren(...parts);
  }
  function paintCalendars(){
    const list=$('calendar-list'),status=$('calendar-list-status');
    const previous=list.contains(doc.activeElement)?doc.activeElement?.dataset:null;
    let restore=null;
    const items=[...data.calendars].sort((a,b)=>a.name.localeCompare(b.name,'en-GB')).map(calendar=>{
      const item=el('li','calendar-list-item');const dot=el('span','event-dot');color(dot,calendar.color);dot.setAttribute('aria-hidden','true');
      const name=el('span','calendar-list-name',calendar.name);
      if(onToggleCalendar){
        const label=el('label','calendar-visibility'),input=el('input');
        input.type='checkbox';input.checked=!hiddenIds.has(calendar.id);input.dataset.calendarVisibilityId=calendar.id;
        input.setAttribute('aria-label','Show calendar '+calendar.name);
        input.addEventListener('change',()=>onToggleCalendar(calendar.id,input.checked));
        label.dataset.visible=String(input.checked);label.append(input,dot,name);item.append(label);
        if(previous?.calendarVisibilityId===calendar.id)restore=input;
      }else item.append(dot,name);
      if(onEditCalendar){
        const edit=el('button','ms-button calendar-edit','✎');edit.type='button';edit.dataset.calendarEditId=calendar.id;edit.setAttribute('aria-label','Edit '+calendar.name);edit.title='Edit calendar';
        edit.addEventListener('click',()=>onEditCalendar(calendar.id,edit));item.append(edit);
        if(previous?.calendarEditId===calendar.id)restore=edit;
      }
      return item;
    });
    for(const source of readOnly.calendars){const item=el('li','calendar-list-item feed-source');const dot=el('span','event-dot');color(dot,source.color);item.append(dot,el('span','calendar-list-name',source.name),el('span','feed-label','Read-only'));if(onEditSource){const edit=el('button','ms-button calendar-edit','✎');edit.type='button';edit.title='Change '+source.name+' colour';edit.setAttribute('aria-label',edit.title);edit.addEventListener('click',()=>onEditSource(source.id,edit));item.append(edit);}items.push(item);}
    list.replaceChildren(...items);restore?.focus({preventScroll:true});
    status.textContent=data.status==='error'?'Local calendars unavailable.':data.status==='loading'&&!items.length?'Loading calendars…':items.length?'':'No calendars yet.';
    status.hidden=!status.textContent;
  }
  function paintAgenda(){
    const date=selection.selectedDate,events=eventsOnDate(visibleEvents(),date);
    $('day-heading').textContent=date===today?'Today':formatCivilDate(date,{weekday:'long'});
    $('today-date').textContent=formatCivilDate(date,{day:'numeric',month:'long',year:'numeric'});
    const count=$('day-count'),status=$('day-status');
    count.hidden=data.status!=='ready'||!events.length;count.textContent=events.length+' '+(events.length===1?'event':'events');
    const message=data.status==='error'?(data.error||'Calendar storage unavailable.'):data.status==='loading'?'Loading events…':events.length?'':eventsOnDate(data.events,date).length?'No visible events on this day.':'No events on this day.';
    status.textContent=message;status.hidden=!message;
    $('recurrence-note').hidden=!data.recurringPending;
    const list=$('day-events'),previous=list.contains(doc.activeElement)?doc.activeElement?.dataset.eventId:null;
    let restore=null;
    list.replaceChildren(...events.map(event=>{
      const item=el('li','day-event');const dot=el('span','event-dot');color(dot,event.color);dot.setAttribute('aria-hidden','true');
      const content=el('div','day-event-content');content.append(el('strong','day-event-title',event.title),
        el('span','day-event-time',eventTimeLabel(event,date)),el('span','day-event-calendar',event.calendarName+(event.readOnly?' · Read-only':event.isRecurring?' · Repeats':'')));
      if(onEditEvent&&!event.readOnly){
        const button=el('button','day-event-button');button.type='button';button.dataset.eventId=event.id;button.setAttribute('aria-label','Edit '+event.title+' · '+eventTimeLabel(event,date)+' · '+event.calendarName);
        button.append(dot,content,el('span','event-edit-indicator','›'));
        if(drag&&activeView==='month'&&data.status==='ready'&&Number.isSafeInteger(event.revision)){
          button.append(dragHandle(doc,'move','drag-handle--agenda','Drag to another calendar day'));
          drag.bind(button,event,{surface:'date',geometry:{...monthGeometry,origin:()=>({date})},zone,bodyMove:false});
        }
        button.addEventListener('click',()=>onEditEvent(event.seriesId??event.id,button,event.occurrenceKey));item.append(button);
        if(previous===event.id)restore=button;
      }else if(event.readOnly&&onViewPayment){const button=el('button','day-event-button');button.type='button';button.dataset.eventId=event.id;button.dataset.readOnly='true';button.setAttribute('aria-label','View '+event.title+' · '+event.calendarName+' · Read-only');button.append(dot,content,el('span','event-edit-indicator','›'));button.addEventListener('click',()=>onViewPayment(event,button));item.append(button);if(previous===event.id)restore=button;}else {if(event.readOnly)item.dataset.readOnly='true';item.append(dot,content);}
      return item;
    }));restore?.focus({preventScroll:true});
  }
  function paintYear(events){
    const parts=yearMonths(selection.selectedDate,events).map(m=>{
      const card=el('section','year-month'),heading=el('button','year-month-heading');
      heading.type='button';heading.append(el('strong','',formatCivilDate(m.month,{month:'long'})));
      if(data.status==='ready')heading.append(el('span','year-count',m.count+' '+(m.count===1?'event':'events')));
      heading.setAttribute('aria-label','Open '+formatCivilDate(m.month,{month:'long',year:'numeric'})+(data.status==='ready'?', '+m.count+' events':''));
      heading.addEventListener('click',()=>{transition(moveMonth(selection,Number(m.month.slice(5,7))-Number(selection.month.slice(5,7))));onOpenMonth?.();});
      const days=el('div','year-days');
      for(const name of weekdays){const h=el('span','year-weekday',name[0]);h.setAttribute('aria-label',name);days.append(h);}
      for(const day of m.weeks.flat()){
        if(!day.inMonth){days.append(el('span','year-blank'));continue;}
        const count=m.counts.get(day.date)??0,button=el('button','year-day',String(day.day));
        button.type='button';button.dataset.date=day.date;button.dataset.weekend=String(day.weekend);button.dataset.count=String(Math.min(count,3));
        button.tabIndex=day.date===selection.selectedDate?0:-1;
        button.setAttribute('aria-pressed',String(day.date===selection.selectedDate));
        if(day.date===today)button.setAttribute('aria-current','date');
        button.setAttribute('aria-label',labelDate(day.date)+(data.status==='ready'?', '+count+' '+(count===1?'event':'events'):''));
        days.append(button);
      }
      card.append(heading,days);return card;
    });
    yearGrid.replaceChildren(...parts);
    yearStatus.textContent=data.status==='loading'?'Loading yearly events…':data.status==='error'?data.error:'';
    yearStatus.hidden=!yearStatus.textContent;
  }
  const queryKey=()=>activeView==='year'?'year:'+selection.month.slice(0,4):selection.month;
  function resetQuery(){
    requestId++;data={status:storageError?'error':'loading',events:[],calendars:data.calendars,recurringPending:false,error:storageError||''};
  }
  function paint(focusRoot=focusedRoot()){
    drag?.cancel('Calendar view changed. Scheduling change cancelled.');
    $('month-title').textContent=viewHeading(activeView,selection);
    $('mini-month-title').textContent=formatCivilDate(selection.month,{month:'long',year:'numeric'});
    const monthActive=activeView==='month';
    for(const [id,amount,word] of [['previous-month',-1,'Previous'],['next-month',1,'Next']]){
      const button=$(id);button.disabled=moveView(selection,activeView,amount)===selection;
      const label=word+' '+activeView;button.setAttribute('aria-label',label);button.title=label;
    }
    $('mini-prev').disabled=!canMoveMonth(selection,-1);
    $('mini-next').disabled=!canMoveMonth(selection,1);
    $('today-button').dataset.active=String(selection.selectedDate===today);
    mainGrid.hidden=!monthActive;yearView.hidden=activeView!=='year';
    const shown=visibleEvents();
    const byDate=new Map(grid.weeks.flatMap(week=>week.map(day=>[day.date,eventsOnDate(shown,day.date)])));
    if(monthActive)paintGrid(mainGrid,false,byDate);
    if(activeView==='year')paintYear(shown);
    paintGrid(miniGrid,true,byDate);paintAgenda();paintCalendars();
    schedule.paint({view:activeView,selectedDate:selection.selectedDate,today,zone,events:shown,dataStatus:data.status,error:data.error,recurringPending:data.recurringPending,ready:!!repository&&!!onCreateEvent,now:clock()});
    if(focusRoot&&!focusRoot.hidden&&(focusRoot!==yearGrid||activeView==='year'))buttonFor(focusRoot,selection.selectedDate)?.focus({preventScroll:focusRoot!==yearGrid});
  }
  async function reload(){
    const id=++requestId,key=queryKey(),viewZone=zone,viewGrid=grid,target=repository;
    if(!target)return;
    try{
      if(activeView==='year'){
        const result=await readEventRange(target,yearRange(selection.selectedDate),viewZone,()=>id===requestId);
        if(!result||id!==requestId||target!==repository||key!==queryKey()||viewZone!==zone)return;
        data={status:'ready',events:result.events,calendars:result.calendars,recurringPending:false,error:''};paint();return;
      }
      const result=await target.queryDateWindow(gridQuery(viewGrid));
      if(id!==requestId||target!==repository||key!==queryKey()||viewZone!==zone)return;
      const projection=projectEvents(result.events,result.calendars,viewGrid,viewZone,result.exceptions??[]);
      data={status:'ready',events:projection.events,calendars:result.calendars,recurringPending:projection.recurringPending,error:''};
      paint();
    }catch(e){
      if(id!==requestId||target!==repository||key!==queryKey()||viewZone!==zone)return;
      data={status:'error',events:[],calendars:[],recurringPending:false,error:e.message||'Could not read Calendar events.'};
      paint();
    }
  }
  function transition(next,focusRoot=null){
    if(next===selection){if(focusRoot)buttonFor(focusRoot,selection.selectedDate)?.focus({preventScroll:focusRoot!==yearGrid});return;}
    const prior=queryKey(),changed=next.month!==selection.month;selection=next;
    if(changed){
      grid=monthGrid(selection.month);
    }
    const queryChanged=prior!==queryKey();if(queryChanged)resetQuery();
    paint(focusRoot);
    if(queryChanged&&repository)void reload();
  }
  function step(amount,fromMini=false){
    if(fromMini)revealMonth();
    transition(fromMini?moveMonth(selection,amount):moveView(selection,activeView,amount));
  }
  function handleGrid(root,mini){
    root.addEventListener('click',e=>{
      const button=e.target.closest?.('[data-date]');
      if(!button||!root.contains(button)||button.disabled)return;
      if(mini)revealMonth();
      transition(selectDate(selection,button.dataset.date),root);
    });
    root.addEventListener('keydown',e=>{
      const button=e.target.closest?.('[data-date]');
      if(!button||!root.contains(button)||!keys.has(e.key)||button.disabled||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      e.preventDefault();
      if(mini)revealMonth();
      transition(moveSelection(selection,e.key),root);
    });
  }
  handleGrid(mainGrid,false);handleGrid(miniGrid,true);
  yearGrid.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-date]');if(!button||!yearGrid.contains(button))return;
    transition(selectDate(selection,button.dataset.date));onOpenMonth?.();
  });
  yearGrid.addEventListener('keydown',e=>{
    const button=e.target.closest?.('[data-date]');if(!button||!keys.has(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();transition(e.key==='PageUp'||e.key==='PageDown'?moveView(selection,'year',e.key==='PageUp'?-1:1):moveSelection(selection,e.key),yearGrid);
  });
  for(const root of [mainGrid,yearGrid])bindSwipeNavigation(root,{enabled:()=>swipeEnabled()&&(activeView==='month'?root===mainGrid:activeView==='year'&&root===yearGrid),onNavigate:amount=>step(amount)});
  $('previous-month').addEventListener('click',()=>step(-1));$('next-month').addEventListener('click',()=>step(1));
  $('mini-prev').addEventListener('click',()=>step(-1,true));$('mini-next').addEventListener('click',()=>step(1,true));
  function updateClock(){
    const newZone=getZone(),newToday=todayInZone(newZone,clock()),wasToday=selection.selectedDate===today;
    const zoneChanged=newZone!==zone,todayChanged=newToday!==today;
    zone=newZone;today=newToday;
    if(zoneChanged){requestId++;data={...data,status:storageError?'error':'loading',events:[],recurringPending:false};}
    return {zoneChanged,todayChanged,wasToday};
  }
  $('today-button').addEventListener('click',()=>{
    const previousKey=queryKey(),{zoneChanged}=updateClock();
    revealMonth();transition(createMonthSelection(today));schedule.jumpToNow?.(clock());
    if(zoneChanged&&previousKey===queryKey()&&repository)void reload();
  });
  paint(null);
  return Object.freeze({
    get selection(){return {...selection};},
    showDate(date){revealMonth();transition(selectDate(selection,date));},
    focusSelectedDate(){if(!mainGrid.hidden)buttonFor(mainGrid,selection.selectedDate)?.focus({preventScroll:true});else if(activeView==='year')buttonFor(yearGrid,selection.selectedDate)?.focus({preventScroll:true});else schedule.focusSelected();},
    setHiddenCalendars(ids){hiddenIds=new Set(ids);paint();},
    setReadOnlySources(value){readOnly=value;paint();},
    get view(){return activeView;},
    setView(view){if(!['month','week','day','year'].includes(view)||view===activeView)return;const prior=queryKey();activeView=view;const changed=prior!==queryKey();if(changed)resetQuery();paint(null);if(changed&&repository)return reload();},
    tick(){const now=clock();if(todayInZone(getZone(),now)!==today||getZone()!==zone)return this.refresh();if(activeView==='week'||activeView==='day')schedule.tick(now);},
    setRepository(value,error=null){
      requestId++;repository=value;storageError=error;
      data={status:error?'error':'loading',events:[],calendars:[],recurringPending:false,error:error||''};
      paint();if(repository)return reload();
    },
    refresh(){
      const {zoneChanged,todayChanged,wasToday}=updateClock();
      if(todayChanged&&wasToday){
        const next=createMonthSelection(today),prior=queryKey();
        transition(next);
        if(prior!==queryKey())return;
      }else if(zoneChanged||todayChanged)paint();
      if(repository)return reload();
    }
  });
}
