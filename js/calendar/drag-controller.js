import {rubberBand,motionAllowed} from '../../vendor/dashboard-core-1.0.0/js/ui/motion.js';
import {proposeDrag} from './drag-model.js';

const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export const containsPoint=(r,x,y)=>!!r&&r.width>0&&r.height>0&&x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom;
export function edgeVelocity(position,min,max,threshold=50,maxSpeed=20){
  if(position<min||position>max||max<=min)return 0;
  const edge=Math.min(threshold,(max-min)/3);
  if(position<min+edge)return -Math.ceil(maxSpeed*(min+edge-position)/edge);
  if(position>max-edge)return Math.ceil(maxSpeed*(position-(max-edge))/edge);
  return 0;
}
export function dragHandle(doc,mode,cls,description){
  const span=doc.createElement('span');span.className='drag-handle '+cls;span.dataset.dragHandle=mode;
  span.setAttribute('aria-hidden','true');span.title=description;return span;
}
// One pointer session for all calendar surfaces. The browser handles touch
// scrolling on event bodies; explicit handles opt in to touch dragging.
export function createDragController({doc=document,win=doc.defaultView??globalThis,preview,announce,canStart=()=>true,onCommit,onError=()=>{},
  now=()=>Date.now()}={}){
  let session=null,busy=false,suppressed=null,cancelledPointer=null,frame=null;
  const raf=typeof win.requestAnimationFrame==='function'?fn=>win.requestAnimationFrame(fn):null;
  const caf=typeof win.cancelAnimationFrame==='function'?id=>win.cancelAnimationFrame(id):null;
  const point=e=>({x:e.clientX,y:e.clientY});
  const isPointer=e=>session&&e.pointerId===session.pointerId;
  function setPreview(s,value,target,error){
    if(s.targetNode&&(!value||s.targetNode!==target?.node))delete s.targetNode.dataset.dragTarget;
    s.targetNode=value?target?.node:null;
    if(s.targetNode)s.targetNode.dataset.dragTarget='true';
    if(s.ghostNode){s.ghostNode.remove?.();s.ghostNode=null;}
    if(value&&target?.preview){
      s.ghostNode=target.preview(value.timing,s.event.color,s.zone)??null;
    }
    if(!preview)return;
    preview.hidden=false;preview.dataset.invalid=String(!value);
    preview.replaceChildren();
    const title=doc.createElement('strong');title.textContent=s.event.title;
    const detail=doc.createElement('span');
    detail.textContent=value?(value.changed?value.label:'No change'):(error||'Drop on a valid date or time');
    preview.append(title,detail);
    if(s.event.seriesId){const note=doc.createElement('span');note.className='drag-preview-note';note.textContent='This occurrence only';preview.append(note);}
    if(/^#[\da-f]{6}$/i.test(s.event.color??''))preview.style.setProperty('--event-color',s.event.color);
    let x=s.point.x,y=s.point.y;
    if(!value&&s.lastValid&&motionAllowed(preview)){
      x=s.lastValid.x+rubberBand(x-s.lastValid.x,90);
      y=s.lastValid.y+rubberBand(y-s.lastValid.y,90);
    }
    const width=preview.offsetWidth||230,height=preview.offsetHeight||65;
    preview.style.setProperty('--drag-x',clamp(x+15,8,Math.max(8,(win.innerWidth||1024)-width-8))+'px');
    preview.style.setProperty('--drag-y',clamp(y+15,8,Math.max(8,(win.innerHeight||768)-height-8))+'px');
  }
  function evaluate(s){
    let target,value=null,error='';
    try{
      target=s.geometry.hit(s.point.x,s.point.y,s.surface);
      if(!target)throw Error('Drop on a valid date or time');
      if(target.invalid)throw Error(target.invalid);
      value=proposeDrag(s.event.timing,{mode:s.mode,surface:s.surface,origin:s.origin,target,zone:s.zone});
    }catch(e){error=e?.message||'Invalid destination';}
    s.proposal=value;s.target=target;s.error=error;
    if(value)s.lastValid={...s.point};
    setPreview(s,value,target,error);
  }
  function scrollLoop(){
    frame=null;const s=session;if(!s?.active||!raf)return;
    const scroll=s.geometry.scroll;
    let didScroll=false;
    if(scroll&&typeof scroll.getBoundingClientRect==='function'){
      const r=scroll.getBoundingClientRect();
      if(containsPoint(r,s.point.x,s.point.y)){
        const oldX=scroll.scrollLeft,oldY=scroll.scrollTop;
        scroll.scrollLeft+=edgeVelocity(s.point.x,r.left,r.right);
        scroll.scrollTop+=edgeVelocity(s.point.y,r.top,r.bottom);
        didScroll=oldX!==scroll.scrollLeft||oldY!==scroll.scrollTop;
      }
    }else if(s.geometry.pageScroll&&doc.scrollingElement){
      const page=doc.scrollingElement,old=page.scrollTop;
      page.scrollTop+=edgeVelocity(s.point.y,0,win.innerHeight??0);
      didScroll=old!==page.scrollTop;
    }
    if(didScroll)evaluate(s);
    frame=raf(scrollLoop);
  }
  function startActive(s){
    s.active=true;s.node.dataset.dragSource='true';
    if(doc.body)doc.body.dataset.calendarDragging='true';
    if(announce)announce.textContent='Moving '+s.event.title+'. Escape cancels.';
    if(raf&&frame===null)frame=raf(scrollLoop);
  }
  function clear(s,reason='',suppress=s.active){
    // Mark the pointer-generated click only, not future keyboard activation.
    if(suppress)suppressed={point:{...s.point},node:s.node,until:now()+600};
    if(frame!==null){caf?.(frame);frame=null;}
    session=null;
    try{if(s.node.hasPointerCapture?.(s.pointerId))s.node.releasePointerCapture(s.pointerId);}catch{}
    delete s.node.dataset.dragSource;
    if(s.targetNode)delete s.targetNode.dataset.dragTarget;
    s.ghostNode?.remove?.();
    if(doc.body)delete doc.body.dataset.calendarDragging;
    if(preview){preview.hidden=true;preview.replaceChildren();}
    if(announce)announce.textContent=reason;
  }
  function cancel(reason=''){
    if(!session)return;
    const s=session;if(s.active)cancelledPointer={id:s.pointerId,node:s.node};
    clear(s,s.active?(reason||'Scheduling change cancelled.'):'');
  }
  function move(e){
    if(!isPointer(e))return;
    const s=session;s.point=point(e);
    if(!s.active){
      const distance=Math.hypot(s.point.x-s.initial.x,s.point.y-s.initial.y);
      if(distance<(s.pointerType==='touch'?8:5))return;
      startActive(s);
    }
    e.preventDefault?.();evaluate(s);
  }
  function up(e){
    if(!isPointer(e)){
      if(cancelledPointer?.id===e.pointerId){suppressed={point:point(e),node:cancelledPointer.node,until:now()+600};cancelledPointer=null;}
      return;
    }
    const s=session;s.point=point(e);
    if(!s.active){clear(s);return;}
    e.preventDefault?.();
    evaluate(s);
    const proposed=s.proposal,drop=s.target;
    clear(s,proposed?.changed?'Saving scheduling change…':proposed?'No change.':'Scheduling change cancelled. '+s.error);
    if(!proposed?.changed){if(!proposed&&s.error)onError(s.error);return;}
    busy=true;
    Promise.resolve().then(()=>onCommit(s.event,proposed.timing,{targetDate:drop.date,mode:s.mode})).then(()=>{
      if(announce)announce.textContent='Scheduling change saved.';
    },error=>{
      if(announce)announce.textContent='Scheduling change not saved.';
      onError(error?.message||'The scheduling change could not be saved.');
    }).finally(()=>{busy=false;});
  }
  doc.addEventListener('pointermove',move,{passive:false,capture:true});
  doc.addEventListener('pointerup',up,{passive:false,capture:true});
  doc.addEventListener('pointercancel',e=>{if(isPointer(e))cancel();if(cancelledPointer?.id===e.pointerId)cancelledPointer=null;},true);
  doc.addEventListener('lostpointercapture',e=>{if(isPointer(e))cancel();},true);
  doc.addEventListener('keydown',e=>{if(session&&e.key==='Escape'){e.preventDefault();e.stopPropagation?.();cancel();}},true);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)cancel();});
  win.addEventListener?.('blur',()=>cancel());
  doc.addEventListener('click',e=>{
    if(!suppressed||now()>suppressed.until||e.detail===0)return;
    const p=point(e),near=Math.hypot(p.x-suppressed.point.x,p.y-suppressed.point.y)<24;
    if(near||suppressed.node.contains?.(e.target)){
      suppressed=null;e.preventDefault();e.stopImmediatePropagation?.();
    }
  },true);
  function bind(node,event,{surface,geometry,zone,modes=['move'],bodyMove=true}){
    if(!onCommit)return;
    node.dataset.dragEnabled='true';
    node.addEventListener('pointerdown',e=>{
      if(session||busy||!canStart()||node.disabled||e.isPrimary===false||e.button!==0)return;
      if(cancelledPointer?.id===e.pointerId)cancelledPointer=null;
      suppressed=null;
      const handle=e.target.closest?.('[data-drag-handle]');
      const mode=handle&&node.contains(handle)?handle.dataset.dragHandle:'move';
      if(!modes.includes(mode)||(!handle&&(!bodyMove||e.pointerType==='touch')))return;
      const origin=geometry.origin?.(e.clientX,e.clientY,surface)??geometry.hit(e.clientX,e.clientY,surface);
      if(!origin)return;
      // Touch-action is applied to the explicit handle, never the scrollable
      // event body. Prevent its synthetic selection/default action.
      if(handle)e.preventDefault?.();
      const p=point(e);
      session={node,event,geometry,zone,surface,mode,origin,pointerId:e.pointerId,pointerType:e.pointerType,initial:p,point:p,active:false};
      try{node.setPointerCapture?.(e.pointerId);}catch{}
    });
  }
  return {bind,cancel,get active(){return !!session?.active;},get busy(){return busy;}};
}
