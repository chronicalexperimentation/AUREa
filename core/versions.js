/* Historial de versiones de las notas (local, hasta 20 por nota). */
import { IDB, withTimeout } from './storage.js';

const VKEY='aurea.versions.v1', VMAX=20, VGAP=5*60e3;

/* Carga el historial y devuelve {vers, saveVers, snapshot}. `ids` = ids de las notas que existen (el resto se descarta). */
export async function loadVersions(useIDB, ids){
  let vers={};
  try{ if(useIDB){ const v=await withTimeout(IDB.get(VKEY)); if(v && typeof v==='object') vers=v; } }catch(e){}
  if(!Object.keys(vers).length){ try{ vers=JSON.parse(localStorage.getItem(VKEY))||{}; }catch(e){} }
  for(const k in vers) if(!ids.has(k)) delete vers[k];
  function saveVersLS(){
    try{ localStorage.setItem(VKEY,JSON.stringify(vers)); }
    catch(e){ for(const k in vers) vers[k]=vers[k].slice(0,Math.ceil(vers[k].length/2)); try{ localStorage.setItem(VKEY,JSON.stringify(vers)); }catch(_){} }
  }
  function saveVers(){
    if(!useIDB) return saveVersLS();
    let p; try{ p=IDB.set(VKEY,vers); }catch(e){ p=Promise.reject(e); }
    p.then(()=>{ try{ localStorage.removeItem(VKEY); }catch(_){} }, saveVersLS);
  }
  function snapshot(n,force){
    if(n.kind==='card') return;
    const l=(vers[n.id]||=[]), last=l[0];
    if(!force && last && Date.now()-last.t<VGAP) return;
    const h=(n.html||'').replace(/<img[^>]*>/g,'');
    if(last && last.html===h && last.title===n.title) return;
    l.unshift({t:Date.now(),title:n.title,html:h}); l.length=Math.min(l.length,VMAX); saveVers();
  }
  return { vers, saveVers, snapshot };
}
