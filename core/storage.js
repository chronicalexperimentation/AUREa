/* Almacenamiento local: IndexedDB con plan B. Piezas sin dependencias de la página. */
const wait = ms => new Promise(r => setTimeout(r, ms));

export const OLD_COPY='aurea.copia-v1';   /* los datos tal como estaban antes de pasar a v2 */
export const IDB=(()=>{
  let dbp=null;
  const open=()=>dbp||(dbp=new Promise((ok,no)=>{
    if(!('indexedDB' in window)) return no(new Error('sin IndexedDB'));
    let r; try{ r=indexedDB.open('aurea',1); }catch(e){ return no(e); }
    r.onupgradeneeded=()=>r.result.createObjectStore('kv');
    r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); r.onblocked=()=>no(new Error('bloqueada'));
  }));
  const tx=(mode,f)=>open().then(db=>new Promise((ok,no)=>{
    let out; const t=db.transaction('kv',mode), rq=f(t.objectStore('kv'));
    if(rq) rq.onsuccess=()=>{ out=rq.result; };
    t.oncomplete=()=>ok(out); t.onerror=()=>no(t.error); t.onabort=()=>no(t.error||new Error('abortada'));
  }));
  return { get:k=>tx('readonly',s=>s.get(k)), set:(k,v)=>tx('readwrite',s=>s.put(v,k)) };
})();
export const withTimeout=(p,ms=3000)=>Promise.race([p,wait(ms).then(()=>{ throw new Error('tiempo agotado'); })]);
export const okData=d=>d && Array.isArray(d.notes);
export const stampData=d=>d.notes.reduce((m,n)=>Math.max(m,+n?.updated||0,+n?.deleted||0),0);
export const isQuota=e=>!!(e && (e.name==='QuotaExceededError' || e.name==='NS_ERROR_DOM_QUOTA_REACHED' || e.code===22 || e.code===1014));
