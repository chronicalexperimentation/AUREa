/* Copias de seguridad, importación y exportación de Stylus (JSON de todo, Markdown de una nota, PDF por impresión)
   y medida del espacio usado. mdOf es pura; createBackup recibe lo que necesita de la app. */
import { S } from '../../core/state.js';
import { clean } from '../../core/sanitize.js';
import { FORMAT, readNote, stampOf } from '../../core/format.js';
import { missingIn } from '../../core/images.js';
import { IDB, OLD_COPY, withTimeout } from '../../core/storage.js';
import { mergeBoardCards, mergeLinks } from '../../core/merge.js';

export function mdOf(n){
  const inl=node=>[...node.childNodes].map(c=>c.nodeType===3?c.data.replace(/\n/g,'<br>'):({B:t=>`**${t}**`,I:t=>`*${t}*`,U:t=>`<u>${t}</u>`}[c.tagName]||(t=>t))(inl(c))).join('');
  const body=new DOMParser().parseFromString(clean(n.html),'text/html').body, out=[`# ${n.title}`,''];
  for(const b of body.children){
    if(b.tagName==='P') out.push(inl(b),'');
    else if(b.tagName==='H2') out.push('## '+inl(b),'');
    else if(b.tagName==='BLOCKQUOTE') out.push('> '+inl(b),'');
    else if(b.tagName==='TABLE'){ [...b.rows].forEach((tr,i)=>{ const cs=[...tr.cells].map(d=>inl(d).replace(/\|/g,'\\|')||' '); out.push('| '+cs.join(' | ')+' |'); if(!i) out.push('|'+cs.map(()=>' --- |').join('')); }); out.push(''); }
    else{ const ol=b.tagName==='OL', ck=b.dataset.type==='check';
      [...b.children].forEach((li,i)=>out.push('  '.repeat(+li.dataset.lv||0)+(ol?`${i+1}. `:ck?`- [${li.dataset.done?'x':' '}] `:'- ')+inl(li))); out.push(''); }
  }
  return out.join('\n').replace(/\n{3,}/g,'\n\n').trim()+'\n';
}

