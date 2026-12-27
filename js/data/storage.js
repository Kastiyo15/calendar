import { APP } from '../config.js';
import { createBackup,previewBackup } from '../../vendor/dashboard-core-1.0.0/js/backup/backup.js';
import { bytes,shape } from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
import {
  DATA_VERSION,RECORD_STORES,SNAPSHOT_LIMITS,MAX_BACKUP_BYTES,DataError,validId,validRevision,
  validMeta,validDraft,validRecord,recordFromDraft,validSnapshot,validExceptionLink,eventFields,makeException,newId
} from './model.js';
import {occurrenceInfo,originalKey,truncatedRule} from './recurrence.js';
import { validInstant,validCivilDate,addCivilDays } from './dates.js';

export const DB_NAME='myspace-app-'+APP.id;
export const DB_VERSION=1;
const META='meta',RECOVERY='recovery',ALL=[...RECORD_STORES,META,RECOVERY];
const INDEXES={
  calendars:{},
  events:{
    calendarId:{keyPath:'calendarId'},
    startDate:{keyPath:'timing.startDate'},
    endDateExclusive:{keyPath:'timing.endDateExclusive'},
    startInstant:{keyPath:'timing.startInstant'},
    endInstant:{keyPath:'timing.endInstant'}
  },
  exceptions:{
    seriesId:{keyPath:'seriesId'},
    seriesOccurrence:{keyPath:['seriesId','occurrenceKey'],unique:true}
  },
  [META]:{},[RECOVERY]:{}
};
const fail=(code,message)=>{throw new DataError(code,message);};
function mapped(error){
  if(error instanceof DataError)return error;
  if(error?.name==='QuotaExceededError')return new DataError('quota','Device storage is full. Changes were not committed.');
  if(error?.name==='VersionError')return new DataError('unsupported-version','Calendar data was created by a newer application version. Nothing was changed.');
  if(error?.name==='ConstraintError')return new DataError('conflict','A record with that identifier already exists.');
  return new DataError('storage-unavailable','Calendar storage is unavailable or the transaction failed. Nothing was committed.');
}
function assertStore(store){if(!RECORD_STORES.includes(store))fail('invalid-store','Unknown Calendar record store.');}
function assertId(id){if(!validId(id))fail('invalid-id','Invalid record identifier.');}
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||new Error('IndexedDB request failed.'));
});
async function transaction(db,stores,mode,operation){
  let tx;
  try{tx=db.transaction(stores,mode);}catch(e){throw mapped(e);}
  const completion=new Promise((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error||new Error('Transaction aborted.'));
    tx.onerror=()=>{}; // request errors abort by default
  });
  completion.catch(()=>{}); // attach immediately; operation may be awaiting a failed request
  try{
    const result=await operation(tx);
    await completion; // never report success before native commit
    return result;
  }catch(e){
    try{tx.abort();}catch{}
    await completion.catch(()=>{});
    throw mapped(e);
  }
}
const store=(tx,name)=>tx.objectStore(name);
async function meta(tx){
  const value=await request(store(tx,META).get('state'));
  if(!validMeta(value))fail('unreadable-data','Calendar metadata is unreadable or unsupported. Nothing was overwritten.');
  return value;
}
const nextRevision=m=>{
  if(m.revision>=Number.MAX_SAFE_INTEGER)fail('revision-limit','Calendar revision limit reached. Export your data before upgrading.');
  return m.revision+1;
};
async function readRecord(tx,name,id,m){
  const value=await request(store(tx,name).get(id));
  if(value===undefined)return null;
  if(!validRecord(name,value)||value.id!==id||value.revision>m.revision)
    fail('unreadable-data','An existing Calendar record is unreadable or unsupported. Nothing was overwritten.');
  return value;
}
function checkExpected(current,expected){
  if(expected!==null&&(!validRevision(expected)||expected===0))fail('invalid-revision','Supply the expected record revision, or null for a new record.');
  if((current?.revision??null)!==expected)fail('conflict','This record changed in another tab. Reload it before saving.');
}
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?
  Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
