// Limited DOM test fixture for controller behavior (not layout or rendering).
export function createDOMDouble(ids){
  const doc=new EventTarget(),win=new EventTarget();
  function matches(el,selector){
    if(selector==='[data-drag-handle]')return typeof el.dataset.dragHandle==='string';
    if(selector==='[data-date]')return typeof el.dataset.date==='string';
    if(selector==='.page')return !!el.inPage;
    if(selector.startsWith('.'))return el.className?.split(' ').includes(selector.slice(1));
    const m=/^\[data-date="([^"]+)"\]$/.exec(selector);
    return !!m&&el.dataset.date===m[1];
  }
  class Element {
    dataset={};attrs=new Map();children=[];hidden=false;className='';textContent='';scrollTop=0;scrollLeft=0;value='';checked=false;isConnected=true;open=false;listeners={};style={values:{},setProperty(k,v){this.values[k]=v;}};
    constructor(tag='div'){this.tagName=tag.toUpperCase();this.ownerDocument=doc;}
    setAttribute(k,v){this.attrs.set(k,String(v));}
    getAttribute(k){return this.attrs.get(k)??null;}
    removeAttribute(k){this.attrs.delete(k);}
    append(...items){for(const child of items){child.parentElement=this;this.children.push(child);}}
    replaceChildren(...items){for(const child of this.children)child.parentElement=null;this.children=[];this.append(...items);}
    remove(){if(this.parentElement){this.parentElement.children=this.parentElement.children.filter(c=>c!==this);this.parentElement=null;}}
    focus(){doc.activeElement=this;}
    closest(selector){return matches(this,selector)?this:this.parentElement?.closest(selector)??null;}
    contains(node){return !!node&&(this===node||this.children.some(child=>child.contains(node)));}
    querySelector(selector){for(const child of this.children){if(matches(child,selector))return child;const found=child.querySelector(selector);if(found)return found;}return null;}
    addEventListener(type,callback){(this.listeners[type]??=[]).push(callback);}
    emit(type,{target=this,...props}={}){
      const event={type,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...props};
      for(let node=this;node;node=node.parentElement)for(const cb of node.listeners[type]??[])cb(event);
      return event;
    }
    showModal(){this.open=true;}
    close(){this.open=false;this.emit('close');}
    click(){if(!this.disabled){this.focus();this.emit('click');}}
  }
  const make=(tag)=>new Element(tag);
  const nodes=Object.fromEntries(ids.map(id=>[id,make()]));
  doc.getElementById=id=>nodes[id];
  doc.createElement=make;
  doc.hidden=false;
  return {doc,win,nodes,make};
}
export const monthIds=['year-view','year-grid','year-status','month-grid','mini-grid','month-title','mini-month-title','previous-month','next-month','mini-prev','mini-next','today-button','timeline-view','timeline-scroll','timeline-status','day-heading','today-date','day-count','day-status','day-events','calendar-list','calendar-list-status','recurrence-note'];