export function createBackup(env){
const { app, st, saveSt, toast, touch, persist, alive, leavePanel, newDraft, openNote, redraw, editor, editorScreen, $, recSigs, getUseIDB, getInSet, getLastPointer } = env;
const picker=document.createElement('input'); picker.type='file'; picker.accept='.json,application/json'; picker.hidden=true; app.append(picker);
/* Espacio que ocupan las notas en el navegador (se mide en segundo plano; se muestra la última medida) */
let usageMsg='';
function measureUsage(){
  if(getUseIDB() && navigator.storage?.estimate){
    const prevMsg=usageMsg;
    navigator.storage.estimate().then(e=>{ const mb=(e.usage||0)/1e6, q=(e.quota||0)/1e6;
      usageMsg=`Espacio usado: ${mb.toFixed(1).replace('.',',')} MB`+(q?` de ${q>=1000?(q/1000).toFixed(1).replace('.',',')+' GB':Math.round(q)+' MB'} disponibles`:'')+(q&&mb>q*.8?'. Casi lleno: exporta una copia o quita imágenes.':'');
      if(getInSet() && usageMsg!==prevMsg) redraw(); }).catch(()=>{});
    return;
  }
  try{ let n=0; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); n+=k.length+(localStorage.getItem(k)||'').length; }
    const mb=n/1e6; usageMsg=`Espacio usado: ${mb.toFixed(1).replace('.',',')} MB de ~5 MB`+(mb>4?'. Casi lleno: exporta una copia o quita imágenes.':''); }catch(e){}
}
const usageText=()=>{ measureUsage(); return usageMsg; };
async function saveFile(name,type,text){
  const f=new File([text],name,{type});
  try{ if(getLastPointer()==='touch' && navigator.canShare?.({files:[f]})){ await navigator.share({files:[f]}); return true; } }
  catch(e){ if(e.name==='AbortError') return false; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(f); a.download=name; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000); return true;
}
async function exportAll(){
  touch(); persist();
  const faltan=missingIn(S.data.notes).size;   /* imágenes que aún no han bajado de la nube */
  if(faltan) return toast(`${faltan===1?'Falta 1 imagen':`Faltan ${faltan} imágenes`} por descargar. Conéctate y vuelve a exportar.`,()=>saveAll(),'Exportar igual');
  await saveAll();
}
async function saveAll(){
  const out={app:'aurea',version:FORMAT,exported:Date.now(),last:S.data.last,notes:S.data.notes};
  if(await saveFile(`aurea-${new Date().toISOString().slice(0,10)}.json`,'application/json',JSON.stringify(out))){
    st.lastBackup=Date.now(); saveSt(); toast('Copia exportada.'); if(getInSet()) redraw();
  }
}
function exportPdf(){   /* imprime solo la nota: en el diálogo, «Guardar como PDF» */
  if(!S.current) return; touch();
  const sheet=$('sheet'), h=document.createElement('h1'); h.textContent=S.current.title;
  sheet.innerHTML=clean(S.current.html); sheet.prepend(h);
  const old=document.title; document.title=S.current.title;
  addEventListener('afterprint',()=>{ document.title=old; sheet.replaceChildren(); },{once:true});
  setTimeout(()=>print(),60);
}
async function exportNote(){
  if(!S.current) return; touch();
  const name=(S.current.title.replace(/[\\/:*?"<>|]+/g,'').trim().slice(0,60)||'nota')+'.md';
  if(await saveFile(name,'text/markdown',mdOf(S.current))) toast('Nota exportada.');
}
picker.addEventListener('change', async()=>{
  const f=picker.files[0]; picker.value=''; if(!f) return;
  let d; try{ d=JSON.parse(await f.text()); }catch(e){}
  if(!d || d.app!=='aurea' || !Array.isArray(d.notes)) return toast('Ese archivo no es una copia de AUREa.');
  touch();
  const prev=JSON.stringify(S.data.notes), prevLast=S.data.last, cid=S.current?.id;
  let add=0, upd=0;
  for(const x of d.notes){
    const inc=readNote(x); if(!inc) continue;
    const mine=S.data.notes.find(n=>n.id===inc.id);
    if(!mine){ S.data.notes.push(inc); add++; }
    else if(stampOf(inc)>stampOf(mine)){   /* en los tableros se suman las tarjetas: las que solo están aquí no se pierden */
      if(mine.kind==='board' && inc.kind==='board'){ const m=mergeBoardCards(mine.cards||[],mine.gone,inc.cards,inc.gone); inc.cards=m.cards; inc.gone=m.gone; }
      inc.links=mergeLinks(mine.links,inc.links).links; Object.assign(mine,inc); recSigs(mine); upd++;
    }
  }
  if(!add && !upd) return toast('No había nada nuevo que importar.');
  if(S.current?.deleted){ const o=alive()[0]; if(o) openNote(o); else { S.current=null; S.data.last=null; leavePanel(false); newDraft(); } }
  else if(S.current && S.screen===editorScreen && editor.innerHTML!==clean(S.current.html)) openNote(S.current);
  persist(); redraw();
  toast(`Importadas ${add}, actualizadas ${upd}.`, ()=>{
    S.data.notes=JSON.parse(prev); S.data.last=prevLast; S.current=S.data.notes.find(n=>n.id===cid)||null;
    if(S.current && !S.current.deleted && S.screen===editorScreen) openNote(S.current);
    persist(); if(app.classList.contains('panel-open')) redraw();
  });
});
/* Copia intacta que se guardó en el dispositivo antes de pasar al formato v2 */
async function exportOld(){
  let t; try{ t=await withTimeout(IDB.get(OLD_COPY)); }catch(e){}
  if(typeof t!=='string') return toast('No hay copia anterior en este dispositivo.');
  if(await saveFile('aurea-antes-del-cambio-de-formato.json','application/json',t)) toast('Copia anterior exportada.');
}
return { exportOld, pick:()=>picker.click(), usageText, exportAll, exportNote, exportPdf };
}
