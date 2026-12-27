import {formatCivilDate,instantToLocal} from '../data/dates.js';
import {containsPoint,dragHandle} from './drag-controller.js';
import {displayDates} from './drag-model.js';
import {eventDetailLabel} from './month-model.js';
import {scheduleDays,dayClock,validSlot,timedSegments,layoutTimed,layoutAllDay,minuteLabel,localMinute,supportedDate,HOUR_HEIGHT,SLOT_MINUTES} from './schedule-model.js';

export function createScheduleView({doc,root,scroller,status,onSelect,onCreate,onEdit,onViewPayment,drag=null}){
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const color=(node,c)=>{if(typeof c==='string'&&/^#[\da-f]{6}$/i.test(c))node.style.setProperty('--event-color',c);};
  const css=(node,k,v)=>node.style.setProperty(k,String(v));
  const button=(cls,label)=>{const n=el('button',cls);n.type='button';if(label)n.setAttribute('aria-label',label);return n;};
  let slots=new Map(),headers=new Map(),eventButtons=new Map(),lines=new Map(),columns=new Map(),allSlots=new Map(),topBand=null,state=null,focusKey=null,paintKey=null;
  const dateLabel=d=>formatCivilDate(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const slotKey=(date,minute)=>date+'|'+minute;
  const position=(node,start,end)=>{css(node,'--slot-top',start*HOUR_HEIGHT/60+'px');css(node,'--slot-height',(end-start)*HOUR_HEIGHT/60+'px');};
  function focusSlot(date,minute){
    const target=slots.get(slotKey(date,minute));
    if(!target||target.disabled)return false;
    for(const node of slots.values())if(!node.dataset.slotKey.endsWith('|all'))node.tabIndex=-1;
    target.tabIndex=0;focusKey=target.dataset.slotKey;target.focus();return true;
  }
  function focusSelected(){revealSelected();headers.get(state?.selectedDate)?.focus({preventScroll:true});}
  function revealSelected(){
    const node=headers.get(state?.selectedDate);
    if(node&&scroller.clientWidth&&typeof node.getBoundingClientRect==='function'){
      const bounds=scroller.getBoundingClientRect(),r=node.getBoundingClientRect();
      if(r.left<bounds.left+54)scroller.scrollLeft+=r.left-(bounds.left+54);
      else if(r.right>bounds.right)scroller.scrollLeft+=r.right-bounds.right;
    }
  }
  function scrollToHour(minute){
    if(scroller.clientHeight){const body=scroller.querySelector('.schedule-hours');if(body)scroller.scrollTop=Math.max(0,minute*HOUR_HEIGHT/60-100);}
  }
  function tick(now){
    if(!state)return;
    const local=instantToLocal(now.toISOString(),state.zone),date=local.slice(0,10),minute=localMinute(local);
    for(const [day,node] of lines){node.hidden=day!==date;if(day===date){position(node,minute,minute);node.title='Current time '+minuteLabel(minute);}}
  }
  function openCreate(date,slot,trigger){
    if(onCreate&&!trigger.disabled)onCreate(date,slot,trigger);
  }
  function editButton(event,date,cls,key,label){
    const node=event.readOnly&&!onViewPayment?el('div',cls):button(cls,(event.readOnly?'View ':'Edit ')+eventDetailLabel(event,date)+(label?' · '+label:''));
    if(event.readOnly){node.dataset.readOnly='true';node.setAttribute('aria-label','View '+eventDetailLabel(event,date)+' · Read-only');}
    node.title=eventDetailLabel(event,date)+(label?' · '+label:'');
    node.dataset.scheduleEventKey=key;node.dataset.eventId=event.id;color(node,event.color);
    if(!event.readOnly){node.disabled=!onEdit;node.addEventListener('click',()=>onEdit?.(event.seriesId??event.id,node,event.occurrenceKey));eventButtons.set(key,node);}else if(onViewPayment){node.addEventListener('click',()=>onViewPayment(event,node));eventButtons.set(key,node);}return node;
  }
  const geometry={scroll:scroller,hit(x,y,surface){
    if(root.hidden||!state||typeof scroller.getBoundingClientRect!=='function')return null;
    const viewport=scroller.getBoundingClientRect();
    if(!containsPoint(viewport,x,y))return null;
    // The sticky gutter and header are not drop targets, even when a column's
    // underlying rect intersects them after scrolling.
    const gutter=scroller.querySelector('.schedule-gutter')?.getBoundingClientRect?.();
    if(gutter&&x<gutter.right)return null;
    if(surface==='date'){
      for(const [date,node] of allSlots){
        if(!node.disabled&&containsPoint(node.getBoundingClientRect(),x,y))return {date,node};
      }
      return null;
    }
    const top=topBand?.getBoundingClientRect?.();
    if(top&&y<top.bottom)return null;
    for(const [date,node] of columns){
      const r=node.getBoundingClientRect();
      if(!containsPoint(r,x,y)||!supportedDate(date))continue;
      const minute=Math.max(0,Math.min(1440,(y-r.top)/r.height*1440));
      const clock=dayClock(date,state.zone);
      return {date,minute,node,invalid:validSlot(clock,minute)?null:'That time is skipped because the clock changes.',
        preview(timing,color,zone){
          const dates=displayDates(timing,zone),segments=timedSegments([{id:'drag-preview',timing,allDay:false,startDate:dates.start,lastDate:dates.last}],clock);
          const shadow=el('div','schedule-drag-shadow');shadow.setAttribute('aria-hidden','true');
          if(/^#[\da-f]{6}$/i.test(color??''))shadow.style.setProperty('--event-color',color);
          for(const segment of segments){
            const part=el('div','schedule-drag-part');position(part,segment.startMinute,segment.endMinute);shadow.append(part);
          }
          node.append(shadow);return shadow;
        }};
    }
    return null;
  }};
  function addDrag(node,segment,surface,zone){
    if(!drag||!onEdit||segment.event.readOnly||!Number.isSafeInteger(segment.event.revision))return;
    const modes=['move'];
    const add=(mode,cls,label)=>{modes.push(mode);node.append(dragHandle(doc,mode,cls,label));};
    node.append(dragHandle(doc,'move','drag-handle--move','Drag to move'));
    if(!segment.continuesBefore)add('start',surface==='timed'?'drag-handle--top':'drag-handle--left','Drag to resize start');
    if(!segment.continuesAfter)add('end',surface==='timed'?'drag-handle--bottom':'drag-handle--right','Drag to resize end');
    node.title+=' · Drag to move or resize'+(segment.event.isRecurring?' this occurrence':'');
    drag.bind(node,segment.event,{surface,geometry,zone,modes});
  }
  function paint({view,selectedDate,today,zone,events,dataStatus,error,recurringPending,ready,now}){
    root.hidden=view==='month'||view==='year';if(root.hidden){paintKey=null;return;}
    const days=scheduleDays(view,selectedDate),key=view+'|'+days[0].date+'|'+zone;
    const changed=key!==paintKey,selectionChanged=state?.selectedDate!==selectedDate,old=doc.activeElement?.dataset??{},hadFocus=scroller.contains(doc.activeElement);
    const scrollX=scroller.scrollLeft??0,scrollY=scroller.scrollTop??0;
    paintKey=key;state={view,selectedDate,zone};
    slots=new Map();headers=new Map();eventButtons=new Map();lines=new Map();columns=new Map();allSlots=new Map();topBand=null;
    const clocks=days.map(d=>dayClock(d.date,zone));
    const timed=clocks.map(c=>layoutTimed(timedSegments(events,c),view==='week'?3:5));
    const all=layoutAllDay(days,events);
    const header=el('div','schedule-header'),headerGutter=el('div','schedule-gutter schedule-zone','Local');headerGutter.title=zone;headerGutter.setAttribute('aria-label','Time zone '+zone);header.append(headerGutter);
    const allDay=el('div','schedule-all-day'),allLabel=el('div','schedule-gutter schedule-all-label','All day');allDay.append(allLabel);
    const maxLane=Math.max(1,...all.segments.map(s=>s.lane+1));
    css(allDay,'--all-rows',maxLane);css(allLabel,'grid-row','1 / span '+(maxLane));
    const hours=el('div','schedule-hours'),gutter=el('div','schedule-gutter schedule-clock');
    for(let h=0;h<24;h++)gutter.append(el('div','schedule-hour-label',minuteLabel(h*60)));
    hours.append(gutter);
    days.forEach(({date},i)=>{
      const fullDate=dateLabel(date),clock=clocks[i],isSelected=date===selectedDate,isToday=date===today,dayReady=ready&&supportedDate(date);
      const head=el('div','schedule-day-head');head.dataset.selected=String(isSelected);head.dataset.today=String(isToday);
      const select=button('schedule-date-button',fullDate);select.dataset.date=date;
      select.dataset.scheduleHead=date;select.disabled=!supportedDate(date);
      select.setAttribute('aria-pressed',String(isSelected));if(isToday)select.setAttribute('aria-current','date');
      select.append(el('span','schedule-weekday',formatCivilDate(date,{weekday:'short'})),el('span','schedule-date-number',String(Number(date.slice(8)))));
      select.addEventListener('click',()=>onSelect(date,'header'));headers.set(date,select);head.append(select);
      if(clock.anomalies.length){const badge=el('span','schedule-clock-note','Clock change');badge.title=clock.anomalies.map(a=>minuteLabel(a.startMinute)+'–'+minuteLabel(a.endMinute)+' '+(a.kind==='gap'?'skipped':'repeated')).join('; ');head.append(badge);}
      const hidden=timed[i].hiddenIds.length+all.hidden[i];
      if(hidden){const more=button('schedule-more','Show all events on '+fullDate);more.textContent='+'+hidden+' more';more.addEventListener('click',()=>onSelect(date,'agenda'));head.append(more);}
      header.append(head);
      const addAll=button('schedule-all-slot','Add all-day event on '+fullDate);addAll.disabled=!dayReady;addAll.dataset.date=date;addAll.dataset.slotKey=slotKey(date,'all');
      css(addAll,'grid-column',String(i+2));css(addAll,'grid-row','1 / -1');addAll.addEventListener('click',()=>openCreate(date,{allDay:true},addAll));allDay.append(addAll);slots.set(addAll.dataset.slotKey,addAll);allSlots.set(date,addAll);
      const col=el('div','schedule-day-column');col.dataset.date=date;col.dataset.selected=String(isSelected);col.dataset.today=String(isToday);columns.set(date,col);
      const grid=el('div','schedule-slots');
      for(let minute=0;minute<1440;minute+=SLOT_MINUTES){
        const slot=button('schedule-slot','Add event on '+fullDate+' at '+minuteLabel(minute));slot.dataset.slotKey=slotKey(date,minute);
        slot.disabled=!dayReady||!validSlot(clock,minute);slot.tabIndex=-1;
        slot.addEventListener('focus',()=>{if(slot.disabled)return;for(const n of slots.values())if(!n.dataset.slotKey.endsWith('|all'))n.tabIndex=-1;slot.tabIndex=0;focusKey=slot.dataset.slotKey;});
        slot.addEventListener('click',()=>openCreate(date,{minute},slot));
        slot.addEventListener('keydown',e=>{
          if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
          e.preventDefault();let nextDate=date,nextMinute=minute;
          if(e.key==='ArrowUp')nextMinute-=SLOT_MINUTES;
          if(e.key==='ArrowDown')nextMinute+=SLOT_MINUTES;
          if(e.key==='Home')nextMinute=0;if(e.key==='End')nextMinute=1440-SLOT_MINUTES;
          if(e.key==='ArrowLeft')nextDate=days[i-1]?.date??date;if(e.key==='ArrowRight')nextDate=days[i+1]?.date??date;
          if(nextMinute<0||nextMinute>=1440)return;
          const direction=e.key==='ArrowUp'?-SLOT_MINUTES:SLOT_MINUTES;
          while(nextMinute>=0&&nextMinute<1440&&!focusSlot(nextDate,nextMinute))nextMinute+=direction;
        });
        slots.set(slot.dataset.slotKey,slot);grid.append(slot);
      }
      col.append(grid);
      for(const anomaly of clock.anomalies){const mark=el('div','schedule-clock-band',anomaly.kind==='gap'?'Skipped time':'Repeated time');mark.dataset.kind=anomaly.kind;position(mark,anomaly.startMinute,anomaly.endMinute);mark.setAttribute('aria-hidden','true');col.append(mark);}
      for(const segment of timed[i].segments){
        const n=editButton(segment.event,date,'schedule-event',segment.key,segment.label);
        position(n,segment.visualStart,segment.visualEnd);css(n,'--lane',segment.lane);css(n,'--lanes',segment.lanes);
        n.dataset.continuesBefore=String(segment.continuesBefore);n.dataset.continuesAfter=String(segment.continuesAfter);
        n.dataset.compact=String(segment.visualEnd-segment.visualStart<42);n.dataset.tiny=String(segment.visualEnd-segment.visualStart<13);
        n.append(el('strong','schedule-event-title',segment.event.title+(segment.event.isRecurring?' ↻':'')),el('span','schedule-event-time',segment.label));if(ready&&dataStatus==='ready')addDrag(n,segment,'timed',zone);col.append(n);
      }
      const line=el('div','schedule-now');line.setAttribute('aria-hidden','true');line.hidden=true;lines.set(date,line);col.append(line);hours.append(col);
    });
    for(const segment of all.segments){
      const date=days[segment.startColumn].date,n=editButton(segment.event,date,'schedule-all-event',segment.event.id+'|all|'+date);
      css(n,'grid-column',(segment.startColumn+2)+' / span '+(segment.endColumn-segment.startColumn+1));css(n,'grid-row',segment.lane+1);
      n.dataset.continuesBefore=String(segment.continuesBefore);n.dataset.continuesAfter=String(segment.continuesAfter);
      n.append(el('span','event-dot'),el('strong','schedule-event-title',segment.event.title+(segment.event.isRecurring?' ↻':'')));if(ready&&dataStatus==='ready')addDrag(n,segment,'date',zone);allDay.append(n);
    }
    // One timed-slot tab stop; arrow navigation exposes all other available slots.
    const preferred=(!changed&&(!selectionChanged||hadFocus)&&slots.get(focusKey)&&!slots.get(focusKey).disabled?slots.get(focusKey):null)??slots.get(slotKey(selectedDate,9*60));
    let tab=preferred&&!preferred.disabled?preferred:[...slots.values()].find(n=>!n.disabled&&!n.dataset.slotKey.endsWith('|all'));
    if(tab){tab.tabIndex=0;focusKey=tab.dataset.slotKey;}
    const top=el('div','schedule-top');topBand=top;top.append(header,allDay);const inner=el('div','schedule-inner');inner.dataset.view=view;inner.append(top,hours);
    scroller.replaceChildren(inner);
    status.textContent=dataStatus==='loading'?'Loading events…':dataStatus==='error'?(error||'Calendar storage unavailable.'):recurringPending?'Some recurring events could not be displayed.':'';
    status.hidden=!status.textContent;tick(now);
    if(changed){scroller.scrollTop=0;scroller.scrollLeft=0;revealSelected();scrollToHour(selectedDate===today?localMinute(instantToLocal(now.toISOString(),zone)):9*60);}
    else{scroller.scrollTop=scrollY;scroller.scrollLeft=scrollX;if(selectionChanged)revealSelected();}
    if(hadFocus){
      const next=slots.get(old.slotKey)||eventButtons.get(old.scheduleEventKey)||headers.get(old.scheduleHead);
      if(next&&!next.disabled)next.focus({preventScroll:true});else focusSelected();
    }
  }
  return {paint,tick,focusSelected,revealSelected,jumpToNow(now){if(state&&!root.hidden){revealSelected();scrollToHour(localMinute(instantToLocal(now.toISOString(),state.zone)));}},slot(date,slot){return slots.get(slotKey(date,slot.allDay?'all':slot.minute));}};
}
