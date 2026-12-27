import {FEED_IDS} from '../js/calendar/event-feeds.js';
import {PAYMENT_DETAIL_IDS} from '../js/calendar/payment-details.js';
import {REMINDER_IDS} from '../js/calendar/reminders.js';
import {BACKUP_IDS} from '../js/calendar/backup-controller.js';
import {INTEGRATION_IDS} from '../js/calendar/integrations.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {LIST_IDS} from '../js/calendar/list-controller.js';
import {EDITOR_IDS} from '../js/calendar/editors.js';
import {createDOMDouble,monthIds} from './support/dom-double.js';

test('shell controller switches views/routes, saves sidebar and reports scoped offline readiness (DOM double)',async()=>{
  const {doc,win,nodes,make}=createDOMDouble([...REMINDER_IDS,...BACKUP_IDS,...INTEGRATION_IDS,...EDITOR_IDS,...LIST_IDS,...monthIds,...FEED_IDS,...PAYMENT_DETAIL_IDS,'display-default','display-weekends','display-month-times','display-compact','display-swipe','display-status','new-event','day-new-event','sidebar-new-calendar','settings-new-calendar','settings-calendar-list','settings-calendar-status','app','toast','main','calendar-page','agenda-page','search-page','settings-page','page-title','view-title','view-description','agenda-date','version','sidebar-toggle','sidebar-setting','preferences-status','offline-status','offline-setting','storage-status']);
  nodes.app.dataset={route:'calendar',view:'month'};
  nodes['offline-status'].parentElement=make();
  const nav=['calendar','agenda','search','settings'].flatMap(route=>[make(),make()].map(el=>Object.assign(el,{dataset:{routeTarget:route}})));
  const back=Object.assign(make(),{dataset:{routeTarget:'calendar'},inPage:true}),views=['month','week','day'].map(view=>Object.assign(make(),{dataset:{viewTarget:view}}));
  doc.querySelectorAll=s=>s==='[data-route-target]'?[...nav,back]:s==='nav [data-route-target]'?nav:views;
  win.location={origin:'https://example.test',protocol:'https:',hostname:'example.test'};
  win.parent=win;win.isSecureContext=true;
  const data=new Map(),calls=[];
  const registration=Object.assign(new EventTarget(),{active:{state:'activated'}});
  Object.defineProperties(globalThis,{
    document:{value:doc,configurable:true},
    window:{value:win,configurable:true},
    localStorage:{value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},configurable:true},
    navigator:{value:{locks:{request:async (name,options,callback)=>callback({name})},serviceWorker:{register:async(url,options)=>{calls.push([url,options]);return registration;}}},configurable:true}
  });
  await import('../js/app.js');
  await new Promise(r=>setImmediate(r));
  assert.equal(nodes.app.dataset.sidebar,'expanded');
  assert.equal(nodes['offline-status'].textContent,'Offline shell ready');
  assert.equal(nodes['storage-status'].textContent,'IndexedDB is unavailable in this browser.');
  assert.equal(nodes['day-status'].textContent,'IndexedDB is unavailable in this browser.');
  assert(!nodes['month-grid'].hidden);assert(nodes['timeline-view'].hidden);
  assert.deepEqual(calls,[['./sw.js',{scope:'./'}]]);
  views[1].click();assert.equal(nodes.app.dataset.view,'week');assert(!nodes['timeline-view'].hidden);assert(nodes['month-grid'].hidden);assert.equal(views[1].getAttribute('aria-pressed'),'true');assert.equal(views[0].getAttribute('aria-pressed'),'false');
  nav[2].click();
  assert.equal(nodes.app.dataset.route,'agenda');assert(nodes['calendar-page'].hidden);assert(!nodes['agenda-page'].hidden);assert.equal(nav[2].getAttribute('aria-current'),'page');assert.equal(nav[3].getAttribute('aria-current'),'page');
  back.click();assert.equal(doc.activeElement,nodes.main);assert(!nodes['calendar-page'].hidden);
  nav[6].click();assert.equal(nodes['page-title'].textContent,'Settings');
  nodes['sidebar-toggle'].click();await new Promise(r=>setImmediate(r));
  assert.equal(nodes.app.dataset.sidebar,'collapsed');assert.equal(nodes['sidebar-toggle'].getAttribute('aria-expanded'),'false');
  assert.equal(JSON.parse(data.get('myspace.app.calendar.preferences.v1')).data.sidebarCollapsed,true);
  nodes['sidebar-setting'].click();await new Promise(r=>setImmediate(r));
  assert.equal(nodes.app.dataset.sidebar,'expanded');
});
