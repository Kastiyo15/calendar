import { APP } from '../../js/config.js';
import { checkViewerEvent } from '../../vendor/dashboard-core-1.0.0/js/platform/contracts.js';
const frame=document.getElementById('frame'),state=document.getElementById('state');
let session=null,invalid=false,timeout;
function reload(wrong=false){
  invalid=wrong;clearTimeout(timeout);session=null;
  state.textContent='Waiting for new frame…';frame.src='../../';
}
document.getElementById('reload').addEventListener('click',()=>reload());
document.getElementById('invalid').addEventListener('click',()=>reload(true));
frame.addEventListener('load',()=>{
  session=crypto.randomUUID();
  state.textContent=invalid?'Invalid app ID sent; expecting no response…':'Valid init sent; expecting ready…';
  frame.contentWindow.postMessage({contractVersion:1,type:'myspace:init',appId:invalid?'wrong-app':APP.id,sessionId:session},location.origin);
  timeout=setTimeout(()=>{state.textContent=invalid?'PASS: no ready for invalid init.':'FAIL: no ready for valid init.';},2000);
});
window.addEventListener('message',e=>{
  if(!checkViewerEvent(e,{origin:location.origin,source:frame.contentWindow,appId:APP.id,sessionId:session,receiver:'hub',widgets:APP.widgets}))return;
  if(e.data.type==='myspace:ready'){
    clearTimeout(timeout);state.textContent=invalid?'FAIL: invalid init accepted.':'PASS: exact origin, frame and session validated.';
  }
});
reload();
