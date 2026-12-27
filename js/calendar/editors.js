import { bindDialog } from '../../vendor/dashboard-core-1.0.0/js/ui/dialog.js';
import {slotDefaults} from './schedule-model.js';
import {newReminder,reminderLabel} from './reminder-model.js';
import {newId} from '../data/model.js';
import {createTemplates,templateFromForm,applyTemplate} from './templates.js';
import {originalKey,remainingRule} from '../data/recurrence.js';
import {isAnnualPreset} from './repeat-model.js';
import { browserTimeZone } from '../data/dates.js';
import {
  CALENDAR_COLORS,newEventForm,eventToForm,eventDraftFromForm,toggleAllDay,foldChoices,
  newCalendarForm,calendarToForm,calendarDraftFromForm,chooseCalendar
} from './editor-model.js';

export const EDITOR_IDS=[
  'event-template-panel','event-template','event-template-apply','event-template-remove','event-template-save','event-template-status','event-dialog','event-dialog-title','event-close','event-form','event-fields','event-scope-field','event-scope','event-scope-note','event-repeat-fields','event-repeat','event-repeat-custom','event-repeat-settings','event-repeat-interval','event-repeat-unit','event-repeat-weekly','event-repeat-days','event-repeat-monthly-field','event-repeat-monthly','event-repeat-end','event-repeat-count-field','event-repeat-count','event-repeat-until-field','event-repeat-until','event-repeat-policy','event-repeat-custom-note','event-title','event-calendar','event-all-day',
  'event-start-date','event-end-date','event-start-time','event-end-time','event-end-label','event-zone-fields','event-zone','event-zones',
  'event-reminder-list','event-reminder-minutes','event-reminder-add','event-start-fold-field','event-end-fold-field','event-start-fold','event-end-fold','event-location','event-description','event-error',
  'event-confirm','event-confirm-title','event-confirm-message','event-confirm-cancel','event-confirm-accept','event-delete','event-save',
  'calendar-dialog','calendar-dialog-title','calendar-close','calendar-form','calendar-fields','calendar-editor-intro','calendar-name',
  'calendar-color-presets','calendar-color','calendar-color-value','calendar-description','calendar-error','calendar-confirm',
  'calendar-confirm-title','calendar-confirm-message','calendar-confirm-cancel','calendar-confirm-accept','calendar-delete','calendar-save'
];
export function createEditors({doc=document,getRepository,getHiddenIds=()=>[],getDefaultReminder=()=>null,onMutation=()=>{},notify=()=>{},focusFallback=()=>{},getZone=browserTimeZone,bind=bindDialog,templates=createTemplates()}={}){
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
      location:value('event-location'),reminders:structuredClone(active.reminders??[]),allDay:$('event-all-day').checked,startDate:value('event-start-date'),endDate:value('event-end-date'),
      startTime:value('event-start-time'),endTime:value('event-end-time'),timeZone:value('event-zone'),
      startDisambiguation:value('event-start-fold'),endDisambiguation:value('event-end-fold'),
      repeatFrequency:value('event-repeat'),repeatInterval:value('event-repeat-interval'),
      repeatDays:repeatDayInputs.filter(x=>x.checked).map(x=>x.value),repeatMonthly:value('event-repeat-monthly'),
      repeatEnd:value('event-repeat-end'),repeatCount:value('event-repeat-count'),repeatUntil:value('event-repeat-until')};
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
  const repeatDayInputs=['MO','TU','WE','TH','FR','SA','SU'].map((code,i)=>{
    const label=el('label');label.className='repeat-day';const input=el('input');input.type='checkbox';input.value=code;
    const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];input.setAttribute('aria-label',names[i]);
    label.append(input,el('span',names[i]));$('event-repeat-days').append(label);return input;
  });
  function syncRepeat(){
    const occurrence=active?.scope==='occurrence';
    $('event-repeat-fields').hidden=occurrence;$('event-repeat').disabled=occurrence;
    const freq=value('event-repeat'),standard=!occurrence&&!['none','custom'].includes(freq);
    $('event-repeat-settings').hidden=!standard;$('event-repeat-custom-note').hidden=occurrence||freq!=='custom';
    $('event-repeat-unit').textContent=({daily:'day(s)',weekly:'week(s)',monthly:'month(s)',yearly:'year(s)'})[freq]??'year(s)';
    $('event-repeat-weekly').hidden=!standard||freq!=='weekly';for(const day of repeatDayInputs)day.disabled=$('event-repeat-weekly').hidden;
    $('event-repeat-monthly-field').hidden=!standard||freq!=='monthly';$('event-repeat-monthly').disabled=$('event-repeat-monthly-field').hidden;
    $('event-repeat-interval').disabled=!standard;$('event-repeat-end').disabled=!standard;
    $('event-repeat-count-field').hidden=!standard||value('event-repeat-end')!=='count';
    $('event-repeat-until-field').hidden=!standard||value('event-repeat-end')!=='until';
    $('event-repeat-count').disabled=$('event-repeat-count-field').hidden;$('event-repeat-until').disabled=$('event-repeat-until-field').hidden;
    $('event-calendar').disabled=occurrence;
  }
  function populateRepeat(form){
    $('event-repeat-custom').hidden=form.repeatFrequency!=='custom';
    set('event-repeat',form.repeatFrequency??'none');set('event-repeat-interval',form.repeatInterval??'1');set('event-repeat-monthly',form.repeatMonthly??'date');
    for(const day of repeatDayInputs)day.checked=(form.repeatDays??[]).includes(day.value);
    set('event-repeat-end',form.repeatEnd??'never');set('event-repeat-count',form.repeatCount??'10');set('event-repeat-until',form.repeatUntil??'');
    syncRepeat();
  }
  function scopeNote(s){
    $('event-scope-note').textContent=s.scope==='occurrence'?'Changes affect only this occurrence. Its calendar and repeat pattern stay with the series.':
      s.scope==='following'?'Earlier events stay unchanged. This occurrence starts the new series on its original scheduled date, replacing its own override; later exceptions are kept only if compatible.':
      'Changes apply to the original series. Existing individual overrides retain their details; date or repeat changes are blocked while exceptions exist.';
  }
  function scopeOriginal(context,scope,id){
    const {series,info,exception}=context;
    if(scope==='series')return series;
    const details=exception?.kind==='override'?exception.override:{};
    if(scope==='following')return {...series,...details,id,external:null,timing:info.timing,recurrence:remainingRule(series,info.key,info)};
    return {...series,...details,timing:details.timing??info.timing,recurrence:null};
  }
  const timezoneValues=()=>{
    let zones=[];
    try{zones=Intl.supportedValuesOf?.('timeZone')??[];}catch{}
    return [...new Set(['UTC','Europe/London',getZone(),'America/New_York','Asia/Shanghai','Asia/Tokyo','Australia/Sydney',...zones])];
  };
  $('event-zones').replaceChildren(...timezoneValues().map(zone=>{const option=el('option');option.value=zone;return option;}));
  function paintReminders(){
    const list=$('event-reminder-list');list.replaceChildren(...(active.reminders??[]).map(r=>{
      const row=el('div');row.className='reminder-edit-row';const label=el('span',reminderLabel(r.minutesBefore));
      const remove=el('button','Remove');remove.type='button';remove.className='ms-button';remove.setAttribute('aria-label','Remove '+reminderLabel(r.minutesBefore));
      remove.addEventListener('click',()=>{if(active?.kind!=='event'||active.busy||active.confirmKind)return;active.reminders=active.reminders.filter(x=>x.id!==r.id);paintReminders();$('event-reminder-minutes').focus();});
      row.append(label,remove);return row;
    }));
    $('event-reminder-add').disabled=(active.reminders??[]).length>=20;
  }
  $('event-reminder-add').addEventListener('click',()=>{
    if(active?.kind!=='event'||active.busy||active.confirmKind)return;
    try{
      const raw=value('event-reminder-minutes'),n=Number(raw);
      if(raw===''||!Number.isSafeInteger(n))throw Error('Enter a whole number of minutes.');
      if(active.reminders.length>=20)throw Error('A maximum of 20 reminders is supported.');
      if(active.reminders.some(r=>r.minutesBefore===n))throw Error('This reminder is already added.');
      active.reminders.push(newReminder(n));paintReminders();status('event');
    }catch(e){status('event',message(e));}
  });
  function populateEvent(form,calendars){
    active.reminders=structuredClone(form.reminders??[]);set('event-reminder-minutes','15');paintReminders();
    const select=$('event-calendar');
    const hidden=new Set(getHiddenIds());
    select.replaceChildren(...[...calendars].sort((a,b)=>a.name.localeCompare(b.name,'en-GB')).map(c=>{
      const opt=el('option',c.name+(hidden.has(c.id)?' (hidden)':''));opt.value=c.id;return opt;
    }));
    set('event-calendar',form.calendarId);set('event-title',form.title);set('event-description',form.description);set('event-location',form.location);
    $('event-all-day').checked=form.allDay;set('event-start-date',form.startDate);set('event-end-date',form.endDate);
    set('event-start-time',form.startTime);set('event-end-time',form.endTime);
    set('event-zone',form.timeZone);set('event-start-fold',form.startDisambiguation);set('event-end-fold',form.endDisambiguation);
    active.lastAllDay=form.allDay;syncTiming(true);populateRepeat(form);
  }
  let templateBusy=false,deleteTemplateId=null;
  const templateStatus=text=>{$('event-template-status').textContent=text;};
  const templateAllowed=()=>active?.kind==='event'&&!active.original&&!active.busy&&!active.confirmKind&&!templateBusy;
  function templateButtons(){
    const selected=!!value('event-template');$('event-template-apply').disabled=!selected||templateBusy;
    $('event-template-remove').disabled=!selected||templateBusy;$('event-template-save').disabled=templateBusy;
  }
  function resetTemplateDelete(){deleteTemplateId=null;$('event-template-remove').textContent='Delete template';}
  function paintTemplates(selected=''){
    const result=templates.read(),select=$('event-template');
    const items=result.ok?result.value:[];
    const placeholder=el('option','Choose a template');placeholder.value='';
    select.replaceChildren(placeholder,...items.map(t=>{const opt=el('option',t.title);opt.value=t.id;return opt;}));
    set('event-template',items.some(t=>t.id===selected)?selected:'');templateButtons();
    if(!result.ok){templateStatus('Saved templates could not be read ('+result.reason+').');$('event-template-save').disabled=true;}
  }
  $('event-template').addEventListener('change',()=>{resetTemplateDelete();templateButtons();templateStatus('');});
  $('event-template-apply').addEventListener('click',()=>{
    if(!templateAllowed())return;
    try{
      const result=templates.read(),t=result.ok&&result.value.find(x=>x.id===value('event-template'));
      if(!t)throw Error('Template no longer available. Reopen the editor.');
      const form=applyTemplate(readEvent(),t);populateEvent(form,active.calendars);
      set('event-template',t.id);resetTemplateDelete();templateStatus('Template applied to the draft. Review the event before saving.');
    }catch(e){templateStatus(message(e));}
  });
  async function changeTemplate(remove){
    if(!templateAllowed())return;
    const session=active,id=value('event-template');
    if(remove&&deleteTemplateId!==id){if(!id)return;deleteTemplateId=id;$('event-template-remove').textContent='Confirm delete';templateStatus('Click Confirm delete to remove this template only.');return;}
    let draft;
    try{if(!remove)draft=templateFromForm(readEvent());}catch(e){templateStatus(message(e));return;}
    resetTemplateDelete();templateBusy=true;templateButtons();
    let result;
    try{result=remove?await templates.remove(id):await templates.add(draft);}catch{result={ok:false,reason:'storage-unavailable'};}
    templateBusy=false;
    if(active!==session){if(active?.kind==='event'&&!active.original)paintTemplates();return;}
    paintTemplates(remove?'':draft?.id);
    templateStatus(result.ok?(remove?'Template removed. Events are unchanged.':'Template saved. Save the event separately if needed.'):'Template not changed ('+result.reason+'). Limit: 12 templates.');
  }
  $('event-template-save').addEventListener('click',()=>void changeTemplate(false));
  $('event-template-remove').addEventListener('click',()=>void changeTemplate(true));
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
    if(kind==='event'){
      $('event-scope-field').hidden=!extras.context;
      set('event-scope',extras.scope??'occurrence');
      // Disable the split choice for the first occurrence (series scope covers it).
      const options=$('event-scope').options;
      if(options?.length>=3)options[1].disabled=!!extras.context&&extras.context.info.key===originalKey(extras.context.series);
      if(extras.context)scopeNote(active);
      populateEvent(form,extras.calendars);
      $('event-template-panel').hidden=!!original;$('event-template-panel').open=false;resetTemplateDelete();templateStatus('');if(!original)paintTemplates();
    }else populateCalendar(form,!!extras.continuation);
    active.initial=JSON.stringify(read());
    controllers[kind].open(trigger);
  }
  async function openEvent({id=null,date,calendarId=null,slot=null,occurrenceKey=null,trigger=doc.activeElement}={}){
    if(active||opening||closedSessions.size)return;
    opening=true;
    try{
      const repo=repository(),{records:calendars}=await repo.listCalendars();
      let original=id?await repo.get('events',id):null,context=null;
      if(original?.recurrence){
        context=await repo.getSeriesContext(id,occurrenceKey??originalKey(original));
        if(context.exception?.kind==='cancel')throw Error('This occurrence has been cancelled. Refresh the calendar.');
        original=scopeOriginal(context,'occurrence',id);
      }
      if(getRepository()!==repo)throw Error('Calendar storage changed. Try again.');
      if(id&&!original)throw Error('This event no longer exists. Refresh the calendar.');
      if(!calendars.length&&!id){
        start('calendar',newCalendarForm(),null,trigger,{continuation:{date,slot,trigger}});
        return;
      }
      const zone=getZone();
      const form=original?eventToForm(original,zone):{...newEventForm(date,chooseCalendar(calendars,calendarId,getHiddenIds()),zone),...(slot?slotDefaults(date,slot,zone):{})};
      if(!original&&getDefaultReminder()!==null)form.reminders=[newReminder(getDefaultReminder())];
      if(!calendars.some(c=>c.id===form.calendarId))throw Error('The event calendar is unavailable.');
      start('event',form,original,trigger,{calendars,context,scope:context?'occurrence':null,splitId:context?newId():null});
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
      prefix==='calendar'?'This calendar can only be deleted after its events have been moved or deleted.':
      s.context?(s.scope==='series'?'Delete the entire recurring series, including all individual exceptions.':
        s.scope==='following'?'Delete this occurrence and all following occurrences and their exceptions. Earlier events stay unchanged.':
        'Cancel only this occurrence. The rest of the recurring series remains unchanged.'):'This event will be permanently removed from this device.';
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
      let result,mutationRecord;
      if(kind==='event'&&s.context){
        const ctx=s.context,series=ctx.series,key=ctx.info.key;
        const expectedSeriesRevision=series.revision,expectedDataRevision=ctx.dataRevision;
        if(s.scope==='occurrence'){
          const override=remove?null:Object.fromEntries(['title','description','location','timing','reminders'].map(k=>[k,draft[k]]));
          await repo.saveOccurrence(series.id,key,{override,cancel:remove,expectedSeriesRevision,expectedExceptionRevision:ctx.exception?.revision??null});
          result=remove?s.original:{...draft,id:series.id};mutationRecord=result;
        }else if(s.scope==='following'){
          const change=await repo.changeSeries(series.id,key,{action:remove?'delete-following':'split',draft:remove?null:draft,expectedSeriesRevision,expectedDataRevision});
          result=change.record??s.original;mutationRecord=result;
        }else if(remove){
          await repo.changeSeries(series.id,key,{action:'delete-series',expectedSeriesRevision,expectedDataRevision});result=series;mutationRecord=series;
        }else{
          result=await repo.save('events',draft,{expectedRevision:expectedSeriesRevision});mutationRecord=result;
        }
      }else{
        result=remove?await repo.remove(name,s.original.id,{expectedRevision:s.original.revision}):
          await repo.save(name,draft,{expectedRevision:s.original?.revision??null});
        mutationRecord=remove?s.original:result;
      }
      if(active!==s)return;
      const mutation={kind,action:remove?'delete':s.original?'update':'create',record:mutationRecord,preserveDate:!!s.context&&s.scope==='series'};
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
  $('event-scope').addEventListener('change',()=>{
    const s=active;if(s?.kind!=='event'||!s.context||s.busy||s.confirmKind)return;
    const scope=value('event-scope');
    if(!['occurrence','following','series'].includes(scope)||scope===s.scope)return;
    if(scope==='following'&&s.context.info.key===originalKey(s.context.series)){set('event-scope',s.scope);return;}
    if(JSON.stringify(readEvent())!==s.initial){
      set('event-scope',s.scope);status('event','Save or discard your changes before switching the editing scope.');return;
    }
    s.scope=scope;s.original=scopeOriginal(s.context,scope,scope==='following'?s.splitId:s.context.series.id);s.id=s.original.id;
    populateEvent(eventToForm(s.original,getZone()),s.calendars);scopeNote(s);status('event');
    s.initial=JSON.stringify(readEvent());
  });
  $('event-repeat').addEventListener('change',()=>{
    if(active?.kind!=='event'||active.busy||active.confirmKind||active.scope==='occurrence')return;
    if(isAnnualPreset(value('event-repeat'))){
      $('event-all-day').checked=true;active.lastAllDay=true;
      set('event-end-date',value('event-start-date'));set('event-repeat-interval','1');set('event-repeat-end','never');
      if(!value('event-title'))set('event-title',({birthday:'Birthday',anniversary:'Anniversary',holiday:'Holiday'})[value('event-repeat')]);
      syncTiming();
    }
    syncRepeat();status('event');
  });
  $('event-repeat-end').addEventListener('change',()=>{if(active?.kind==='event'){if(value('event-repeat-end')==='until'&&!value('event-repeat-until'))set('event-repeat-until',value('event-start-date'));syncRepeat();}});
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
