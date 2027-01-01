/** 同一事务内保存小索引和片段本体。展开档案只读索引，不反序列化所有帧。 */
export interface ClipInfo {
  version: number;
  trip: string;
  date: number;
  duration: number;
  bytes: number;
}
export type ClipWrite = {status:'saved'|'deleted'|'stale'|'tooLarge'|'failed'} | {status:'replace'; trip:string};

function open():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('hj_replays',1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('clips');
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Replay storage unavailable'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) db.close();
      else {
        db.onversionchange = () => db.close();
        resolve(db);
      }
    };
  });
}

async function transaction<T>(mode:IDBTransactionMode, run:(store:IDBObjectStore, done:(value:T)=>void)=>void):Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve,reject)=>{
      const tx = db.transaction('clips',mode);
      let result:T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('Replay transaction aborted'));
      run(tx.objectStore('clips'),value=>{ result = value; });
    });
  } finally {
    db.close();
  }
}

export function readClipInfo(id:string):Promise<ClipInfo | undefined> {
  return transaction('readonly',(store,done)=>{
    const read = store.get('info/'+id);
    read.onsuccess = () => done(read.result);
  });
}

export function readClip(id:string):Promise<unknown> {
  return transaction('readonly',(store,done)=>{
    const read = store.get('data/'+id);
    read.onsuccess = () => done(read.result);
  });
}

/** 确认替换或移除时再核对旧行程 ID，避免另一个标签页刚存入的录像被覆盖。 */
export function writeClip(id:string, expected?:string, next?:{info:ClipInfo; data:unknown}):Promise<ClipWrite> {
  return transaction('readwrite',(store,done)=>{
    const read = store.get('info/'+id);
    read.onsuccess = () => {
      const old = read.result as ClipInfo | undefined;
      if (old && next && old.trip === next.info.trip && old.version === next.info.version) {
        done({status:'saved'});
      } else if (old?.trip !== expected) {
        if (old && next) done({status:'replace',trip:old.trip});
        else done({status:'stale'});
      } else {
        try {
          if (next) {
            store.put(next.info,'info/'+id);
            store.put(next.data,'data/'+id);
            done({status:'saved'});
          } else {
            store.delete('info/'+id);
            store.delete('data/'+id);
            done({status:'deleted'});
          }
        } catch { store.transaction.abort(); }
      }
    };
  });
}
