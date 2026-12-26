import { createLocalStore,withAppLock } from '../../vendor/dashboard-core-1.0.0/js/storage/local.js';
import { APP } from '../config.js';
import { validId } from '../data/model.js';

// Presentation state only. Keep the existing CAL-2 preference envelope intact.
export const validateVisibility=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===1&&Array.isArray(value.hiddenIds)&&value.hiddenIds.length<=1000&&
  value.hiddenIds.every(validId)&&new Set(value.hiddenIds).size===value.hiddenIds.length;
export function createVisibilityStore({storage,locks}={}){
  const store=createLocalStore({appId:APP.id,purpose:'visibility',major:1,validate:validateVisibility,maxBytes:48000,...(storage?{storage}:{})});
  return {
    key:store.key,
    read(){
      const r=store.read();
      return r.ok?{ok:true,hiddenIds:r.missing?[]:r.value.hiddenIds}:r;
    },
    async setVisible(id,visible){
      if(!validId(id)||typeof visible!=='boolean')return {ok:false,reason:'invalid-data'};
      try{return await withAppLock(APP.id,'visibility',()=>{
        const before=store.read();if(!before.ok)return before;
        const ids=new Set(before.missing?[]:before.value.hiddenIds);
        if(visible)ids.delete(id);else ids.add(id);
        const hiddenIds=[...ids].sort();
        const r=store.write({hiddenIds},{expectedRaw:before.raw??null});
        return r.ok?{ok:true,hiddenIds}:r;
      },locks===undefined?{}:{locks});}
      catch{return {ok:false,reason:'coordination-unavailable'};}
    }
  };
}
