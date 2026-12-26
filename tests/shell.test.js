import test from 'node:test';
import assert from 'node:assert/strict';

test('shell controller switches views/routes, saves sidebar and reports scoped offline readiness (DOM double)',async()=>{
  class Element extends EventTarget {
    dataset={};attrs=new Map();children=[];hidden=false;textContent='';
    setAttribute(k,v){this.attrs.set(k,String(v));}
    getAttribute(k){return this.attrs.get(k)??null;}
    removeAttribute(k){this.attrs.delete(k);}
    replaceChildren(...items){this.children=items;}
    focus(){doc.activeElement=this;}
    closest(){return this.inPage?this:null;}
    click(){this.dispatchEvent(new Event('click'));}
  }
  const doc=new EventTarget(),win=new EventTarget();
  const make=()=>Object.assign(new Element(),{ownerDocument:doc});
  const names=['app','toast','main','calendar-page','agenda-page','search-page','settings-page','page-title','view-title','view-description','month-title','today-date','agenda-date','version','sidebar-toggle','sidebar-setting','preferences-status','offline-status','offline-setting','storage-status'];
  const nodes=Object.fromEntries(names.map(id=>[id,make()]));
  nodes.app.dataset={route:'calendar',view:'month'};
  nodes['offline-status'].parentElement=make();
  const nav=['calendar','agenda','search','settings'].flatMap(route=>[make(),make()].map(el=>Object.assign(el,{dataset:{routeTarget:route}})));
  const back=Object.assign(make(),{dataset:{routeTarget:'calendar'},inPage:true}),views=['month','week','day'].map(view=>Object.assign(make(),{dataset:{viewTarget:view}}));
  doc.getElementById=id=>nodes[id];
  doc.querySelectorAll=s=>s==='[data-route-target]'?[...nav,back]:s==='nav [data-route-target]'?nav:views;
  doc.createElement=()=>make();
  doc.hidden=false;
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
  assert.deepEqual(calls,[['./sw.js',{scope:'./'}]]);
  views[1].click();assert.equal(nodes.app.dataset.view,'week');assert.equal(nodes['view-title'].textContent,'Week view');assert.equal(views[1].getAttribute('aria-pressed'),'true');assert.equal(views[0].getAttribute('aria-pressed'),'false');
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
