import { openCalendarRepository,DB_NAME } from '../../js/data/storage.js';
import { makeCalendar,makeEvent,makeException,newId,timedTiming,recurrenceRule } from '../../js/data/model.js';
import { addLocalDays,resolveLocalDateTime } from '../../js/data/dates.js';

const run=document.getElementById('run'),status=document.getElementById('status'),results=document.getElementById('results');
const assert=(condition,message)=>{if(!condition)throw Error(message);};
async function rejects(promise,code){
  try{await promise;}catch(e){assert(e.code===code,'Expected '+code+', received '+e.code);return;}
  throw Error('Expected rejection: '+code);
}
function log(s){const li=document.createElement('li');li.textContent=s;results.append(li);}
function deleteTest(name){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.deleteDatabase(name);
    req.onsuccess=resolve;req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Test database cleanup blocked.'));
  });
}
run.addEventListener('click',async()=>{
  run.disabled=true;results.replaceChildren();status.textContent='Testing native IndexedDB…';
  const name=DB_NAME+'-test-'+newId(),connections=[];
  const open=async()=>{const repo=await openCalendarRepository({name});connections.push(repo);return repo;};
  let failed=false;
  try{
    let repo=await open();
    assert((await repo.snapshot()).revision===0,'Fresh database not empty');
    log('PASS: created isolated v1 database');
    const c=makeCalendar({name:'Synthetic calendar',color:'#6E91D2'});
    const calendar=await repo.save('calendars',c);
    const timing=timedTiming({timeZone:'Europe/London',startLocal:'2026-03-28T09:00',endLocal:'2026-03-28T10:00'});
    const e=makeEvent({calendarId:calendar.id,title:'Synthetic event',timing,recurrence:recurrenceRule({frequency:'daily'})});
    const record=await repo.save('events',e);
    const exception=makeException({seriesId:e.id,occurrenceKey:'2026-03-29T09:00:00',kind:'cancel'});
    await repo.save('exceptions',exception);
    repo.close();
    repo=await open();
    assert((await repo.get('events',record.id)).revision===record.revision,'Record missing after reopen');
    assert((await repo.snapshot()).data.exceptions.length===1,'Exception missing after reopen');
    log('PASS: calendar, event and exception persisted after reopen');
    const window=await repo.queryDateWindow({startDate:'2026-03-23',endDateExclusive:'2026-04-06',startInstant:'2026-03-21T00:00:00.000Z',endInstant:'2026-04-08T00:00:00.000Z'});
    assert(window.events.some(v=>v.id===record.id)&&window.calendars.some(v=>v.id===calendar.id),'Indexed date window did not return overlapping event');
    log('PASS: indexed date-window query returns overlapping record');
    assert(resolveLocalDateTime(addLocalDays(timing.startLocal,1),timing.timeZone).instant==='2026-03-29T08:00:00.000Z','Wall-time DST change failed');
    log('PASS: local recurring time across UK DST boundary');
    const second=await open();
    const outcome=await Promise.allSettled([
      repo.save('events',{...e,title:'Edit A'},{expectedRevision:record.revision}),
      second.save('events',{...e,title:'Edit B'},{expectedRevision:record.revision})
    ]);
    assert(outcome.filter(r=>r.status==='fulfilled').length===1,'Expected exactly one commit');
    assert(outcome.some(r=>r.status==='rejected'&&r.reason.code==='conflict'),'Expected stale-write conflict');
    log('PASS: competing connections reject stale edit');
    const raw=await repo.exportBackup(),preview=await repo.previewRestore(raw);
    const current=await repo.get('events',e.id);
    await repo.save('events',{...e,title:'Before restore'},{expectedRevision:current.revision});
    await rejects(repo.restore(preview),'conflict');
    await repo.restore(await repo.previewRestore(raw));
    assert((await repo.get('events',e.id)).title===current.title,'Restore failed');
    const recovery=await repo.previewRecovery();
    await repo.restore(recovery);
    assert((await repo.get('events',e.id)).title==='Before restore','Recovery failed');
    log('PASS: stale preview refused, restore and recovery committed atomically');
  }catch(e){failed=true;log('FAIL: '+(e.message||e));}
  finally{
    for(const repo of connections)repo.close();
    try{await deleteTest(name);log('PASS: isolated test database removed');}
    catch(e){failed=true;log('FAIL: cleanup could not finish for '+name+'. '+e.message);}
    status.textContent=failed?'Storage integration test failed.':'All native browser storage checks passed.';
    run.disabled=false;
  }
});
