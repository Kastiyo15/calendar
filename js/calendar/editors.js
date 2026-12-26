import { bindDialog } from '../../vendor/dashboard-core-1.0.0/js/ui/dialog.js';
import {slotDefaults} from './schedule-model.js';
import { browserTimeZone } from '../data/dates.js';
import {
  CALENDAR_COLORS,newEventForm,eventToForm,eventDraftFromForm,toggleAllDay,foldChoices,
  newCalendarForm,calendarToForm,calendarDraftFromForm,chooseCalendar
} from './editor-model.js';

export const EDITOR_IDS=[
  'event-dialog','event-dialog-title','event-close','event-form','event-fields','event-title','event-calendar','event-all-day',
  'event-start-date','event-end-date','event-start-time','event-end-time','event-end-label','event-zone-fields','event-zone','event-zones',
  'event-start-fold-field','event-end-fold-field','event-start-fold','event-end-fold','event-location','event-description','event-error',
  'event-confirm','event-confirm-title','event-confirm-message','event-confirm-cancel','event-confirm-accept','event-delete','event-save',
  'calendar-dialog','calendar-dialog-title','calendar-close','calendar-form','calendar-fields','calendar-editor-intro','calendar-name',
  'calendar-color-presets','calendar-color','calendar-color-value','calendar-description','calendar-error','calendar-confirm',
  'calendar-confirm-title','calendar-confirm-message','calendar-confirm-cancel','calendar-confirm-accept','calendar-delete','calendar-save'
];
export function createEditors({doc=document,getRepository,getHiddenIds=()=>[],onMutation=()=>{},notify=()=>{},focusFallback=()=>{},getZone=browserTimeZone,bind=bindDialog}={}){
  const $=id=>doc.getElementById(id);
  const controllers=Object.fromEntries(['event','calendar'].map(kind=>[kind,bind($(kind+'-dialog'),{heading:$(kind+'-dialog-title'),backdrop:false})]));
  let active=null,opening=false;
  const closedSessions=new Map();
  const el=(tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const value=id=>$(id).value;
  const set=(id,v)=>{$(id).value=v;};
  const message=e=>e?.message||'The change could not be saved. Try again.';
  const repository=()=>{const repo=getRepository();if(!repo)throw Error('Calendar storage is unavailable. Reload the app.');return repo;};

  function readEvent(){
    return {id:active.id,calendarId:value('event-calendar'),title:value('event-title'),description:value('event-description'),
      location:value('event-location'),allDay:$('event-all-day').checked,startDate:value('event-start-date'),endDate:value('event-end-date'),
      startTime:value('event-start-time'),endTime:value('event-end-time'),timeZone:value('event-zone'),
      startDisambiguation:value('event-start-fold'),endDisambiguation:value('event-end-fold')};
  }
  function readCalendar(){return {id:active.id,name:value('calendar-name'),color:value('calendar-color'),description:value('calendar-description')};}
  const read=()=>active.kind==='event'?readEvent():readCalendar();
  function status(kind,text=''){
    $(kind+'-error').textContent=text;$(kind+'-error').hidden=!text;
  }
  function controls(){
    if(!active)return;
    const {kind,busy,confirmKind}=active,locked=busy||!!confirmKind;
    $(kind+'-fields').disabled=locked;$(kind+'-save').disabled=locked;$(kind+'-delete').disabled=locked;
    $(kind+'-close').disabled=busy;$(kind+'-confirm-cancel').disabled=busy;$(kind+'-confirm-accept').disabled=busy;
    $(kind+'-save').textContent=busy?'Saving…':'Save '+kind;
  }
  function syncTiming(initial=false){
    if(active?.kind!=='event')return;
    const allDay=$('event-all-day').checked;
    $('event-end-label').textContent=allDay?'Ends (last day included)':'Ends';
    for(const field of ['event-start-time','event-end-time']){
      const node=$(field);node.hidden=allDay;node.disabled=allDay;node.required=!allDay;
    }
    $('event-zone-fields').hidden=allDay;$('event-zone').disabled=allDay;$('event-zone').required=!allDay;
    for(const prefix of ['start','end']){
      const field=$('event-'+prefix+'-fold-field'),select=$('event-'+prefix+'-fold');
      const date=value('event-'+prefix+'-date'),time=value('event-'+prefix+'-time'),zone=value('event-zone');
      const key=date+'|'+time+'|'+zone;
      if(!initial&&active.foldKeys[prefix]!==key)select.value='reject';
      active.foldKeys[prefix]=key;
      const choices=allDay?[]:foldChoices(date,time,zone);
      field.hidden=choices.length<2;select.disabled=field.hidden;
      if(choices.length>1&&select.options?.length>=3){
        select.options[1].textContent='First occurrence ('+choices[0].slice(11,16)+' UTC)';
        select.options[2].textContent='Second occurrence ('+choices.at(-1).slice(11,16)+' UTC)';
      }
    }
  }
  const timezoneValues=()=>{
    let zones=[];
    try{zones=Intl.supportedValuesOf?.('timeZone')??[];}catch{}
    return [...new Set(['UTC','Europe/London',getZone(),'America/New_York','Asia/Shanghai','Asia/Tokyo','Australia/Sydney',...zones])];
  };
  $('event-zones').replaceChildren(...timezoneValues().map(zone=>{const option=el('option');option.value=zone;return option;}));
  function populateEvent(form,calendars){
    const select=$('event-calendar');
    const hidden=new Set(getHiddenIds());
    select.replaceChildren(...[...calendars].sort((a,b)=>a.name.localeCompare(b.name,'en-GB')).map(c=>{
      const opt=el('option',c.name+(hidden.has(c.id)?' (hidden)':''));opt.value=c.id;return opt;
    }));
    set('event-calendar',form.calendarId);set('event-title',form.title);set('event-description',form.description);set('event-location',form.location);
    $('event-all-day').checked=form.allDay;set('event-start-date',form.startDate);set('event-end-date',form.endDate);
    set('event-start-time',form.startTime);set('event-end-time',form.endTime);
    set('event-zone',form.timeZone);set('event-start-fold',form.startDisambiguation);set('event-end-fold',form.endDisambiguation);
    active.lastAllDay=form.allDay;syncTiming(true);
  }
  const presetButtons=CALENDAR_COLORS.map(preset=>{
    const button=el('button');button.type='button';button.className='color-preset';button.style.setProperty('--event-color',preset.value);
    button.setAttribute('aria-label',preset.name);button.title=preset.name;
    button.addEventListener('click',()=>{if(active?.kind==='calendar'&&!active.busy&&!active.confirmKind){set('calendar-color',preset.value);paintColor();status('calendar');}});
    return {button,preset};
  });
  $('calendar-color-presets').replaceChildren(...presetButtons.map(x=>x.button));
  function paintColor(){
    const c=value('calendar-color').toUpperCase();
    $('calendar-color-value').textContent=c;
    for(const {button,preset} of presetButtons)button.setAttribute('aria-pressed',String(c===preset.value));
  }
  function populateCalendar(form,first){
    set('calendar-name',form.name);set('calendar-color',form.color);set('calendar-description',form.description);
    $('calendar-editor-intro').hidden=!first;paintColor();
  }
  function start(kind,form,original,trigger,extras={}){
    active={kind,id:form.id,original,trigger,initial:'',busy:false,confirmKind:null,foldKeys:{},...extras};
    $(kind+'-dialog-title').textContent=(original?'Edit ':'New ')+kind;
    $(kind+'-delete').hidden=!original;$(kind+'-confirm').hidden=true;status(kind);
    controls();
    if(kind==='event')populateEvent(form,extras.calendars);
    else populateCalendar(form,!!extras.continuation);
    active.initial=JSON.stringify(read());
    controllers[kind].open(trigger);
  }
  async function openEvent({id=null,date,calendarId=null,slot=null,trigger=doc.activeElement}={}){
    if(active||opening||closedSessions.size)return;
    opening=true;
    try{
      const repo=repository(),{records:calendars}=await repo.listCalendars();
      const original=id?await repo.get('events',id):null;
      if(getRepository()!==repo)throw Error('Calendar storage changed. Try again.');
      if(id&&!original)throw Error('This event no longer exists. Refresh the calendar.');
      if(!calendars.length&&!id){
        start('calendar',newCalendarForm(),null,trigger,{continuation:{date,slot,trigger}});
        return;
      }
      const zone=getZone();
      const form=original?eventToForm(original,zone):{...newEventForm(date,chooseCalendar(calendars,calendarId,getHiddenIds()),zone),...(slot?slotDefaults(date,slot,zone):{})};
      if(!calendars.some(c=>c.id===form.calendarId))throw Error('The event calendar is unavailable.');
      start('event',form,original,trigger,{calendars});
    }catch(e){if(active&&!$(active.kind+'-dialog').open)active=null;notify(message(e));}
    finally{opening=false;}
  }
  async function openCalendar({id=null,trigger=doc.activeElement}={}){
    if(active||opening||closedSessions.size)return;
    opening=true;
    try{
      const repo=repository(),original=id?await repo.get('calendars',id):null;
      if(getRepository()!==repo)throw Error('Calendar storage changed. Try again.');
      if(id&&!original)throw Error('This calendar no longer exists.');
      start('calendar',original?calendarToForm(original):newCalendarForm(),original,trigger);
    }catch(e){if(active&&!$(active.kind+'-dialog').open)active=null;notify(message(e));}
    finally{opening=false;}
  }
  function close(s,after=null){
    if(active!==s)return;
    active=null;closedSessions.set(s.kind,{session:s,after});controllers[s.kind].close();
  }
  function confirmation(kind){
    if(!active||active.busy)return;
    const s=active,prefix=s.kind;
    s.confirmKind=kind;
    $(prefix+'-confirm-title').textContent=kind==='discard'?'Discard changes?':'Delete this '+prefix+'?';
    $(prefix+'-confirm-message').textContent=kind==='discard'?'Your unsaved changes will be lost.':
      prefix==='calendar'?'This calendar can only be deleted after its events have been moved or deleted.':'This event will be permanently removed from this device.';
    $(prefix+'-confirm-accept').textContent=kind==='discard'?'Discard changes':'Delete '+prefix;
    $(prefix+'-confirm').hidden=false;controls();$(prefix+'-confirm-title').focus({preventScroll:false});
  }
  function cancelConfirmation(){
    if(!active||active.busy)return;
    const kind=active.kind;active.confirmKind=null;$(kind+'-confirm').hidden=true;controls();$(kind+'-save').focus({preventScroll:true});
  }
  function requestClose(){
    if(!active||active.busy)return;
    if(active.confirmKind){cancelConfirmation();return;}
    if(JSON.stringify(read())!==active.initial){confirmation('discard');return;}
    close(active);
  }
  async function mutate(remove=false){
    const s=active;if(!s||s.busy||(!remove&&s.confirmKind)||remove&&!s.original)return;
    const kind=s.kind,name=kind==='event'?'events':'calendars';
    status(kind);
    try{
      const repo=repository();
      const draft=remove?null:kind==='event'?eventDraftFromForm(readEvent(),s.original):calendarDraftFromForm(readCalendar(),s.original);
      s.busy=true;controls();
      const result=remove?await repo.remove(name,s.original.id,{expectedRevision:s.original.revision}):
        await repo.save(name,draft,{expectedRevision:s.original?.revision??null});
      if(active!==s)return;
      const mutation={kind,action:remove?'delete':s.original?'update':'create',record:remove?s.original:result};
      s.busy=false;
      close(s,()=>{
        try{Promise.resolve(onMutation(mutation)).catch(()=>notify('Saved on this device, but the view could not refresh.'));}catch{notify('Saved on this device, but the view could not refresh.');}
        if(s.continuation&&!remove){
          void openEvent({...s.continuation,calendarId:result.id});
        }else{
          const hidden=kind==='event'&&!remove&&getHiddenIds().includes(result.calendarId);
          notify((kind==='event'?'Event':'Calendar')+(remove?' deleted.':' saved.')+(hidden?' Its calendar is hidden.':''));
        }
      });
    }catch(e){
      if(active!==s)return;
      s.busy=false;s.confirmKind=null;$(kind+'-confirm').hidden=true;controls();status(kind,message(e));
      $(kind+'-error').scrollIntoView?.({block:'nearest'});
    }
  }
  for(const kind of ['event','calendar']){
    $(kind+'-close').addEventListener('click',()=>{if(active?.kind===kind)requestClose();});
    $(kind+'-dialog').addEventListener('cancel',e=>{if(active?.kind===kind){e.preventDefault();requestClose();}});
    $(kind+'-dialog').addEventListener('close',()=>{
      const entry=closedSessions.get(kind);
      if(!entry){if(active?.kind===kind)active=null;return;}
      closedSessions.delete(kind);
      if(!entry.session.trigger?.isConnected)focusFallback(kind);
      if(entry.after)queueMicrotask(entry.after);
    });
    $(kind+'-form').addEventListener('submit',e=>{e.preventDefault();if(active?.kind===kind)void mutate();});
    $(kind+'-delete').addEventListener('click',()=>{if(active?.kind===kind&&active.original)confirmation('delete');});
    $(kind+'-confirm-cancel').addEventListener('click',()=>{if(active?.kind===kind)cancelConfirmation();});
    $(kind+'-confirm-accept').addEventListener('click',()=>{
      if(active?.kind!==kind||active.busy)return;
      if(active.confirmKind==='discard')close(active);else if(active.confirmKind==='delete')void mutate(true);
    });
  }
  $('event-all-day').addEventListener('change',()=>{
    if(active?.kind!=='event'||active.busy||active.confirmKind)return;
    const next=$('event-all-day').checked;
    const form=toggleAllDay({...readEvent(),allDay:active.lastAllDay},next);
    set('event-end-date',form.endDate);set('event-start-time',form.startTime);set('event-end-time',form.endTime);
    set('event-start-fold',form.startDisambiguation);set('event-end-fold',form.endDisambiguation);
    active.lastAllDay=next;syncTiming();status('event');
  });
  for(const id of ['event-start-date','event-end-date','event-start-time','event-end-time','event-zone']){
    $(id).addEventListener('input',()=>{
      if(active?.kind!=='event'||active.busy||active.confirmKind)return;
      if(id==='event-start-date'&&!active.original&&value('event-end-date')<value(id))set('event-end-date',value(id));
      syncTiming();status('event');
    });
  }
  $('calendar-color').addEventListener('input',()=>{if(active?.kind==='calendar'){paintColor();status('calendar');}});
  return Object.freeze({openEvent,openCalendar,get isOpen(){return !!active||opening;}});
}
