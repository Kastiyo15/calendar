// Native touch scrolling remains in charge. Only one deliberate horizontal
// gesture from a date surface may navigate; never capture event drag handles.
export function swipeDirection(dx,dy,elapsed){
  if(elapsed>650||elapsed<0||Math.abs(dx)<75||Math.abs(dx)<Math.abs(dy)*1.8)return 0;
  return dx<0?1:-1;
}
export function bindSwipeNavigation(root,{enabled=()=>true,onNavigate=()=>{},clock=()=>Date.now()}={}){
  let start=null,suppressUntil=0;
  const clear=()=>{start=null;};
  root.addEventListener('touchstart',e=>{
    clear();
    if(!enabled()||e.touches.length!==1||!e.target.closest?.('[data-date]')||e.target.closest?.('[data-drag-handle]'))return;
    const t=e.touches[0];start={id:t.identifier,x:t.clientX,y:t.clientY,at:clock()};
  },{passive:true});
  root.addEventListener('touchmove',e=>{
    if(!start)return;
    const t=e.touches[0];if(e.touches.length!==1||!t||t.identifier!==start.id||Math.abs(t.clientY-start.y)>40)clear();
  },{passive:true});
  root.addEventListener('touchcancel',clear,{passive:true});
  root.addEventListener('touchend',e=>{
    const s=start;clear();if(!s||!enabled()||e.touches.length)return;
    const t=Array.from(e.changedTouches).find(t=>t.identifier===s.id);if(!t)return;
    const direction=swipeDirection(t.clientX-s.x,t.clientY-s.y,clock()-s.at);
    if(!direction)return;
    if(e.cancelable)e.preventDefault();suppressUntil=clock()+350;onNavigate(direction);
  },{passive:false});
  root.addEventListener('click',e=>{if(clock()<suppressUntil&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
}
