import test from 'node:test';
import assert from 'node:assert/strict';
import {createDOMDouble,monthIds} from './support/dom-double.js';
import {createIndexedDBDouble} from './support/idb-double.js';
import {LIST_IDS} from '../js/calendar/list-controller.js';
import {EDITOR_IDS} from '../js/calendar/editors.js';
import {openCalendarRepository} from '../js/data/storage.js';
import {makeCalendar} from '../js/data/model.js';

const waitFor=async(predicate,message)=>{
  for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}
  assert.fail(message);
};
const find=(root,fn)=>fn(root)?root:root.children.map(c=>find(c,fn)).find(Boolean);
test('app + repository double: saving a scheduled event preserves Day/Week and refreshes block',async()=>{
  const {doc,win,nodes:n,make}=createDOMDouble([...EDITOR_IDS,...LIST_IDS,...monthIds,'new-event','day-new-event','sidebar-new-calendar','settings-new-calendar','settings-calendar-list','settings-calendar-status','app','toast','main','calendar-page','agenda-page','search-page','settings-page','page-title','agenda-date','version','sidebar-toggle','sidebar-setting','preferences-status','offline-status','offline-setting','storage-status','day-panel']);
  n.app.dataset={route:'calendar',view:'month'};n['offline-status'].parentElement=make();doc.body=make();
  const views=['month','week','day'].map(view=>Object.assign(make(),{dataset:{viewTarget:view}}));
  doc.querySelectorAll=s=>s==='[data-view-target]'?views:[];
  win.location={origin:'https://example.test',protocol:'https:',hostname:'example.test'};
  win.parent=win;win.isSecureContext=false;
  const values=new Map(),double=createIndexedDBDouble();
  Object.defineProperties(globalThis,{
    document:{value:doc,configurable:true},window:{value:win,configurable:true},
    localStorage:{value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},configurable:true},
    navigator:{value:{locks:{request:async(name,options,callback)=>callback({name})}},configurable:true},
    indexedDB:{value:double.indexedDB,configurable:true},IDBKeyRange:{value:double.keyRange,configurable:true}
  });
  const repo=await openCalendarRepository();await repo.save('calendars',makeCalendar({name:'Personal',color:'#7AA9EF'}));
  await import('../js/app.js');
  await waitFor(()=>n['storage-status'].textContent==='Ready on this device','Storage did not initialize');
  views[2].click();await waitFor(()=>!!find(n['timeline-scroll'],x=>x.dataset.slotKey?.endsWith('|660')&&!x.disabled),'Day slot missing');
  find(n['timeline-scroll'],x=>x.dataset.slotKey?.endsWith('|660')).click();
  await waitFor(()=>n['event-dialog'].open,'Event editor did not open');
  assert.equal(n['event-start-time'].value,'11:00');
  n['event-title'].value='Scheduled event';n['event-form'].emit('submit');
  await waitFor(()=>!!find(n['timeline-scroll'],x=>x.dataset.scheduleEventKey),'Saved event did not repaint');
  assert.equal(n.app.dataset.view,'day');assert(!n['timeline-view'].hidden);
  const first=(await repo.snapshot()).data.events[0];assert.equal(first.title,'Scheduled event');
  views[1].click();find(n['timeline-scroll'],x=>x.dataset.eventId===first.id).click();
  await waitFor(()=>n['event-dialog'].open,'Week event editor did not open');
  n['event-title'].value='Scheduled edit';n['event-form'].emit('submit');
  await waitFor(()=>!!find(n['timeline-scroll'],x=>x.className==='schedule-event-title'&&x.textContent==='Scheduled edit'),'Edited block did not repaint');
  assert.equal(n.app.dataset.view,'week');assert.equal((await repo.get('events',first.id)).title,'Scheduled edit');
  n.toast.children.at(-1).click();repo.close();
});
