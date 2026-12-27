// Optional native-browser gate. Runs a fresh Chromium profile against a random
// loopback port, never the user's deployed app or personal data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {FEED_KEY,FEED_DETAIL_KEY,makeEventFeed,makePaymentDetails} from '../js/calendar/event-feed-contract.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  try{
    let path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/calendar'){res.writeHead(302,{Location:'/calendar/'}).end();return;}
    if(!path.startsWith('/calendar/')){res.writeHead(404).end();return;}
    path=path.slice('/calendar/'.length);if(!path||path.endsWith('/'))path+='index.html';
    const file=resolve(root,path);
    if(!file.startsWith(resolve(root)+sep)){res.writeHead(403).end();return;}
    const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const base='http://127.0.0.1:'+server.address().port+'/calendar/';
let browser,context;
const pause=(ms)=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=15000){const deadline=Date.now()+ms;while(Date.now()<deadline){if(await fn())return;await pause(100);}throw Error('Timed out: '+label);}
const text=async(page,selector,match)=>until(async()=>match.test(await page.locator(selector).textContent()??''),selector+' '+match);
const route=(page,name)=>page.locator('[data-route-target="'+name+'"]:visible').first().click();
const eventRow=(page,title)=>page.locator('#day-events .day-event-button').filter({hasText:title});
const ready=async(page)=>{await text(page,'#storage-status',/^Ready on this device$/);await page.locator('#new-event').waitFor({state:'visible'});};
const closed=(page,id)=>page.locator('#'+id+'-dialog').waitFor({state:'hidden'});
const openEvent=async(page,title)=>{await eventRow(page,title).click();await page.locator('#event-dialog[open]').waitFor();};
const saveEvent=async page=>{await page.locator('#event-save').click();await closed(page,'event');};
const snapshotKey='myspace.shared.widget.v1.calendar.agenda',recoveryKey='myspace.shared.recovery.v1.calendar';
const stored=(page,key)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
async function checkArtwork(page){
  assert(await page.evaluate(async()=>{
    const header=getComputedStyle(document.querySelector('.topbar')).backgroundImage;
    const workspace=getComputedStyle(document.querySelector('.workspace'),'::before').backgroundImage;
    if(!header.includes('slate-ember-header.webp')||!workspace.includes('slate-ember-workspace.webp'))return false;
    for(const path of ['assets/slate-ember-header.webp','assets/slate-ember-workspace.webp']){
      const img=new Image();img.src=new URL(path,document.baseURI);await img.decode();if(!img.naturalWidth)return false;
    }
    return true;
  }),'Both decorative backgrounds load');
}
const fail=[];
function watch(page){page.on('pageerror',e=>fail.push(e.message));}
try{
  browser=await chromium.launch({headless:true});
  context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'Europe/London',locale:'en-GB',acceptDownloads:true});
  const page=await context.newPage();watch(page);await page.goto(base);await ready(page);
  await text(page,'#offline-status',/^Offline shell ready$/);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await checkArtwork(page);
  await page.emulateMedia({forcedColors:'active'});
  assert(await page.evaluate(()=>getComputedStyle(document.querySelector('.topbar')).backgroundImage==='none'&&getComputedStyle(document.querySelector('.workspace'),'::before').display==='none'));
  await page.emulateMedia({forcedColors:'none'});
  // Create first calendar and event via the real dialogs.
  await page.locator('#new-event').click();await page.locator('#calendar-dialog[open]').waitFor();
  await page.locator('#calendar-name').fill('Release test calendar');await page.locator('#calendar-save').click();
  await page.locator('#event-dialog[open]').waitFor();
  const today=await page.locator('#event-start-date').inputValue();
  await page.locator('#event-title').fill('Release all-day');
  await page.locator('#event-all-day').check();
  await saveEvent(page);await eventRow(page,'Release all-day').waitFor();
  // CAL-14: a year uses the selected date, not a separate date state.
  await page.locator('[data-view-target="year"]').click();
  await page.waitForFunction(date=>document.querySelector('#year-grid [data-date="'+date+'"]')?.dataset.count==='1',today);
  assert.equal(await page.locator('.year-month').count(),12);
  const year=Number(today.slice(0,4));
  await page.locator('#next-month').click();assert.equal(await page.locator('#month-title').textContent(),String(year+1));
  await page.locator('#previous-month').click();await page.waitForFunction(date=>document.querySelector('#year-grid [data-date="'+date+'"]')?.dataset.count==='1',today);
  await page.locator('#year-grid [data-date="'+today+'"]').click();
  assert.equal(await page.locator('#app').getAttribute('data-view'),'month');
  await eventRow(page,'Release all-day').waitFor();
  // CAL-15: explicitly save a template from a draft and reuse it without saving an event.
  await page.locator('#new-event').click();await page.locator('#event-dialog[open]').waitFor();
  await page.locator('#event-title').fill('Reusable appointment');
  await page.locator('#event-template-panel summary').click();
  await page.locator('#event-template-save').click();await text(page,'#event-template-status',/Template saved/);
  await page.locator('#event-close').click();await page.locator('#event-confirm-accept').click();await closed(page,'event');
  await page.locator('#new-event').click();await page.locator('#event-dialog[open]').waitFor();
  await page.locator('#event-template-panel summary').click();
  await page.locator('#event-template').selectOption({label:'Reusable appointment'});
  await page.locator('#event-template-apply').click();assert.equal(await page.locator('#event-title').inputValue(),'Reusable appointment');
  await page.locator('#event-template-remove').click();await page.locator('#event-template-remove').click();await text(page,'#event-template-status',/Template removed/);
  await page.locator('#event-close').click();await page.locator('#event-confirm-accept').click();await closed(page,'event');
  // Keyboard date navigation and month grid ownership.
  const selected=page.locator('#month-grid [data-date="'+today+'"]');await selected.focus();
  await page.keyboard.press('ArrowRight');assert.notEqual(await page.locator('#month-grid [tabindex="0"]').getAttribute('data-date'),today);
  await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('#month-grid [tabindex="0"]').getAttribute('data-date'),today);
  assert(await page.locator('#month-grid [aria-owns]').count()>0);
  await page.locator('#new-event').click();await page.locator('#event-dialog[open]').waitFor();
  await page.locator('#event-title').fill('Release timed');
  await page.locator('#event-start-time').fill('11:00');await page.locator('#event-end-time').fill('12:00');
  await page.locator('#event-repeat').selectOption('daily');await page.locator('#event-repeat-end').selectOption('count');await page.locator('#event-repeat-count').fill('3');
  await saveEvent(page);await eventRow(page,'Release timed').waitFor();
  await page.locator('[data-view-target="week"]').click();await page.locator('.schedule-event').first().waitFor();
  await page.locator('[data-view-target="day"]').click();
  const timed=page.locator('.schedule-event').filter({hasText:'Release timed'}).first();
  await timed.waitFor();await timed.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest'}));
  const box=await timed.boundingBox();assert(box);
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+64,{steps:10});await page.mouse.up();
  await until(async()=> (await eventRow(page,'Release timed').textContent()??'').includes('12:00 – 13:00'),'timed event moved forward one hour');
  await openEvent(page,'Release timed');assert.equal(await page.locator('#event-scope').inputValue(),'occurrence');await page.locator('#event-close').click();await closed(page,'event');
  // Same-origin tabs, stale editor protection and list search.
  const second=await context.newPage();watch(second);await second.goto(base);await ready(second);await eventRow(second,'Release all-day').waitFor();
  await openEvent(second,'Release all-day');await second.locator('#event-title').fill('Stale change');
  await openEvent(page,'Release all-day');await page.locator('#event-title').fill('Release updated');await saveEvent(page);
  await eventRow(page,'Release updated').waitFor();await second.locator('#event-save').click();await second.locator('#event-error').waitFor({state:'visible'});
  await second.locator('#event-close').click();await closed(second,'event');await eventRow(second,'Release updated').waitFor();await second.close();
  await route(page,'search');await page.locator('#event-search').fill('Release updated');await page.locator('#search-results .event-list-row').filter({hasText:'Release updated'}).waitFor();
  await route(page,'agenda');await page.locator('#agenda-results .event-list-row').filter({hasText:'Release timed'}).first().waitFor();
  // Private sharing, backup export and explicit import/restore preview.
  await route(page,'settings');assert.equal(await stored(page,snapshotKey),null);assert.equal(await stored(page,recoveryKey),null);
  await page.locator('#widget-sharing').check();await until(async()=>!!(await stored(page,snapshotKey)),'widget published');
  assert.equal((await stored(page,snapshotKey)).content.headline.value,'2');assert(!JSON.stringify(await stored(page,snapshotKey)).includes('Release'));
  assert.equal((await stored(page,snapshotKey)).content.stats.length,2);
  await page.locator('#widget-detail').check();await until(async()=>(await stored(page,snapshotKey))?.content.stats.length===3,'optional detail published');
  await page.locator('#widget-detail').uncheck();await until(async()=>(await stored(page,snapshotKey))?.content.stats.length===2,'optional detail revoked');
  await page.locator('#display-compact').check();await until(async()=>await page.locator('#app').getAttribute('data-compact-month')==='true','compact setting applied');
  await page.locator('#display-compact').uncheck();await until(async()=>await page.locator('#app').getAttribute('data-compact-month')==='false','compact setting restored');
  await page.locator('#recovery-sharing').check();await until(async()=>!!(await stored(page,recoveryKey)),'recovery report');
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#backup-export').click()]);
  const backup=await readFile(await download.path());assert(backup.toString().includes('Release updated'));
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:release-import','DTSTART;VALUE=DATE:'+today.replaceAll('-',''),'SUMMARY:Release imported','END:VEVENT','END:VCALENDAR',''].join('\r\n');
  await page.locator('#ics-file').setInputFiles({name:'release.ics',mimeType:'text/calendar',buffer:Buffer.from(ics)});
  await page.locator('#ics-preview').click();await page.locator('#data-preview:visible').waitFor();
  await page.locator('#data-cancel').click();assert.equal(await page.locator('#data-preview').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'ics-preview');
  await page.locator('#ics-preview').click();await page.locator('#data-confirm').click();
  await text(page,'#data-status',/Calendar imported/);
  await until(async()=>(await stored(page,recoveryKey))?.recovery==='available','recovery after import');
  await page.locator('#backup-file').setInputFiles({name:'release.json',mimeType:'application/json',buffer:backup});
  await page.locator('#backup-preview').click();await page.locator('#data-confirm').click();await text(page,'#data-status',/Calendar data restored/);
  await page.locator('#widget-sharing').uncheck();await until(async()=>!(await stored(page,snapshotKey)),'widget revoked');
  await page.locator('#recovery-sharing').uncheck();await until(async()=>!(await stored(page,recoveryKey)),'recovery revoked');
  // Synthetic CAL-16 producer payload: real native click, colour and revocation.
  const feed=makeEventFeed([today],today,Date.now());
  const detail=makePaymentDetails(feed,'GBP',[{date:today,name:'Synthetic release payment',pence:1250,kind:'expense',frequency:'monthly'},{date:today,name:'Synthetic subscription',pence:500,kind:'subscription',frequency:'weekly'}]);
  await page.evaluate(([k,v,dk,dv])=>{localStorage.setItem(k,JSON.stringify(v));localStorage.setItem(dk,JSON.stringify(dv));},[FEED_KEY,feed,FEED_DETAIL_KEY,detail]);
  await page.locator('#feed-money-map').check();
  await page.locator('#feed-money-map-presets button[aria-label="Rose"]').click();
  await text(page,'#feed-money-map-color-value',/^#E89AA5$/);
  await route(page,'calendar');await page.locator('[data-view-target="month"]').click();await page.locator('#today-button').click();
  const paymentChip=page.locator('.month-event[data-read-only="true"]:visible').first();
  await paymentChip.waitFor();assert.equal(await paymentChip.evaluate(n=>getComputedStyle(n).getPropertyValue('--event-color').trim()),'#E89AA5');
  await paymentChip.click();await page.locator('#payment-dialog[open]').waitFor();assert.equal(await page.locator('#event-dialog').isVisible(),false);
  await text(page,'#payment-total',/£17.50 scheduled total/);assert.equal(await page.locator('#payment-items li').count(),2);
  await page.evaluate(k=>{localStorage.removeItem(k);window.dispatchEvent(new StorageEvent('storage',{key:k}));},FEED_DETAIL_KEY);
  await text(page,'#payment-status',/Share payment names and amounts/);assert.equal(await page.locator('#payment-items li').count(),0);
  await page.locator('#payment-close').click();await closed(page,'payment');
  await page.setViewportSize({width:390,height:780});await eventRow(page,'Payment due').click();await page.locator('#payment-dialog[open]').waitFor();
  await page.locator('#payment-close').click();await closed(page,'payment');
  await page.setViewportSize({width:1440,height:900});await route(page,'settings');await page.locator('#feed-money-map').uncheck();
  await until(async()=>!(await page.evaluate(()=>localStorage.getItem('myspace.app.calendar.feed.money-map.v1'))),'consumer opt-out');
  await page.evaluate(k=>localStorage.removeItem(k),FEED_KEY);
  // Mobile navigation, controls and layout, then offline shell + real data reopen.
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const width of [390,320]){
    await page.setViewportSize({width,height:780});
    for(const name of ['calendar','agenda','search','settings']){
      await route(page,name);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Page overflow at '+width+'px: '+name);
    }
    await route(page,'calendar');await page.locator('[data-view-target="year"]').click();await page.locator('.year-month').first().waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Year overflow at '+width+'px');await page.locator('[data-view-target="month"]').click();await page.locator('#new-event').click();await page.locator('#event-dialog[open]').waitFor();
    const b=await page.locator('#event-dialog').boundingBox();assert(b&&b.x>=-1&&b.x+b.width<=width+1,'Editor fits viewport');
    await page.locator('#event-close').click();await closed(page,'event');
  }
  await context.setOffline(true);await page.reload();await ready(page);await eventRow(page,'Release updated').waitFor();await checkArtwork(page);await context.setOffline(false);
  // Independent native IndexedDB + exact-origin viewer integration harnesses.
  await page.goto(base+'tests/browser/storage.html');await page.locator('#run').click();await text(page,'#status',/^All native browser storage checks passed\.$/);
  await page.goto(base+'tests/browser/');await text(page,'#state',/^PASS: exact origin/);
  await page.locator('#invalid').click();await text(page,'#state',/^PASS: no ready/);
  assert.deepEqual(fail,[]);console.log('PASS: native Chromium release gate (calendar, recurrence, drag, two tabs, lists, import/restore, opt-in sharing, mobile layout, offline, IndexedDB and viewer).');
}finally{
  await context?.close();await browser?.close();await new Promise(r=>server.close(r));
}
