// A deliberately limited IndexedDB double: staged transactions, request events,
// exact/index key queries, serial transaction commit/abort, schema and failures.
// It does not implement browser scheduling, quota, locking or the whole IDB API.
const clone=v=>structuredClone(v);
const names=values=>Object.assign([...values],{contains(v){return this.includes(v);}});
const error=(name,message='Synthetic IDB failure')=>Object.assign(new Error(message),{name});
const readKey=(v,keyPath)=>Array.isArray(keyPath)?keyPath.map(k=>readKey(v,k)):keyPath.split('.').reduce((x,k)=>x?.[k],v);
const keyEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sort=(a,b)=>a<b?-1:a>b?1:0;
export const keyRange={lowerBound:(value,open)=>({lower:value,open}),upperBound:(value,open)=>({upper:value,open})};
function matches(key,query){
  if(query===undefined)return true;
  if(query&&Object.hasOwn(query,'lower'))return key!==undefined&&(query.open?key>query.lower:key>=query.lower);
  if(query&&Object.hasOwn(query,'upper'))return key!==undefined&&(query.open?key<query.upper:key<=query.upper);
  return keyEqual(key,query);
}
export function createIndexedDBDouble(){
  const databases=new Map();let failure=null,blocked=false;
  function newDatabase(name,version){return {name,version,stores:new Map(),tail:Promise.resolve()};}
  function createDefinition(name,keyPath){return {name,keyPath,autoIncrement:false,indexes:new Map(),data:new Map()};}
  function open(name,version){
    const req={};
    queueMicrotask(()=>{
      if(blocked){blocked=false;req.onblocked?.();return;}
      let backing=databases.get(name);
      if(backing&&backing.version>version){req.error=error('VersionError');req.onerror?.();return;}
      const fresh=!backing;
      if(fresh)backing=newDatabase(name,version);
      const db=connection(backing);
      req.result=db;
      if(fresh){
        let aborted=false;
        req.transaction={abort(){aborted=true;}};
        req.onupgradeneeded?.({oldVersion:0,newVersion:version});
        if(aborted){req.error=error('AbortError');req.onerror?.();return;}
        databases.set(name,backing);
      }
      req.onsuccess?.();
    });
    return req;
  }
  function connection(backing){
    let closed=false;
    const db={
      name:backing.name,version:backing.version,
      get objectStoreNames(){return names(backing.stores.keys());},
      close(){closed=true;},
      createObjectStore(name,{keyPath}){
        const def=createDefinition(name,keyPath);backing.stores.set(name,def);
        return {
          createIndex(name,path,{unique=false}={}){def.indexes.set(name,{keyPath:path,unique,multiEntry:false});},
          add(record){def.data.set(record[keyPath],clone(record));return {};}
        };
      },
      transaction(stores,mode){
        if(closed)throw error('InvalidStateError');
        const selected=Array.isArray(stores)?stores:[stores];
        const previous=backing.tail;
        let finish;
        backing.tail=new Promise(r=>{finish=r;});
        let stopped=false,started=false,processing=false,scheduled=false;
        const queue=[],copies=new Map();
        const tx={
          error:null,
          objectStore(name){
            if(!selected.includes(name)||!backing.stores.has(name))throw error('NotFoundError');
            const def=backing.stores.get(name);
            const values=()=>[...copies.get(name).values()];
            const enqueue=(operation,fn)=>{
              if(stopped)throw error('TransactionInactiveError');
              const req={};
              queue.push({name,operation,req,fn});drain();
              return req;
            };
            const insert=(record)=>{
              if(mode!=='readwrite')throw error('ReadOnlyError');
              const id=record[def.keyPath];
              for(const index of def.indexes.values()){
                if(!index.unique)continue;
                const key=readKey(record,index.keyPath);
                if(values().some(v=>v[def.keyPath]!==id&&keyEqual(readKey(v,index.keyPath),key)))throw error('ConstraintError');
              }
              copies.get(name).set(id,clone(record));return id;
            };
            return {
              keyPath:def.keyPath,autoIncrement:def.autoIncrement,
              indexNames:names(def.indexes.keys()),
              get:id=>enqueue('get',()=>copies.get(name).get(id)),
              getAll:(query,count=Infinity)=>enqueue('getAll',()=>values().filter(v=>matches(v[def.keyPath],query)).sort((a,b)=>sort(a[def.keyPath],b[def.keyPath])).slice(0,count)),
              put:record=>enqueue('put',()=>insert(record)),
              add:record=>enqueue('add',()=>{if(copies.get(name).has(record[def.keyPath]))throw error('ConstraintError');return insert(record);}),
              delete:id=>enqueue('delete',()=>{if(mode!=='readwrite')throw error('ReadOnlyError');copies.get(name).delete(id);}),
              clear:()=>enqueue('clear',()=>{if(mode!=='readwrite')throw error('ReadOnlyError');copies.get(name).clear();}),
              index(indexName){
                const idx=def.indexes.get(indexName);if(!idx)throw error('NotFoundError');
                const found=q=>values().filter(v=>readKey(v,idx.keyPath)!==undefined&&matches(readKey(v,idx.keyPath),q));
                return {...idx,count:q=>enqueue('count',()=>found(q).length),get:q=>enqueue('indexGet',()=>found(q)[0]),getAll:(q,count=Infinity)=>enqueue('indexGetAll',()=>found(q).sort((a,b)=>sort(readKey(a,idx.keyPath),readKey(b,idx.keyPath))).slice(0,count))};
              }
            };
          },
          abort(){if(stopped)throw error('InvalidStateError');abort(null);}
        };
        function abort(e){
          if(stopped)return;stopped=true;tx.error=e;
          queueMicrotask(()=>{tx.onabort?.();finish();});
        }
        function drain(){
          if(!started||processing||stopped)return;
          if(!queue.length){
            if(scheduled)return;
            scheduled=true;
            // Promise continuations in a request success handler can enqueue
            // further work before this simulated auto-commit task.
            setImmediate(()=>{
              scheduled=false;if(stopped)return;
              if(queue.length||processing){drain();return;}
              stopped=true;
              if(mode==='readwrite')for(const [name,data] of copies)backing.stores.get(name).data=data;
              tx.oncomplete?.();finish();
            });
            return;
          }
          processing=true;
          const item=queue.shift();
          queueMicrotask(()=>{
            if(stopped)return;
            try{
              if(failure&&failure.name===item.name&&failure.operation===item.operation){
                const e=failure.error;failure=null;throw e;
              }
              item.req.result=clone(item.fn());item.req.onsuccess?.();
            }catch(e){item.req.error=e;item.req.onerror?.();abort(e);}
            processing=false;drain();
          });
        }
        previous.then(()=>{
          if(stopped)return;
          for(const name of selected)copies.set(name,clone(backing.stores.get(name).data));
          started=true;drain();
        });
        return tx;
      }
    };
    return db;
  }
  return {
    indexedDB:{open},keyRange,
    failNext(name,operation,err=error('QuotaExceededError')){failure={name,operation,error:err};},
    blockNextOpen(){blocked=true;},
    inspect(name){return databases.get(name);},
    setVersion(name,version){databases.get(name).version=version;}
  };
}
