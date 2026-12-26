import { createLocalStore, withAppLock } from '../vendor/dashboard-core-1.0.0/js/storage/local.js';
import { APP } from './config.js';

export const DEFAULT_PREFERENCES = Object.freeze({sidebarCollapsed:false});
export const validatePreferences = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === 1 && typeof value.sidebarCollapsed === 'boolean';

export function createPreferences({storage,locks}={}) {
  const store = createLocalStore({appId:APP.id,purpose:'preferences',major:1,validate:validatePreferences,maxBytes:1024,...(storage ? {storage} : {})});
  return {
    key:store.key,
    read() {
      const r=store.read();
      return r.ok ? {ok:true,missing:r.missing,value:r.missing?DEFAULT_PREFERENCES:r.value} : r;
    },
    async setSidebarCollapsed(sidebarCollapsed) {
      try {
        return await withAppLock(APP.id,'preferences',()=>{
          const before=store.read();
          if(!before.ok)return before;
          return store.write({sidebarCollapsed},{expectedRaw:before.raw??null});
        },locks===undefined?{}:{locks});
      } catch {
        return {ok:false,reason:'coordination-unavailable'};
      }
    }
  };
}