async function validateLinks(tx,name,draft,current,m){
  if(name==='events'){
    if(!await readRecord(tx,'calendars',draft.calendarId,m))fail('missing-calendar','Calendar does not exist.');
    if(current&&(!equal(current.timing,draft.timing)||!equal(current.recurrence,draft.recurrence))){
      if(await request(store(tx,'exceptions').index('seriesId').count(draft.id)))
        fail('series-has-exceptions','Series dates or repeat rules cannot change while exceptions exist. Edit individual occurrences or split the series instead.');
    }
  }
  if(name==='exceptions'){
    const series=await readRecord(tx,'events',draft.seriesId,m);
    if(!validExceptionLink(draft,series))fail('missing-series','Exception must refer to a recurring event and a valid original occurrence key.');
    if(current&&(current.seriesId!==draft.seriesId||current.occurrenceKey!==draft.occurrenceKey))
      fail('immutable-occurrence','An exception must keep its original series and occurrence key.');
    const duplicate=await request(store(tx,'exceptions').index('seriesOccurrence').get([draft.seriesId,draft.occurrenceKey]));
    if(duplicate&&duplicate.id!==draft.id)fail('conflict','This occurrence already has an exception.');
  }
}
async function getSnapshot(tx,m){
  const lists=await Promise.all(RECORD_STORES.map(name=>request(store(tx,name).getAll(undefined,SNAPSHOT_LIMITS[name]+1))));
  const data=Object.fromEntries(RECORD_STORES.map((name,i)=>[name,lists[i]]));
  if(RECORD_STORES.some(name=>data[name].length>SNAPSHOT_LIMITS[name]))fail('backup-limit','The snapshot exceeds the current backup record limit.');
  if(!validSnapshot(data)||RECORD_STORES.some(name=>data[name].some(record=>record.revision>m.revision)))
    fail('unreadable-data','Saved records are unreadable or inconsistent. Nothing was overwritten.');
  return data;
}
function checkedRecovery(value){
  if(value===undefined)return null;
  if(!shape(value,['id','schemaVersion','capturedAt','revision','data'])||value.id!=='latest'||value.schemaVersion!==DATA_VERSION||
    !validInstant(value.capturedAt)||!validRevision(value.revision)||!validSnapshot(value.data)||
    RECORD_STORES.some(name=>value.data[name].some(record=>record.revision>value.revision)))
    fail('unreadable-recovery','The recovery snapshot is unreadable. Nothing was overwritten.');
  return value;
}
// Only a blank database has a migration today. Future upgrades must explicitly
// validate/snapshot old data before committing their versionchange transaction.
function upgrade(request,event){
  const db=request.result;
  if(event.oldVersion!==0||event.newVersion!==DB_VERSION){request.transaction.abort();return;}
  for(const name of ALL){
    const s=db.createObjectStore(name,{keyPath:'id'});
    for(const [index,definition] of Object.entries(INDEXES[name]))
      s.createIndex(index,definition.keyPath,{unique:!!definition.unique});
    if(name===META)s.add({id:'state',schemaVersion:DATA_VERSION,revision:0});
  }
}
function checkPhysicalSchema(db){
  if(db.version!==DB_VERSION||ALL.some(name=>!db.objectStoreNames.contains(name))||db.objectStoreNames.length!==ALL.length)
    fail('unsupported-version','Unexpected Calendar database layout. Nothing was changed.');
  return transaction(db,ALL,'readonly',async tx=>{
    for(const name of ALL){
      const s=store(tx,name),indexes=INDEXES[name];
      if(s.keyPath!=='id'||s.autoIncrement||s.indexNames.length!==Object.keys(indexes).length)
        fail('unsupported-version','Unexpected Calendar store layout.');
      for(const [key,definition] of Object.entries(indexes)){
        if(!s.indexNames.contains(key))fail('unsupported-version','Required Calendar index is missing.');
        const idx=s.index(key);
        if(!equal(idx.keyPath,definition.keyPath)||idx.unique!==!!definition.unique||idx.multiEntry)
          fail('unsupported-version','Unexpected Calendar index layout.');
      }
    }
    return meta(tx);
  });
}
export function openDatabase({indexedDB=globalThis.indexedDB,name=DB_NAME,onStatus=()=>{}}={}){
  // Dedicated test databases are isolated by an explicit suffix. The public
  // app never chooses a name based on imported data or a sibling application.
  if(name!==DB_NAME&&!/^myspace-app-calendar-test-[0-9a-f-]{36}$/.test(name))
    return Promise.reject(new DataError('invalid-database','Invalid Calendar database name.'));
  return new Promise((resolve,reject)=>{
    if(!indexedDB)return reject(new DataError('storage-unavailable','IndexedDB is unavailable in this browser.'));
    let req,blocked=false,failedUpgrade=null;
    try{req=indexedDB.open(name,DB_VERSION);}catch(e){reject(mapped(e));return;}
    req.onupgradeneeded=event=>{try{upgrade(req,event);}catch(e){failedUpgrade=e;try{req.transaction.abort();}catch{}}};
    req.onblocked=()=>{blocked=true;reject(new DataError('blocked','Calendar database upgrade is blocked. Close other Calendar tabs and reload.'));};
    req.onerror=()=>reject(mapped(failedUpgrade||req.error));
    req.onsuccess=async()=>{
      const db=req.result;
      if(blocked){db.close();return;}
      db.onversionchange=()=>{db.close();onStatus({state:'closed',code:'version-change',message:'Calendar data version changed. Reload this tab.'});};
      db.onclose=()=>onStatus({state:'closed',code:'closed',message:'Calendar storage closed unexpectedly. Reload this tab.'});
      try{await checkPhysicalSchema(db);resolve(db);}catch(e){db.close();reject(mapped(e));}
    };
  });
}

