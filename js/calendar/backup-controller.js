import {parseICS,exportICS} from '../data/ics.js';
import {MAX_BACKUP_BYTES} from '../data/model.js';
export const BACKUP_IDS=['ics-calendar','ics-export','ics-file','ics-name','ics-preview','backup-export','backup-file','backup-preview','recovery-preview','recovery-status','data-status','data-preview','data-preview-title','data-preview-summary','data-preview-warnings','data-confirm','data-cancel'];
function download(doc,win,filename,text,type){
  const url=win.URL.createObjectURL(new Blob([text],{type}));
  try{const a=doc.createElement('a');a.href=url;a.download=filename;doc.body.append(a);a.click();a.remove();}
  finally{win.setTimeout(()=>win.URL.revokeObjectURL(url),1000);}
}
const counts=data=>data.calendars.length+' calendar(s), '+data.events.length+' event(s)/series, '+data.exceptions.length+' recurrence exception(s)';
export function createBackupControls({doc=document,win=window,getRepository,onMutation=()=>{},onExport=()=>{},notify=()=>{},saveFile=download}={}){
  const $=id=>doc.getElementById(id),status=text=>{$('data-status').textContent=text;};
  let preview=null,busy=false,token=0,hasRecovery=false,hasCalendars=false,refreshToken=0,trigger=null;
  const buttons=['ics-preview','backup-preview','recovery-preview','ics-export','backup-export','data-confirm','data-cancel'];
  function lock(value){busy=value;for(const id of buttons)$(id).disabled=value||!getRepository();$('ics-file').disabled=value;$('backup-file').disabled=value;$('ics-name').disabled=value;$('ics-calendar').disabled=value||!hasCalendars;$('recovery-preview').disabled=value||!getRepository()||!hasRecovery;$('ics-export').disabled=value||!getRepository()||!hasCalendars;$('data-confirm').disabled=value||!preview||!getRepository();}
  function clear(){token++;preview=null;$('data-preview').hidden=true;$('data-preview-warnings').replaceChildren();}
  function returnFocus(source,shouldFocus){
    if(!shouldFocus||$('data-status').closest?.('[hidden]'))return;
    const target=source?.isConnected&&!source.disabled&&!source.closest?.('[hidden]')?source:$('data-status');
    target.focus?.({preventScroll:false});
  }
  const previewFocused=()=> $('data-preview').contains(doc.activeElement)||doc.activeElement===$('data-confirm')||doc.activeElement===$('data-cancel')||doc.activeElement===$('data-preview-title');
  function render(title,summary,warnings=[]){
    $('data-preview-title').textContent=title;$('data-preview-summary').textContent=summary;
    $('data-preview-warnings').replaceChildren(...warnings.map(text=>{const li=doc.createElement('li');li.textContent=text;return li;}));
    $('data-preview').hidden=false;$('data-confirm').textContent=preview.kind==='ics'?'Import calendar':'Replace calendar data';
    $('data-preview-title').focus?.({preventScroll:false});
  }
  const repo=()=>{const r=getRepository();if(!r)throw Error('Calendar storage is unavailable.');return r;};
  async function file(id){
    const f=$(id).files?.[0];if(!f)throw Error('Choose a file first.');if(f.size>MAX_BACKUP_BYTES)throw Error('File is larger than 20 MiB.');if(!f.arrayBuffer)return f.text();
    const bytes=await f.arrayBuffer();try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('File is not valid UTF-8 text.');}
  }
  async function prepare(kind,source){
    if(busy)return;clear();trigger=source;const seq=token;lock(true);status('Validating preview…');
    try{
      const r=repo();let value;
      if(kind==='ics'){
        const raw=await file('ics-file'),name=$('ics-name').value.trim();if(!name)throw Error('Enter a name for the imported calendar.');
        const parsed=parseICS(raw,{name}),current=await r.snapshot();
        const existing=new Set(current.data.events.flatMap(e=>[e.id,...(e.external?.source==='ics'?[e.external.sourceId]:[])]));
        if(parsed.events.some(e=>existing.has(e.external.sourceId)))throw Error('An event UID already exists on this device. Duplicate import refused.');
        value={...parsed,expectedRevision:current.revision};
      }else value=kind==='backup'?await r.previewRestore(await file('backup-file')):await r.previewRecovery();
      if(seq!==token||r!==getRepository())return;
      preview={kind,value,repo:r};
      if(kind==='ics')render('Import preview',value.calendar.name+' · '+value.events.length+' event(s)/series, '+value.exceptions.length+' exception(s). Creates a new calendar; existing records are kept.',value.warnings);
      else render(kind==='recovery'?'Recovery preview':'Backup preview',counts(value.data)+' · '+new Date(value.exportedAt).toLocaleString('en-GB')+'. Confirming replaces all Calendar records and saves the current data as recovery.',[]);
      status('');
    }catch(e){status(e.message||'Preview failed. Nothing changed.');returnFocus(null,!doc.activeElement||doc.activeElement===doc.body||doc.activeElement===source);}
    finally{lock(false);}
  }
  async function confirm(){
    if(!preview||busy)return;const p=preview,source=trigger,wasFocused=previewFocused();lock(true);
    let committed=false;
    try{
      if(repo()!==p.repo)throw Error('Calendar storage changed. Preview again.');
      if(p.kind==='ics')await p.repo.importCalendar(p.value);else await p.repo.restore(p.value);
      committed=true;clear();
      status(p.kind==='ics'?'Calendar imported. Recovery copy retained.':'Calendar data restored. Previous data retained as recovery.');
      // Reporting or repainting cannot undo a completed database transaction.
      try{notify(p.kind==='ics'?'Calendar imported.':'Calendar data restored.');}catch{}
      try{await onMutation({kind:'data',action:p.kind==='ics'?'import':'restore'});}
      catch{status('Data committed, but views could not refresh. Reload Calendar.');}
      await refresh();
    }catch(e){clear();status(committed?'Data committed, but status could not refresh. Reload Calendar.':e.message||'Change failed. Nothing was committed.');}
    finally{lock(false);returnFocus(source,wasFocused&&(!doc.activeElement||doc.activeElement===doc.body||previewFocused()));}
  }
  async function exportFile(kind){
    if(busy)return;const id=$('ics-calendar').value;lock(true);
    try{
      const r=repo(),date=new Date().toISOString().slice(0,10);
      if(kind==='backup'){
        const raw=await r.exportBackup();
        saveFile(doc,win,'calendar-backup-'+date+'.json',raw,'application/json');
      }else{
        const {data}=await r.snapshot();
        saveFile(doc,win,'calendar-'+date+'.ics',exportICS(data,id),'text/calendar;charset=utf-8');
      }
      status('Download requested. Keep the file private; verify it saved to your device.');
      try{await onExport();}catch{}
    }catch(e){status(e.message||'Export failed.');}
    finally{lock(false);}
  }
  async function refresh(){
    const seq=++refreshToken,r=getRepository();if(!r){hasRecovery=hasCalendars=false;lock(busy);$('recovery-status').textContent='Storage unavailable.';return;}
    try{
      const [catalogResult,recoveryResult]=await Promise.allSettled([r.listCalendars(),r.readRecovery()]);
      if(seq!==refreshToken||r!==getRepository())return;
      const catalog=catalogResult.status==='fulfilled'?catalogResult.value:{records:[]},recovery=recoveryResult.status==='fulfilled'?recoveryResult.value:null;
      const select=$('ics-calendar'),previous=select.value;
      select.replaceChildren(...catalog.records.map(c=>{const opt=doc.createElement('option');opt.value=c.id;opt.textContent=c.name;return opt;}));
      select.value=catalog.records.some(c=>c.id===previous)?previous:catalog.records[0]?.id??'';
      $('recovery-status').textContent=recoveryResult.status==='rejected'?'Recovery unavailable: '+(recoveryResult.reason?.message??'Read failed.'):recovery?'Recovery copy from '+new Date(recovery.capturedAt).toLocaleString('en-GB')+' · '+counts(recovery.data):'No recovery copy yet. Importing or restoring creates one.';
      hasRecovery=!!recovery;hasCalendars=!!catalog.records.length;lock(busy);
    }catch(e){if(seq!==refreshToken||r!==getRepository())return;$('recovery-status').textContent=e.message||'Recovery status unavailable.';hasRecovery=false;lock(busy);}
  }
  for(const [id,kind] of [['ics-preview','ics'],['backup-preview','backup'],['recovery-preview','recovery']])$(id).addEventListener('click',()=>void prepare(kind,$(id)));
  $('ics-export').addEventListener('click',()=>void exportFile('ics'));$('backup-export').addEventListener('click',()=>void exportFile('backup'));
  $('data-confirm').addEventListener('click',()=>void confirm());$('data-cancel').addEventListener('click',()=>{const focused=previewFocused();clear();lock(false);status('Preview cancelled. No data changed.');returnFocus(trigger,focused);});
  for(const id of ['ics-file','ics-name','backup-file'])$(id).addEventListener('change',()=>{if(!busy)clear();});
  lock(false);clear();
  return {refresh};
}