export function createRepository(db,{keyRange=globalThis.IDBKeyRange,clock=()=>new Date()}={}){
  const readRevision=()=>transaction(db,[META],'readonly',async tx=>(await meta(tx)).revision);
  async function get(name,id){
    assertStore(name);assertId(id);
    return transaction(db,[META,name],'readonly',async tx=>readRecord(tx,name,id,await meta(tx)));
  }
  async function page(name,{afterId=null,limit=100,expectedRevision}={}){
    assertStore(name);
    if(afterId!==null){assertId(afterId);if(!validRevision(expectedRevision))fail('invalid-revision','Supply the previous page revision.');}
    if(!Number.isSafeInteger(limit)||limit<1||limit>250)fail('invalid-limit','Page limit must be 1–250.');
    return transaction(db,[META,name],'readonly',async tx=>{
      const m=await meta(tx);
      if(expectedRevision!==undefined&&m.revision!==expectedRevision)fail('conflict','Calendar data changed during pagination. Restart the list.');
      if(afterId!==null&&!keyRange)fail('storage-unavailable','IndexedDB key ranges are unavailable.');
      const rows=await request(store(tx,name).getAll(afterId===null?undefined:keyRange.lowerBound(afterId,true),limit+1));
      if(rows.some(v=>!validRecord(name,v)||v.revision>m.revision))fail('unreadable-data','Saved records are unreadable or unsupported.');
      const records=rows.slice(0,limit);
      return {records,nextAfter:rows.length>limit?records.at(-1).id:null,revision:m.revision};
    });
  }
  async function readCalendarList(tx,m){
    const records=await request(store(tx,'calendars').getAll(undefined,SNAPSHOT_LIMITS.calendars+1));
    if(records.length>SNAPSHOT_LIMITS.calendars)fail('window-limit','Too many calendars for this view.');
    if(records.some(c=>!validRecord('calendars',c)||c.revision>m.revision))
      fail('unreadable-data','Saved calendars are unreadable or unsupported.');
    return records;
  }
  let recurrenceCache=null;
  const listCalendars=()=>transaction(db,[META,'calendars'],'readonly',async tx=>{
    const m=await meta(tx);
    return {records:await readCalendarList(tx,m),revision:m.revision};
  });
  // Read a bounded date window and the calendar metadata in one transaction.
  // Timed bounds are conservative UTC envelopes supplied by the view; exact
  // display-zone day coverage is determined by the pure projection layer.
  async function queryDateWindow({startDate,endDateExclusive,startInstant,endInstant}={}){
    if(!validCivilDate(startDate)||!validCivilDate(endDateExclusive)||startDate>=endDateExclusive||
      !validInstant(startInstant)||!validInstant(endInstant)||startInstant>=endInstant)
      fail('invalid-window','Invalid Calendar date window.');
    let latest;
    try{latest=addCivilDays(startDate,62);}catch{fail('invalid-window','Invalid Calendar date window.');}
    if(endDateExclusive>latest||Date.parse(endInstant)-Date.parse(startInstant)>66*86400000||
      startInstant>startDate+'T00:00:00.000Z'||endInstant<endDateExclusive+'T00:00:00.000Z')
      fail('invalid-window','Calendar query exceeds the supported date-window bounds.');
    if(!keyRange)fail('storage-unavailable','IndexedDB key ranges are unavailable.');
    return transaction(db,[META,'calendars','events','exceptions'],'readonly',async tx=>{
      const m=await meta(tx),eventStore=store(tx,'events');
      const calendars=await readCalendarList(tx,m);
      const calendarIds=new Set(calendars.map(c=>c.id));
      async function candidates(startIndex,endIndex,from,to,kind){
        // Half-open overlaps: starts before end AND ends after start. Pick the
        // smaller index scan instead of loading every historical/future event.
        const upper=keyRange.upperBound(to,true),lower=keyRange.lowerBound(from,true);
        const starts=eventStore.index(startIndex),ends=eventStore.index(endIndex);
        const [a,b]=await Promise.all([request(starts.count(upper)),request(ends.count(lower))]);
        const count=Math.min(a,b);
        if(count>SNAPSHOT_LIMITS.events)fail('window-limit','Calendar has too many records to query this window safely.');
        const rows=await request((a<=b?starts:ends).getAll(a<=b?upper:lower,count+1));
        if(rows.length!==count||rows.some(e=>!validRecord('events',e)||e.revision>m.revision||
          e.timing.kind!==kind||!calendarIds.has(e.calendarId)))
          fail('unreadable-data','Saved event records are unreadable or inconsistent.');
        return rows.filter(e=>kind==='all-day'?
          e.timing.startDate<endDateExclusive&&e.timing.endDateExclusive>startDate:
          e.timing.startInstant<endInstant&&e.timing.endInstant>startInstant);
      }
      const [allDay,timed]=await Promise.all([
        candidates('startDate','endDateExclusive',startDate,endDateExclusive,'all-day'),
        candidates('startInstant','endInstant',startInstant,endInstant,'timed')
      ]);
      // Schema v1 has no recurrence index. Cache a bounded master/exception scan
      // per committed revision; retain indexed overlap queries for ordinary events.
      if(recurrenceCache?.revision!==m.revision){
        const [records,exceptions]=await Promise.all([
          request(eventStore.getAll(undefined,SNAPSHOT_LIMITS.events+1)),
          request(store(tx,'exceptions').getAll(undefined,SNAPSHOT_LIMITS.exceptions+1))
        ]);
        if(records.length>SNAPSHOT_LIMITS.events||exceptions.length>SNAPSHOT_LIMITS.exceptions)
          fail('window-limit','Too many stored series or exceptions to safely display.');
        if(records.some(e=>!validRecord('events',e)||e.revision>m.revision||!calendarIds.has(e.calendarId))||
          exceptions.some(e=>!validRecord('exceptions',e)||e.revision>m.revision))
          fail('unreadable-data','Stored recurring events or exceptions are unreadable.');
        const masters=records.filter(e=>e.recurrence),byId=new Map(masters.map(e=>[e.id,e]));
        if(exceptions.some(e=>!validExceptionLink(e,byId.get(e.seriesId))))fail('unreadable-data','A recurrence exception has an invalid original occurrence.');
        recurrenceCache={revision:m.revision,masters,exceptions};
      }
      const events=[...allDay,...timed].filter(e=>!e.recurrence);
      const masters=recurrenceCache.masters;
      if(events.length>5000||masters.length>5000)fail('window-limit','Too many events or recurring series to display safely.');
      return {revision:m.revision,calendars,events:[...events,...structuredClone(masters)],exceptions:structuredClone(recurrenceCache.exceptions)};
    });
  }
  async function save(name,draft,{expectedRevision=null}={}){
    assertStore(name);
    // Clone once, so a caller cannot mutate the draft during an IDB request.
    let input;try{input=structuredClone(draft);}catch{fail('invalid-record','Invalid Calendar record.');}
    if(!validDraft(name,input))fail('invalid-record','Invalid Calendar record.');
    return transaction(db,[META,...RECORD_STORES],'readwrite',async tx=>{
      const m=await meta(tx),current=await readRecord(tx,name,input.id,m);
      checkExpected(current,expectedRevision);
      await validateLinks(tx,name,input,current,m);
      const revision=nextRevision(m);
      const record=recordFromDraft(name,input,current,revision,clock().toISOString());
      await request(store(tx,name).put(record));
      await request(store(tx,META).put({...m,revision}));
      return record;
    });
  }
  async function remove(name,id,{expectedRevision}={}){
    assertStore(name);assertId(id);
    return transaction(db,[META,...RECORD_STORES],'readwrite',async tx=>{
      const m=await meta(tx),current=await readRecord(tx,name,id,m);
      if(!current)fail('not-found','Calendar record no longer exists.');
      checkExpected(current,expectedRevision);
      if(name==='calendars'&&await request(store(tx,'events').index('calendarId').count(id)))
        fail('referenced','Move or remove the calendar’s events before deleting it.');
      if(name==='events'&&await request(store(tx,'exceptions').index('seriesId').count(id)))
        fail('referenced','Remove the series exceptions before deleting it.');
      const revision=nextRevision(m);
      await request(store(tx,name).delete(id));
      await request(store(tx,META).put({...m,revision}));
      return revision;
    });
  }
  const seriesDraft=record=>Object.fromEntries(eventFields.map(key=>[key,record[key]]));
  async function seriesState(tx,id,key,m){
    const series=await readRecord(tx,'events',id,m);
    if(!series?.recurrence)fail('missing-series','Recurring series no longer exists.');
    const info=key===null?null:occurrenceInfo(series,key);
    if(key!==null&&!info)fail('missing-occurrence','This occurrence no longer exists. Refresh the calendar.');
    const exceptions=await request(store(tx,'exceptions').index('seriesId').getAll(id,SNAPSHOT_LIMITS.exceptions+1));
    if(exceptions.length>SNAPSHOT_LIMITS.exceptions||exceptions.some(x=>!validRecord('exceptions',x)||x.revision>m.revision||!validExceptionLink(x,series)))
      fail('unreadable-data','Series exceptions are unreadable.');
    return {series,info,exceptions,exception:exceptions.find(x=>x.occurrenceKey===key)??null};
  }
  async function getSeriesContext(id,key){
    assertId(id);
    return transaction(db,[META,'events','exceptions'],'readonly',async tx=>{
      const m=await meta(tx);
      return {...await seriesState(tx,id,key,m),dataRevision:m.revision};
    });
  }
  async function saveOccurrence(id,key,{override=null,cancel=false,expectedSeriesRevision,expectedExceptionRevision=null}={}){
    assertId(id);
    if(!cancel&&!override)fail('invalid-record','An occurrence override is required.');
    if(cancel&&override)fail('invalid-record','A cancelled occurrence cannot have an override.');
    const input=structuredClone(override);
    return transaction(db,[META,...RECORD_STORES],'readwrite',async tx=>{
      const m=await meta(tx),{series,exception}=await seriesState(tx,id,key,m);
      checkExpected(series,expectedSeriesRevision);checkExpected(exception,expectedExceptionRevision);
      const draft=makeException({id:exception?.id??newId(),seriesId:id,occurrenceKey:key,kind:cancel?'cancel':'override',override:cancel?null:input});
      const revision=nextRevision(m),record=recordFromDraft('exceptions',draft,exception,revision,clock().toISOString());
      await request(store(tx,'exceptions').put(record));await request(store(tx,META).put({...m,revision}));
      return record;
    });
  }
  // Series-wide deletion/splitting is atomic and revision-bound, including
  // exceptions. Never silently detach a moved or cancelled future occurrence.
  async function changeSeries(id,key,{action,draft=null,expectedSeriesRevision,expectedDataRevision}={}){
    assertId(id);
    if(!['delete-series','delete-following','split'].includes(action))fail('invalid-operation','Unknown recurring event operation.');
    let input=draft===null?null:structuredClone(draft);
    if(action==='split'&&(!input||!validDraft('events',input)||input.id===id))
      fail('invalid-record','A new valid recurring series is required.');
    return transaction(db,[META,...RECORD_STORES],'readwrite',async tx=>{
      const m=await meta(tx);
      if(m.revision!==expectedDataRevision)fail('conflict','Calendar changed in another tab. Reopen the editor to review series changes.');
      const {series,info,exceptions}=await seriesState(tx,id,key,m);
      checkExpected(series,expectedSeriesRevision);
      const first=key===originalKey(series),revision=nextRevision(m),now=clock().toISOString();
      if(action==='delete-series'||action==='delete-following'&&first){
        for(const x of exceptions)await request(store(tx,'exceptions').delete(x.id));
        await request(store(tx,'events').delete(id));
        await request(store(tx,META).put({...m,revision}));return {revision,record:null};
      }
      if(first||!key)fail('invalid-operation','Choose a later occurrence to split the series.');
      const prefix=recordFromDraft('events',{...seriesDraft(series),recurrence:truncatedRule(series,key,info)},series,revision,now);
      const future=exceptions.filter(x=>x.occurrenceKey>=key);
      let record=null;
      if(action==='split'){
        if(await readRecord(tx,'events',input.id,m))fail('conflict','New series ID is already in use.');
        if(!await readRecord(tx,'calendars',input.calendarId,m))fail('missing-calendar','Calendar does not exist.');
        if(future.some(x=>x.occurrenceKey!==key&&!validExceptionLink({...x,seriesId:input.id},input)))
          fail('series-has-exceptions','Some future exceptions no longer match the new schedule. Keep the repeat pattern or edit those occurrences individually.');
        record=recordFromDraft('events',input,null,revision,now);
        await request(store(tx,'events').put(record));
        for(const x of future){
          if(x.occurrenceKey===key){await request(store(tx,'exceptions').delete(x.id));continue;}
          const next=recordFromDraft('exceptions',{id:x.id,seriesId:input.id,occurrenceKey:x.occurrenceKey,kind:x.kind,override:x.override},x,revision,now);
          await request(store(tx,'exceptions').put(next));
        }
      }else for(const x of future)await request(store(tx,'exceptions').delete(x.id));
      await request(store(tx,'events').put(prefix));await request(store(tx,META).put({...m,revision}));
      return {revision,record};
    });
  }
  const snapshot=()=>transaction(db,[META,...RECORD_STORES],'readonly',async tx=>{
    const m=await meta(tx);
    return {revision:m.revision,data:await getSnapshot(tx,m)};
  });
  async function exportBackup(){
    const state=await snapshot();
    // Snapshot was already structurally checked, and contains only explicit
    // allowlisted record fields, never preferences, credentials or caches.
    return createBackup({appId:APP.id,schemaVersion:DATA_VERSION,data:state.data,select:v=>({calendars:v.calendars,events:v.events,exceptions:v.exceptions}),
      validate:validSnapshot,now:clock(),maxBytes:MAX_BACKUP_BYTES});
  }
  async function previewRestore(raw){
    const result=previewBackup(raw,{appId:APP.id,schemaVersion:DATA_VERSION,
      validate:v=>validSnapshot(v,{verifyZone:true}),maxBytes:MAX_BACKUP_BYTES});
    if(!result.ok)fail('invalid-backup','Backup rejected: '+result.reason);
    return {expectedRevision:await readRevision(),data:result.value,exportedAt:result.exportedAt};
  }
  const readRecovery=()=>transaction(db,[RECOVERY],'readonly',async tx=>checkedRecovery(await request(store(tx,RECOVERY).get('latest'))));
  async function previewRecovery(){
    return transaction(db,[META,RECOVERY],'readonly',async tx=>{
      const m=await meta(tx),r=checkedRecovery(await request(store(tx,RECOVERY).get('latest')));
      if(!r)fail('no-recovery','No recovery snapshot exists.');
      if(!validSnapshot(r.data,{verifyZone:true}))fail('invalid-backup','Recovery needs a time-zone review before restoration.');
      return {expectedRevision:m.revision,data:r.data,exportedAt:r.capturedAt};
    });
  }
  // The caller must show a preview and obtain explicit replacement consent
  // before invoking restore. CAL-11 will add the actual UI. One transaction
  // snapshots the current data, replaces records and advances all revisions.
  async function restore(preview){
    if(!preview||!validRevision(preview.expectedRevision))fail('invalid-backup','Invalid restore preview.');
    let data;try{data=structuredClone(preview.data);}catch{fail('invalid-backup','Invalid restore data.');}
    const expectedRevision=preview.expectedRevision;
    if(!validSnapshot(data,{verifyZone:true})||bytes(JSON.stringify(data))>MAX_BACKUP_BYTES)
      fail('invalid-backup','Invalid or oversized restore data.');
    return transaction(db,ALL,'readwrite',async tx=>{
      const m=await meta(tx);
      if(m.revision!==expectedRevision)fail('conflict','Calendar changed since preview. Preview the backup again.');
      // Do not silently destroy unreadable recovery data.
      checkedRecovery(await request(store(tx,RECOVERY).get('latest')));
      const prior=await getSnapshot(tx,m),capturedAt=clock().toISOString(),revision=nextRevision(m);
      if(!validInstant(capturedAt))fail('invalid-clock','Device time is outside the supported range.');
      if(bytes(JSON.stringify(prior))>MAX_BACKUP_BYTES)fail('backup-limit','Current data is too large to retain a recovery snapshot.');
      await request(store(tx,RECOVERY).put({id:'latest',schemaVersion:DATA_VERSION,capturedAt,revision:m.revision,data:prior}));
      for(const name of RECORD_STORES){
        const target=store(tx,name);
        await request(target.clear());
        // Revisions are local concurrency tokens; never resurrect an old revision.
        for(const record of data[name])await request(target.put({...record,revision}));
      }
      await request(store(tx,META).put({...m,revision}));
      return revision;
    });
  }
  async function importCalendar(preview){
    if(!preview||!validRevision(preview.expectedRevision))fail('invalid-import','Invalid import preview.');
    const {calendar,events,exceptions,expectedRevision}=structuredClone(preview);
    if(!validDraft('calendars',calendar)||!Array.isArray(events)||!events.length||events.length>10000||
      !Array.isArray(exceptions)||exceptions.length>10000||!events.every(e=>validDraft('events',e)&&e.calendarId===calendar.id)||
      !exceptions.every(e=>validDraft('exceptions',e)))fail('invalid-import','Invalid calendar import.');
    const eventIds=new Set(events.map(e=>e.id)),uids=new Set(events.map(e=>e.external?.sourceId));
    if(eventIds.size!==events.length||uids.size!==events.length||events.some(e=>e.external?.source!=='ics')||exceptions.some(e=>!eventIds.has(e.seriesId)))fail('invalid-import','Invalid or duplicate ICS records.');
    return transaction(db,ALL,'readwrite',async tx=>{
      const m=await meta(tx);if(m.revision!==expectedRevision)fail('conflict','Calendar changed since preview. Preview the import again.');
      checkedRecovery(await request(store(tx,RECOVERY).get('latest')));
      const prior=await getSnapshot(tx,m),revision=nextRevision(m),capturedAt=clock().toISOString();
      const existing=new Set(prior.events.flatMap(e=>[e.id,...(e.external?.source==='ics'?[e.external.sourceId]:[])]));
      if(events.some(e=>e.external?.source==='ics'&&existing.has(e.external.sourceId)))fail('duplicate-import','An event UID already exists on this device. Import into a fresh profile or remove the duplicate deliberately.');
      const incoming={calendars:[calendar],events,exceptions},records=Object.fromEntries(RECORD_STORES.map(name=>[name,incoming[name].map(d=>recordFromDraft(name,d,null,revision,capturedAt))]));
      const combined=Object.fromEntries(RECORD_STORES.map(name=>[name,[...prior[name],...records[name]]]));
      if(!validSnapshot(combined)||bytes(JSON.stringify(combined))>MAX_BACKUP_BYTES||bytes(JSON.stringify(prior))>MAX_BACKUP_BYTES)fail('invalid-import','Import exceeds limits or contains duplicate/invalid records.');
      await request(store(tx,RECOVERY).put({id:'latest',schemaVersion:DATA_VERSION,capturedAt,revision:m.revision,data:prior}));
      for(const name of RECORD_STORES)for(const record of records[name])await request(store(tx,name).add(record));
      await request(store(tx,META).put({...m,revision}));return {revision,calendar:records.calendars[0]};
    });
  }
  return Object.freeze({readRevision,get,page,listCalendars,queryDateWindow,getSeriesContext,saveOccurrence,changeSeries,save,remove,snapshot,exportBackup,previewRestore,readRecovery,previewRecovery,restore,importCalendar,close:()=>db.close()});
}
export async function openCalendarRepository(options={}){
  const db=await openDatabase(options);
  return createRepository(db,options);
}
