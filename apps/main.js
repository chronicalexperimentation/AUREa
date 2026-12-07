import { toast } from '../../ui/toast.js';
import { buzz } from '../../ui/haptics.js';

(async () => {
'use strict';
const $ = id => document.getElementById(id);
const app=$('app'), welcome=$('welcome'), titleScreen=$('titleScreen'), editorScreen=$('editorScreen');
const mark=$('mark'), markCaret=$('markCaret'), startBtn=$('start');
const field=$('field'), titleInput=$('titleInput'), nextBtn=$('next');
const noteTitle=$('noteTitle'), scroller=$('scroller'), page=$('page'), editor=$('editor'), caret=$('caret'), tool=$('tool');
const menuBtn=$('menuBtn'), panel=$('panel'), list=$('list'), wc=$('wc'), homeBtn=$('homeBtn'), readBtn=$('readBtn'), readFind=$('readFind');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ================= Almacenamiento local ================= */
const KEY='aurea.v1';
/* Los datos viven en IndexedDB (sin el tope de ~5 MB de localStorage). localStorage queda como plan B
   si IndexedDB no está disponible, y como copia de seguridad corta al cerrar la pestaña. */
const IDB=(()=>{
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
const withTimeout=(p,ms=3000)=>Promise.race([p,wait(ms).then(()=>{ throw new Error('tiempo agotado'); })]);
const okData=d=>d && Array.isArray(d.notes);
const stampData=d=>d.notes.reduce((m,n)=>Math.max(m,+n?.updated||0,+n?.deleted||0),0);
let data={notes:[],last:null}, canStore=true, useIDB=false, migrate=false;
{
  let ls=null, lsErr=false, ix=null;
  try{ const raw=localStorage.getItem(KEY); if(raw){ const d=JSON.parse(raw); if(okData(d)) ls=d; } }catch(e){ lsErr=true; }
  try{ const d=await withTimeout(IDB.get(KEY)); useIDB=true; if(okData(d)) ix=d; }catch(e){ useIDB=false; }
  if(ix && ls) data = stampData(ls)>stampData(ix) ? ls : ix;   /* gana lo más reciente (p. ej. la copia corta de un cierre brusco) */
  else data = ix || ls || data;
  migrate = useIDB && data!==ix;                                   /* primera vez en IndexedDB: se copia */
  if(!useIDB && lsErr) canStore=false;
}
let saveTimer=0, warned=0, quotaFull=false, lastWrite=Promise.resolve();
const isQuota=e=>!!(e && (e.name==='QuotaExceededError' || e.name==='NS_ERROR_DOM_QUOTA_REACHED' || e.code===22 || e.code===1014));
function lsWrite(){ try{ localStorage.setItem(KEY, JSON.stringify(data)); canStore=true; quotaFull=false; return true; }catch(e){ canStore=false; quotaFull=isQuota(e); return false; } }
function saveLocal(){   /* guarda `data`; devuelve una promesa que se cumple cuando ya quedó (o falló) */
  const done=()=>{ if(canStore){ warned=0; } else if(Date.now()-warned>30000){ warned=Date.now(); warnLater(quotaFull?'Almacenamiento lleno. Exporta una copia o quita imágenes para seguir guardando.':'Este navegador no deja guardar. Las notas se perderán al cerrar.'); } };
  if(!useIDB){ lsWrite(); done(); return Promise.resolve(); }
  let p; try{ p=IDB.set(KEY,data); }catch(e){ p=Promise.reject(e); }
  return lastWrite=p.then(()=>{ canStore=true; quotaFull=false; try{ localStorage.removeItem(KEY); }catch(_){} done(); },
    e=>{ if(isQuota(e)){ canStore=false; quotaFull=true; } else lsWrite(); done(); });
}
function mirrorShort(){   /* al cerrar, una copia en localStorage si es pequeña: IndexedDB puede no terminar a tiempo */
  if(!useIDB) return;
  try{ const j=JSON.stringify(data); if(j.length<1.5e6) localStorage.setItem(KEY,j); }catch(e){}
}
/* Marca una nota como eliminada para siempre; la nube recibe una «lápida» para que no reaparezca */
function markPurged(id){
  try{ const p=JSON.parse(localStorage.getItem('aurea.purged.v1'))||[]; if(!p.includes(id)){ p.push(id); localStorage.setItem('aurea.purged.v1',JSON.stringify(p)); } }catch(e){}
  window.__aureaCloud?._purgeSend?.();
}
/* Firma de cada tarjeta: si cambió desde la última vez (mover, redimensionar, colorear…) se le pone sello nuevo */
const CARD_KEYS=['html','x','y','w','h','c','shape','fold','done','due','dueT','img','imgFit','imgX','imgY','iar'];
const cardSig=new Map();
const sigCard=c=>CARD_KEYS.map(k=>k==='img'?(c.img?c.img.length:0):c[k]).join('|');
function recSigs(b){ if(b?.kind==='board'&&b.cards) for(const c of b.cards) cardSig.set(c.id,sigCard(c)); }   /* anota el estado actual sin sellar */
function stampCards(b){
  if(b?.kind!=='board'||!b.cards) return;
  const now=Date.now(); for(const c of b.cards){ const g=sigCard(c), o=cardSig.get(c.id); if(o!==undefined && o!==g) c.updated=now; cardSig.set(c.id,g); }
}
for(const b of data.notes) recSigs(b);
const sigOf=n=>n.updated+'|'+n.deleted+'|'+(n.pinned?1:0);
const sent=new Map(data.notes.map(n=>[n.id,sigOf(n)]));   /* lo último que se encoló a la nube */
/* Los avisos van a una cola (ver toast): ninguno tapa a otro */
function warnLater(msg,ms=900){ setTimeout(()=>toast(msg),ms); }
function persist(changedNote){
  clearTimeout(saveTimer); saveTimer=0;
  try{ bRecord(); }catch(_){}   /* historial del tablero (Ctrl+Z / Ctrl+Y) */
  for(const b of data.notes) if(b.kind==='board'){ stampCards(b); if(b.gone) b.gone=cleanGone(b.gone); }
  if(changedNote && changedNote.kind==='card'){   /* una tarjeta se sincroniza dentro de su tablero */
    const b=data.notes.find(x=>x.kind==='board'&&x.cards?.includes(changedNote));
    if(b) b.updated=Math.max(Date.now(),b.updated||0);
    changedNote=b||null;
  }
  saveLocal();
  const cl=window.__aureaCloud;
  if(cl){
    if(changedNote && typeof changedNote.id==='string'){ sent.set(changedNote.id,sigOf(changedNote)); cl.queue(changedNote); }
    /* red de seguridad: cualquier nota cuyo sello cambió desde el último envío */
    for(const n of data.notes){ const sg=sigOf(n); if(sent.get(n.id)!==sg){ sent.set(n.id,sg); cl.queue(n); } }
  }
}
const saveSoon = n => { clearTimeout(saveTimer); saveTimer=setTimeout(()=>persist(n),700); };
addEventListener('pagehide', ()=>{ persist(); mirrorShort(); });
document.addEventListener('visibilitychange', () => { if(document.hidden){ persist(); mirrorShort(); window.__aureaCloud?.flush(); } });

/* ================= Ajustes ================= */
const SKEY='aurea.settings.v1', SIZES=[16,18,20,23];
const st={theme:'auto',font:'aurea',size:1,focus:false,tw:false,ink:true,start:'last',lastBackup:0,count:false,spell:true};
try{ Object.assign(st,JSON.parse(localStorage.getItem(SKEY))||{}); }catch(e){}
const saveSt=()=>{ try{ localStorage.setItem(SKEY,JSON.stringify(st)); }catch(e){} };
const metas=[...document.querySelectorAll('meta[name="theme-color"]')], metaMedia=metas.map(m=>m.media);
function applySt(){
  const r=document.documentElement;
  if(st.theme==='auto') delete r.dataset.theme; else r.dataset.theme=st.theme;
  r.dataset.font=st.font; r.dataset.tw=st.tw?'on':''; r.dataset.wc=st.count?'on':''; updateWc(); syncBoardFocus();
  r.style.setProperty('--fs',(SIZES[st.size]||18)+'px');
  const TC={light:'#fbf7ef',dark:'#130f0a',vela:'#0d0803'};
  metas.forEach((m,i)=>{ if(st.theme==='auto'){ m.media=metaMedia[i]; m.content=i?'#130f0a':'#fbf7ef'; } else { m.media='all'; m.content=TC[st.theme]; } });
  updateFocus(); spellSetup();
  if(screen===editorScreen) requestAnimationFrame(()=>{ placeCaret(true); if(st.tw) keepVisible(); });
}

for(const n of data.notes) n.cards?.forEach(c=>{ if(c.shape==='fold') c.shape='task'; });
/* La papelera se vacía sola a los 30 días */
{ const lim=Date.now()-30*864e5; for(const n of data.notes) if(n.deleted&&n.deleted<=lim) markPurged(n.id); data.notes=data.notes.filter(n=>!n.deleted||n.deleted>lim); }

let current=null;
const alive = () => data.notes.filter(n=>!n.deleted).sort((a,b)=>b.updated-a.updated);
const trashed = () => data.notes.filter(n=>n.deleted).sort((a,b)=>b.deleted-a.deleted);
function touch(){
  if(!current) return;
  current.html=editor.innerHTML; current.updated=Date.now(); saveSoon(current); updateWc(); snapshot(current);
}

/* ================= Pantallas ================= */
let screen=welcome, draftLayer=null, sheetLayer=null, sheetClosing=false;
function show(next,over){
  const sh=!!over&&next===editorScreen;
  editorScreen.classList.toggle('sheet',sh); document.documentElement.dataset.sheet=sh?'on':'';
  if(!sh){ sheetLayer?.destroy(); sheetLayer=null; }
  for(const s of [welcome,titleScreen,editorScreen,boardScreen]){
    const on=s===next||(sh&&s===boardScreen); s.classList.toggle('active',on); s.inert=!on||(sh&&s===boardScreen);
  }
  screen=next; homeBtn.classList.toggle('show',next!==welcome); closeFind(); readBtn.classList.toggle('show',next===editorScreen||next===boardScreen); boardBack.classList.toggle('show',next===editorScreen&&current?.kind==='card'); if(next!==editorScreen&&next!==boardScreen) setReading(false,true);
  if(next!==editorScreen){ hideCaret(); hideTool(); }
}
/* Gesto «atrás» de Android y tecla Esc */
function closeLayer(fn){
  let w=null;
  try{ if('CloseWatcher' in window){ w=new CloseWatcher(); w.onclose=()=>{ w=null; fn(); }; } }catch(e){}
  return { native:()=>!!w, destroy(){ if(w){ w.destroy(); w=null; } } };
}

/* ================= Bienvenida ================= */
let introRun=0;
async function intro(){
  const run=++introRun, live=()=>run===introRun;   /* si se reinicia (botón Inicio), la animación anterior se detiene */
  const letters=[...mark.querySelectorAll('span')];
  if(calm.matches){
    letters.forEach(l=>l.classList.add('in')); mark.classList.add('lit');
    placeMarkCaret(letters.at(-1)); markCaret.classList.add('on'); startBtn.classList.add('in'); return;
  }
  await wait(300); if(!live()) return;
  placeMarkCaret(null); markCaret.classList.add('on');          /* primero aparece el cursor, solo */
  await wait(750); if(!live()) return;
  mark.classList.add('lit');                                    /* se enciende el resplandor */
  for(let i=0;i<letters.length;i++){
    const last=i===letters.length-1;
    if(last){ await wait(320); if(!live()) return; }            /* respiro antes de la «a» */
    placeMarkCaret(letters[i]); letters[i].classList.add('in');
    await wait(last?0:190); if(!live()) return;
  }
  await wait(900); if(!live()) return;
  markCaret.classList.add('breathe');
  await wait(450); if(!live()) return;
  startBtn.classList.add('in');
}
function placeMarkCaret(letter){
  const x = letter ? letter.offsetLeft+letter.offsetWidth+3 : -6;
  const cs=getComputedStyle(mark), c=document.createElement('canvas').getContext('2d');
  c.font=`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const cap=c.measureText('E').actualBoundingBoxAscent||parseFloat(cs.fontSize)*.7, h=cap*1.2;
  const base=markBase.getBoundingClientRect().bottom-mark.getBoundingClientRect().top;
  markCaret.style.top=(base-cap/2-h/2)+'px'; markCaret.style.height=h+'px';
  markCaret.style.transform=`translateX(${x}px)`;
}
const markBase=document.createElement('b'); markBase.style.cssText='display:inline-block;width:0;height:0'; mark.append(markBase);   /* sonda: su borde inferior es la línea base */
addEventListener('resize', () => { const l=mark.querySelector('span.in:last-of-type'); if(l) placeMarkCaret(l); });

const rel = r => { const a=app.getBoundingClientRect(); return {left:r.left-a.left, top:r.top-a.top, width:r.width, height:r.height}; };

/* Inicio: vuelve a la pantalla de título y repite la animación */
let resume=null;
homeBtn.addEventListener('click', () => {
  if(screen===welcome) return;
  if(app.classList.contains('panel-open')) closePanel(false);
  if(screen===editorScreen && current){ touch(); snapshot(current,true); persist(); resume=current; } else resume=null;
  draftLayer?.destroy(); draftLayer=null; menuBtn.classList.remove('show','faint');
  show(welcome);
  mark.querySelectorAll('span').forEach(l=>l.classList.remove('in'));
  mark.classList.remove('lit'); markCaret.classList.remove('on','breathe'); startBtn.classList.remove('in'); field.classList.remove('hide');
  intro();
});
startBtn.addEventListener('click', () => {
  const notes=alive(), back=resume&&!resume.deleted?resume:null; resume=null;
  const last=back || notes.find(n=>n.id===data.last) || notes[0];
  if(last && (back || st.start!=='new')){ if(last.kind==='board'){ openBoard(last); return; } openNote(last); show(editorScreen); showMenu(); focusEnd(); return; }
  const from=rel(markCaret.getBoundingClientRect());
  newDraft();
  if(calm.matches) return;
  /* El cursor del nombre se recuesta y se convierte en la línea del título */
  markCaret.classList.remove('on','breathe');
  field.classList.add('hide');
  const to=rel($('rule').getBoundingClientRect());
  const m=document.createElement('i'); m.className='morph'; app.append(m);
  const cs=getComputedStyle(document.documentElement);
  const gold=cs.getPropertyValue('--accent'), ease='cubic-bezier(.65,0,.2,1)';
  const a=m.animate([
    {left:from.left+'px',top:from.top+'px',width:'2px',height:from.height+'px',background:gold,easing:ease},
    {offset:.48,left:(to.left+to.width/2-1.5)+'px',top:(to.top-1)+'px',width:'3px',height:'3px',background:gold,easing:ease},
    {left:to.left+'px',top:to.top+'px',width:to.width+'px',height:'1px',background:cs.getPropertyValue('--line')}
  ],{duration:1100,fill:'forwards'});
  a.onfinish=()=>{ field.classList.remove('hide'); m.remove(); };
});

/* ================= Título ================= */
function newDraft(){
  titleInput.value=''; nextBtn.disabled=true; titleInput.style.opacity=''; setKind('note'); $('kind').hidden=alive().length>0;
  field.classList.remove('hide');
  show(titleScreen);
  draftLayer?.destroy(); draftLayer=null;
  if(alive().length){ menuBtn.classList.add('show','faint'); draftLayer=closeLayer(cancelDraft); }
  else menuBtn.classList.remove('show');
}
function cancelDraft(){
  draftLayer?.destroy(); draftLayer=null;
  const n=alive().find(x=>x.id===data.last) || alive()[0];
  if(!n) return;
  titleInput.blur(); if(n.kind==='board') return openBoard(n); openNote(n); show(editorScreen); showMenu();
}
let kindSel='note';
function setKind(k){ kindSel=k; $('kind').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.k===k)); }
$('kind').addEventListener('click',e=>{ const b=e.target.closest('button'); if(b){ setKind(b.dataset.k); titleInput.focus({preventScroll:true}); } });
function showMenu(){ menuBtn.classList.add('show'); menuBtn.classList.remove('faint'); }
titleInput.addEventListener('input', () => nextBtn.disabled=!titleInput.value.trim());
titleInput.addEventListener('pointerdown', e => {
  if(document.activeElement===titleInput) return;
  const r=field.getBoundingClientRect();
  field.style.setProperty('--from', Math.round((e.clientX-r.left)/r.width*100)+'%');
});
titleInput.addEventListener('keydown', e => { if(e.key==='Enter' && !e.isComposing){ e.preventDefault(); createNote(); } });
nextBtn.addEventListener('pointerdown', e => e.preventDefault());
nextBtn.addEventListener('click', createNote);

function createNote(){
  const title=titleInput.value.trim();
  if(!title || screen!==titleScreen) return;
  draftLayer?.destroy(); draftLayer=null;
  const now=Date.now();
  if(kindSel==='board' && !$('kind').hidden){
    const b={id:uid(),kind:'board',title,html:'',created:now,updated:now,deleted:null,cards:[]};
    data.notes.push(b); persist(b); openBoard(b); return;
  }
  const note={id:now.toString(36)+Math.random().toString(36).slice(2,8), title, html:'<p><br></p>', created:now, updated:now, deleted:null};
  data.notes.push(note);

  const src=rel(titleInput.getBoundingClientRect()), scs=getComputedStyle(titleInput);
  const font=`${scs.fontWeight} ${scs.fontSize} ${scs.fontFamily}`, fromColor=scs.color, fromSize=parseFloat(scs.fontSize);
  const ctx=document.createElement('canvas').getContext('2d'); ctx.font=font;
  const textW=Math.min(ctx.measureText(title).width+2, src.width);

  openNote(note); persist(note);
  if(!calm.matches) editorScreen.classList.add('flying');
  show(editorScreen);
  menuBtn.classList.remove('show','faint');
  editor.focus({preventScroll:true}); setCaret(lines()[0],0);   /* dentro del gesto: el teclado no se cierra */

  if(calm.matches){ showMenu(); return; }
  titleInput.style.opacity='0';
  const dst=rel(noteTitle.getBoundingClientRect()), dcs=getComputedStyle(noteTitle);
  const scale=parseFloat(dcs.fontSize)/fromSize;
  const f=document.createElement('div'); f.className='flyer'; f.textContent=title;
  Object.assign(f.style,{font, lineHeight:src.height+'px', height:src.height+'px',
    left:(src.left+(src.width-textW)/2)+'px', top:src.top+'px', width:Math.min(textW,(dst.width-8)/scale)+'px', color:fromColor});
  app.append(f);
  const dx=dst.left+4-parseFloat(f.style.left), dy=(dst.top+dst.height/2)-(src.top+src.height/2);
  const a=f.animate([
    {transform:'translate(0,0) scale(1)',color:fromColor},
    {transform:`translate(${dx}px,${dy}px) scale(${scale})`,color:dcs.color}
  ],{duration:950,delay:80,easing:'cubic-bezier(.7,0,.18,1)',fill:'both'});
  a.onfinish=()=>{
    editorScreen.classList.remove('flying'); f.remove(); showMenu();
    placeCaret(true); scheduleTool(500);
  };
}

/* ================= Modelo del editor ================= */
const ALLOWED={BLOCKQUOTE:'blockquote',TABLE:'table',TBODY:'tbody',THEAD:'tbody',TR:'tr',TD:'td',TH:'td',P:'p',H2:'h2',UL:'ul',OL:'ol',LI:'li',B:'b',STRONG:'b',I:'i',EM:'i',U:'u',BR:'br',IMG:'img'};
function clean(html){
  const src=new DOMParser().parseFromString(String(html||''),'text/html').body;
  const walk=(from,to)=>{
    for(const n of from.childNodes){
      if(n.nodeType===3) to.append(n.data);
      else if(n.nodeType===1){
        const tag=ALLOWED[n.tagName];
        if(!tag){ walk(n,to); continue; }
        const el=document.createElement(tag);
        if(tag==='ul' && n.dataset.type==='check') el.dataset.type='check';
        if(tag==='li' && n.dataset.done==='true') el.dataset.done='true';
        if(/^(p|h2|li|td|blockquote)$/.test(tag) && /^(center|right|justify)$/.test(n.dataset.align||'')) el.dataset.align=n.dataset.align;
        if(tag==='li' && /^[12]$/.test(n.dataset.lv||'')) el.dataset.lv=n.dataset.lv;
        if(tag==='li' && /^(square|diamond|triangle|star)$/.test(n.dataset.bs||'')) el.dataset.bs=n.dataset.bs;
        if(tag==='p' && /^(s|m|[1-9][05])$/.test(n.dataset.w||'')) el.dataset.w=n.dataset.w;
        if(tag==='img'){ const u=n.getAttribute('src')||''; if(!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(u)) continue; el.src=u; el.alt=''; }
        walk(n,el); to.append(el);
      }
    }
  };
  const out=document.createElement('div'); walk(src,out); return out.innerHTML;
}
const LINE='P,H2,LI,TD,BLOCKQUOTE';
const lines = () => [...editor.querySelectorAll(':scope>p,:scope>h2,:scope>ul>li,:scope>ol>li,:scope>table>tbody>tr>td,:scope>blockquote')];
const typeOf = l => l.tagName==='TD' ? 'cell' : l.tagName==='BLOCKQUOTE' ? 'quote' : l.tagName==='P' ? 'p' : l.tagName==='H2' ? 'h' : l.parentElement.tagName==='OL' ? 'number' : l.parentElement.dataset.type==='check' ? 'check' : 'bullet';
function ensureBr(el){
  if(el.textContent==='' && !el.querySelector('img')){ if(!el.querySelector('br')) el.append(document.createElement('br')); }
  else if(el.textContent.endsWith('\n') && el.lastChild?.nodeName!=='BR') el.append(document.createElement('br'));   /* un «\n» final solo se ve con un <br> detrás */
}
function model(){ return lines().map(l=>{
  const o={type:typeOf(l), html:l.innerHTML, done:l.dataset.done==='true', align:l.dataset.align||'', lv:l.dataset.lv||'', bs:l.dataset.bs||'', w:l.dataset.w||''};
  if(l.tagName==='TD'){ const tr=l.parentElement; o.cell=[[...editor.children].indexOf(tr.parentElement.parentElement),[...tr.parentElement.children].indexOf(tr),[...tr.children].indexOf(l)]; }
  return o; }); }
function render(m){
  const frag=document.createDocumentFragment(); let box=null, boxType='', tbl=null, tbId=null, rows=[];
  for(const b of m){
    let el;
    if(b.type==='cell'){ box=null;
      if(!tbl||tbId!==b.cell[0]){ tbl=document.createElement('table'); tbl.append(document.createElement('tbody')); frag.append(tbl); tbId=b.cell[0]; rows=[]; }
      const tr=rows[b.cell[1]]||(rows[b.cell[1]]=tbl.firstChild.appendChild(document.createElement('tr'))); el=tr.appendChild(document.createElement('td')); }
    else if(/^(p|h|quote)$/.test(b.type)){ box=null; tbl=null; el=document.createElement({p:'p',h:'h2',quote:'blockquote'}[b.type]); frag.append(el); }
    else{ tbl=null;
      if(!box||boxType!==b.type){
        box=document.createElement(b.type==='number'?'ol':'ul'); boxType=b.type;
        if(b.type==='check') box.dataset.type='check';
        frag.append(box);
      }
      el=document.createElement('li'); if(b.type==='check'&&b.done) el.dataset.done='true'; box.append(el);
    }
    if(b.align) el.dataset.align=b.align;
    if(b.w && b.type==='p') el.dataset.w=b.w;
    if(b.lv && /^(bullet|number|check)$/.test(b.type)) el.dataset.lv=b.lv;
    if(b.bs && b.type==='bullet') el.dataset.bs=b.bs;
    el.innerHTML=b.html; ensureBr(el);
  }
  if(frag.lastChild?.tagName==='TABLE'){ const p=document.createElement('p'); p.append(document.createElement('br')); frag.append(p); }
  if(!frag.childNodes.length){ const p=document.createElement('p'); p.append(document.createElement('br')); frag.append(p); }
  editor.replaceChildren(frag);
}

/* Posiciones como (línea, carácter): sobreviven a cualquier cambio de formato */
function pos(node,offset){
  const all=lines();
  let el=node.nodeType===1?node:node.parentElement;
  let line=el.closest(LINE);
  if(!line||!editor.contains(line)){
    const child=node.childNodes[offset] || null;
    if(child){ const i=all.findIndex(l=>child===l||child.contains(l)); if(i>=0) return {i,o:0}; }
    const i=all.length-1; return {i, o:all[i]?all[i].textContent.length:0};
  }
  const r=document.createRange(); r.setStart(line,0); r.setEnd(node,offset);
  return {i:all.indexOf(line), o:r.toString().length};
}
function point(line,o){
  const w=document.createTreeWalker(line,NodeFilter.SHOW_TEXT); let n,last=null;
  while((n=w.nextNode())){ if(o<=n.length) return [n,o]; o-=n.length; last=n; }
  return last?[last,last.length]:[line,0];
}
function inEditor(){
  const s=getSelection();
  return s.rangeCount>0 && editor.contains(s.anchorNode) && editor.contains(s.focusNode);
}
function capture(){
  if(!inEditor()) return null;
  const r=getSelection().getRangeAt(0);
  return {a:pos(r.startContainer,r.startOffset), b:pos(r.endContainer,r.endOffset)};
}
function restore(sel){
  const all=lines(); if(!all.length) return;
  const at=p=>point(all[Math.max(0,Math.min(p.i,all.length-1))],p.o);
  if(!sel) sel={a:{i:all.length-1,o:1e9}, b:{i:all.length-1,o:1e9}};
  const [an,ao]=at(sel.a), [bn,bo]=at(sel.b);
  getSelection().setBaseAndExtent(an,ao,bn,bo);
}
function setCaret(line,o){ const [n,k]=point(line,o); getSelection().collapse(n,k); }
function focusEnd(){
  if(lastPointer!=='touch') editor.focus({preventScroll:true});   /* en táctil no se abre el teclado solo */
  const l=lines().at(-1); setCaret(l,l.textContent.length);
}

/* ---------- Historial ---------- */
let undoStack=[], redoStack=[], lastEdit=0, lastKind='';
const snap = () => ({html:editor.innerHTML, sel:capture()});
function remember(kind){
  const now=Date.now();
  if(kind!=='type' && kind!=='erase' || kind!==lastKind || now-lastEdit>700){
    const s=snap();
    if(undoStack.at(-1)?.html!==s.html){ undoStack.push(s); if(undoStack.length>200) undoStack.shift(); }
  }
  redoStack=[]; lastEdit=now; lastKind=kind;
}
function travel(from,to){
  const s=from.pop(); if(!s) return;
  to.push(snap()); editor.innerHTML=s.html; editor.focus({preventScroll:true}); restore(s.sel);
  lastKind=''; touch(); afterEdit();
}
const undo=()=>travel(undoStack,redoStack), redo=()=>travel(redoStack,undoStack);

/* ---------- Operaciones de bloque ---------- */
function deleteSelection(){
  const sel=capture(); if(!sel) return;
  if(sel.a.i===sel.b.i && sel.a.o===sel.b.o) return;
  const all=lines(), first=all[sel.a.i], last=all[sel.b.i];
  if(first!==last && all.slice(sel.a.i,sel.b.i+1).some(l=>l.tagName==='TD')){   /* en tablas solo se vacían las celdas */
    all.slice(sel.a.i,sel.b.i+1).forEach(l=>{ if(l.tagName==='TD'){ l.replaceChildren(); ensureBr(l); } });
    render(model()); return restore({a:{i:sel.a.i,o:0},b:{i:sel.a.i,o:0}});
  }
  const r=document.createRange(); r.setStart(...point(first,sel.a.o)); r.setEnd(...point(last,sel.b.o));
  r.deleteContents();
  if(first!==last){
    all.slice(sel.a.i+1,sel.b.i).forEach(l=>l.remove());
    first.querySelectorAll(':scope>br').forEach(b=>b.remove());
    while(last.firstChild) first.append(last.firstChild);
    last.remove();
  }
  ensureBr(first); render(model()); restore({a:sel.a,b:sel.a});
}
function splitLine(){
  deleteSelection();
  const sel=capture(); if(!sel) return;
  if(lines()[sel.a.i].tagName==='TD') return cellEnter(lines()[sel.a.i]);
  const m=model(), line=lines()[sel.a.i], type=typeOf(line);
  if(line.textContent==='' && type!=='p'){ m[sel.a.i].type='p'; render(m); restore(sel); return; }
  const r=document.createRange(); r.setStart(...point(line,sel.a.o)); r.setEnd(line,line.childNodes.length);
  const tail=document.createElement('div'); tail.append(r.extractContents());
  const head=line.innerHTML;
  const nextType = type==='h' ? (sel.a.o===0?'h':'p') : type;
  const trim=h=>{ const d=document.createElement('div'); d.innerHTML=h; if(!d.textContent && !d.querySelector('img')) return '<br>'; return h; };
  m.splice(sel.a.i,1,{type: type==='h'&&sel.a.o===0?'p':type, html:trim(head), done:m[sel.a.i].done, align:m[sel.a.i].align, lv:m[sel.a.i].lv,bs:m[sel.a.i].bs},{type:nextType, html:trim(tail.innerHTML), done:false, align:m[sel.a.i].align, lv:m[sel.a.i].lv,bs:m[sel.a.i].bs});
  render(m); setCaret(lines()[sel.a.i+1],0);
}
function softBreak(){   /* Mayús+Intro: salto de línea sin crear otro bloque */
  deleteSelection();
  const s=capture(); if(!s) return;
  const line=lines()[s.a.i], r=document.createRange(); r.setStart(...point(line,s.a.o)); r.collapse(true);
  r.insertNode(document.createTextNode('\n')); line.normalize(); ensureBr(line); setCaret(line,s.a.o+1);
}
function mergeLines(i){ /* une la línea i con la anterior */
  const all=lines(), a=all[i-1], b=all[i]; if(!a||!b) return;
  if(a.tagName==='TD'||b.tagName==='TD'){
    if(b.tagName!=='TD' && !b.textContent){ b.remove(); render(model()); }
    const t=lines()[i-1]; setCaret(t,t.textContent.length); return;
  }
  const o=a.textContent.length;
  if(o===0 && !a.querySelector('img')) a.replaceChildren(); else a.querySelectorAll(':scope>br').forEach(x=>x.remove());
  if(b.textContent) while(b.firstChild) a.append(b.firstChild);
  b.remove(); ensureBr(a); render(model()); setCaret(lines()[i-1],o);
}
function insertPlain(text){
  deleteSelection();
  text.replace(/\r\n?/g,'\n').split('\n').forEach((part,k)=>{
    if(k) splitLineKeep();
    if(!part) return;
    const sel=capture(); const line=lines()[sel.a.i];
    if(line.textContent==='' && !line.querySelector('img')) line.replaceChildren();
    const r=document.createRange(); r.setStart(...point(line,sel.a.o)); r.collapse(true);
    r.insertNode(document.createTextNode(part)); line.normalize();
    setCaret(line,sel.a.o+part.length);
  });
}
function splitLineKeep(){ /* como Intro, pero sin salir de la lista en líneas vacías al pegar */
  const sel=capture(), line=lines()[sel.a.i];
  if(line.textContent===''){
    const m=model(); m.splice(sel.a.i+1,0,{type:m[sel.a.i].type,html:'<br>',done:false,align:m[sel.a.i].align,lv:m[sel.a.i].lv,bs:m[sel.a.i].bs}); render(m); setCaret(lines()[sel.a.i+1],0);
  } else splitLine();
}
function setType(type){
  const sel=capture(); if(!sel) return;
  remember('block');
  const m=model(), part=m.slice(sel.a.i,sel.b.i+1);
  if(part.some(b=>b.type==='cell')) return;
  const target=part.every(b=>b.type===type)?'p':type;
  part.forEach(b=>{ b.type=target; b.done=false; });
  render(m); restore(sel); touch();
  if(!calm.matches) lines().slice(sel.a.i,sel.b.i+1).forEach(l=>l.animate([{opacity:.25,transform:'translateX(-7px)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.32,.72,0,1)'}));
  afterEdit();
}
function inline(cmd){
  if(!inEditor()) return;
  remember('block');
  document.execCommand('styleWithCSS',false,false);
  document.execCommand(cmd);
  touch(); afterEdit();
}
function toggleCheck(li){
  remember('block');
  if(li.dataset.done==='true') delete li.dataset.done; else li.dataset.done='true';
  touch();
}
function repair(){
  const ok=[...editor.childNodes].every(n=>n.nodeType===1 && (/^(P|H2|TABLE|BLOCKQUOTE)$/.test(n.tagName) || (/^(UL|OL)$/.test(n.tagName) && n.children.length && [...n.children].every(c=>c.tagName==='LI'))));
  if(ok && editor.childNodes.length && !editor.querySelector('span,font,div,[style]')){ lines().forEach(ensureBr); return; }
  const sel=capture();
  [...editor.childNodes].forEach(n=>{
    if(n.nodeType===3 || (n.nodeType===1 && !/^(P|H2|UL|OL|TABLE|BLOCKQUOTE)$/.test(n.tagName))){
      const p=document.createElement('p'); n.replaceWith(p); p.append(n);
    }
  });
  editor.innerHTML=clean(editor.innerHTML); render(model()); restore(sel);
}

/* ---------- Entrada ---------- */
let composing=false, beforeLen=0, softKey=false;
editor.addEventListener('keydown',e=>{ if(e.key==='Enter') softKey=e.shiftKey&&!e.ctrlKey&&!e.metaKey; });
editor.addEventListener('compositionstart', () => {
  const s=capture(); remember('type');
  if(s && s.a.i!==s.b.i) deleteSelection();
  composing=true;
});
editor.addEventListener('compositionend', () => { composing=false; repair(); touch(); afterEdit(); });

editor.addEventListener('beforeinput', e => {
  const t=e.inputType;
  beforeLen=editor.textContent.length;
  if(t==='historyUndo'){ e.preventDefault(); return undo(); }
  if(t==='historyRedo'){ e.preventDefault(); return redo(); }
  if(t==='insertCompositionText') return;
  const sel=capture(); if(!sel) return;
  if(!e.cancelable){ remember('erase'); return; }
  const collapsed=sel.a.i===sel.b.i && sel.a.o===sel.b.o, multi=sel.a.i!==sel.b.i;
  const done=()=>{ e.preventDefault(); touch(); afterEdit(true); };

  if(t==='insertText' && e.data===' ' && collapsed){   /* atajos: «# », «- », «1. », «[] », «> » */
    const ln=lines()[sel.a.i], mp=MD.get(ln.textContent);
    if(mp && typeOf(ln)==='p' && sel.a.o===ln.textContent.length){ remember('block'); const m=model(); m[sel.a.i]={...m[sel.a.i],type:mp,html:'<br>'}; render(m); setCaret(lines()[sel.a.i],0); return done(); }
  }
  if(t==='insertLineBreak' && softKey){ softKey=false; remember('block'); softBreak(); return done(); }
  if(t==='insertParagraph'||t==='insertLineBreak'){ softKey=false; remember('block'); splitLine(); return done(); }
  if(t.startsWith('format')){ e.preventDefault(); const c={formatBold:'bold',formatItalic:'italic',formatUnderline:'underline'}[t]; if(c) inline(c); return; }
  if(t==='insertFromPaste'||t==='insertFromDrop'){ e.preventDefault(); return; }
  if(t.startsWith('delete')){
    const line=lines()[sel.a.i];
    if(multi){ remember('block'); deleteSelection(); return done(); }
    if(collapsed && /Backward/.test(t) && sel.a.o===0){
      e.preventDefault();
      if(line.tagName==='TD') return;
      if(line.querySelector('img') && !line.textContent){ remember('block'); line.querySelector('img').remove(); ensureBr(line); return done(); }
      if(line.dataset.lv){ indentLines(-1); return done(); }
      if(typeOf(line)!=='p'){ const m=model(); remember('block'); m[sel.a.i].type='p'; render(m); restore(sel); return done(); }
      if(sel.a.i>0){ remember('block'); mergeLines(sel.a.i); return done(); }
      return;
    }
    if(collapsed && /Forward/.test(t) && sel.a.o>=line.textContent.length){
      e.preventDefault();
      if(line.tagName==='TD') return;
      if(lines()[sel.a.i+1]){ remember('block'); mergeLines(sel.a.i+1); return done(); }
      return;
    }
    remember('erase'); return;
  }
  remember('type');
  if(multi && e.data!=null){ deleteSelection(); insertPlain(e.data); return done(); }
});
editor.addEventListener('input', e => {
  const added=editor.textContent.length-beforeLen;
  if(!composing) repair();
  touch();
  if(e.inputType?.startsWith('insert') && added>0 && added<=3) inkIn(added);
  afterEdit(true);
});
editor.addEventListener('paste', e => {
  e.preventDefault();
  let text=e.clipboardData?.getData('text/plain');
  if(!text){ const pf=imgFileOf(e.clipboardData); if(pf&&!reading){ cmSel=null; noteImgFile(pf); } return; }   /* captura o imagen copiada */
  const sel=capture(); if(!sel) return;
  const inCell=lines()[sel.a.i]?.tagName==='TD';
  const grid=text.replace(/\r\n?/g,'\n').replace(/\n+$/,'').split('\n').map(r=>r.split('\t'));
  if(!inCell && grid.some(r=>r.length>1)){ deleteSelection(); insertTable(grid); touch(); return afterEdit(true); }   /* Excel / Sheets */
  if(inCell) text=text.replace(/\s*\n\s*/g,' ').replace(/\t/g,' ');
  remember('block'); insertPlain(text); touch(); afterEdit(true);
});
editor.addEventListener('cut', e => {
  const s=getSelection(); if(!inEditor()||s.isCollapsed) return;
  e.preventDefault(); e.clipboardData.setData('text/plain',s.toString());
  remember('block'); deleteSelection(); touch(); afterEdit();
});
editor.addEventListener('dragover',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
editor.addEventListener('drop',e=>{ e.preventDefault(); const f=imgFileOf(e.dataTransfer); if(!f||reading) return; caretAt(e.clientX,e.clientY); cmSel=null; noteImgFile(f); });
editor.addEventListener('keydown', e => {
  const mod=(e.ctrlKey||e.metaKey) && !e.altKey, k=e.key.toLowerCase();
  if(e.key==='Tab' && !mod && !e.altKey){ const s=capture(), l=s&&lines()[s.a.i]; if(l?.tagName==='TD'){ e.preventDefault(); cellTab(l,e.shiftKey); } else if(l?.tagName==='LI'){ e.preventDefault(); indentLines(e.shiftKey?-1:1); } return; }
  const cx=e.ctrlKey||e.metaKey, SK=cx&&e.shiftKey&&!e.altKey?{Digit7:'number',Digit8:'bullet',Digit9:'check',KeyH:'h'}[e.code]:cx&&e.altKey&&!e.shiftKey?{KeyT:'table',KeyI:'image'}[e.code]:null;
  if(SK){ e.preventDefault(); tool.querySelector(`[data-cmd="${SK}"]`)?.click(); return; }
  if(!mod) return;
  if(k==='z'){ e.preventDefault(); e.shiftKey?redo():undo(); }
  else if(k==='y'){ e.preventDefault(); redo(); }
  else if(k==='b'||k==='i'||k==='u'){ e.preventDefault(); inline({b:'bold',i:'italic',u:'underline'}[k]); }
  else if(k==='enter'){
    e.preventDefault(); const s=capture(); const l=s&&lines()[s.a.i];
    if(l && typeOf(l)==='check') toggleCheck(l);
  }
});
editor.addEventListener('pointerdown', e => {
  const li=e.target.closest?.('ul[data-type="check"]>li');
  if(li && e.clientX < li.getBoundingClientRect().left){ e.preventDefault(); toggleCheck(li); }
});

/* ---------- Modo lectura ---------- */
let reading=false, readSel=null, chromeTimer=null, rtTimer=null, lastTop=0, readLock=0;
const rt=$('rt'), hoverSel='#menuBtn:hover,#homeBtn:hover,#readFind:hover,#noteTitle:hover';
function tweenScroll(to,ms=560){
  to=Math.max(0,to); goal=null;
  if(calm.matches){ scroller.scrollTop=to; return; }
  const from=scroller.scrollTop, t0=performance.now();
  (function f(t){ const k=Math.min(1,(t-t0)/ms); scroller.scrollTop=from+(to-from)*(1-Math.pow(1-k,4)); if(k<1) requestAnimationFrame(f); })(t0);
}
function chrome(show){   /* muestra u oculta la interfaz del modo lectura */
  clearTimeout(chromeTimer);
  document.documentElement.dataset.chrome=show?'':'off';
  if(show && reading) chromeTimer=setTimeout(function again(){
    if(!reading) return; if(document.querySelector(hoverSel)) chromeTimer=setTimeout(again,1500); else chrome(false);
  },3500);
}
function showReadTime(){
  if(screen!==editorScreen) return;
  const n=lines().map(l=>l.textContent).join(' ').match(/\S+/g)?.length||0;
  rt.textContent=`${Math.max(1,Math.ceil(n/220))} min de lectura`; rt.classList.add('show');
  clearTimeout(rtTimer); rtTimer=setTimeout(()=>rt.classList.remove('show'),3800);
}
function setReading(on,silent){
  if(reading===on) return;
  let l=null, top=0; const sr=scroller.getBoundingClientRect();
  if(!silent && screen===editorScreen){
    const g=getSelection(); readSel=on?capture():readSel;
    l=inEditor()&&g.rangeCount ? lines()[pos(g.focusNode,g.focusOffset).i] : lines().find(x=>x.getBoundingClientRect().bottom>sr.top+sr.height/2)||lines().at(-1);
    top=l?.getBoundingClientRect().top||0;
  }
  reading=on; hideTool(); hideCaret();
  document.documentElement.dataset.read=on?'on':'';
  editor.contentEditable=on?'false':'true'; $('noteTitle').readOnly=on;
  readBtn.setAttribute('aria-pressed',on); readBtn.title=on?'Salir del modo lectura':'Modo lectura'; readFind.classList.toggle('show',on&&screen===editorScreen); updateFocus(); readLock=performance.now()+800; lastTop=scroller.scrollTop;
  if(on){ chrome(false); showReadTime(); }
  else{ clearTimeout(chromeTimer); delete document.documentElement.dataset.chrome; clearTimeout(rtTimer); rt.classList.remove('show'); }
  if(on){ getSelection().removeAllRanges(); editor.blur(); }
  else if(!silent && lastPointer!=='touch'){ editor.focus({preventScroll:true}); if(readSel) restore(readSel); }
  if(l && !calm.matches) tweenScroll(on ? scroller.scrollTop+top+28-(sr.top+sr.height*.33) : scroller.scrollTop-28);
}
readBtn.addEventListener('click',()=>setReading(!reading));
scroller.addEventListener('scroll',()=>{   /* hacia arriba: reaparece; hacia abajo: se retira */
  const t=scroller.scrollTop, d=t-lastTop; lastTop=t;
  if(!reading || performance.now()<readLock || Math.abs(d)<6) return;
  if(d<0) chrome(true); else if(document.documentElement.dataset.chrome!=='off') chrome(false);
},{passive:true});
addEventListener('pointermove',e=>{ if(reading && e.pointerType==='mouse' && e.clientY<64 && document.documentElement.dataset.chrome==='off') chrome(true); },{passive:true});
readFind.addEventListener('click',openFind);

/* ---------- Animaciones del panel ---------- */
const EASE='cubic-bezier(.32,.72,0,1)';
function swap(change,dir=1){   /* cambio de vista: sale la lista, entra la nueva */
  if(calm.matches) return change();
  const a=list.animate([{opacity:1,transform:'none'},{opacity:0,transform:`translateX(${-14*dir}px)`}],{duration:150,easing:'ease-in',fill:'forwards'});
  a.onfinish=()=>{
    change(); a.cancel();
    list.animate([{opacity:0,transform:`translateX(${16*dir}px)`},{opacity:1,transform:'none'}],{duration:420,easing:EASE});
    $('panelName').animate([{opacity:0,transform:`translateX(${10*dir}px)`},{opacity:1,transform:'none'}],{duration:420,easing:EASE});
  };
}
function exitRow(id,done){   /* la fila se pliega y las demás suben */
  const r=[...list.children].find(x=>x.dataset?.id===id);
  if(!r||calm.matches) return done();
  r.style.overflow='hidden';
  r.animate([{opacity:1,height:r.offsetHeight+'px',transform:'none'},{opacity:0,height:'0px',transform:'translateX(-18px)'}],{duration:340,easing:EASE,fill:'forwards'}).onfinish=done;
}
function flip(change){   /* las filas se deslizan a su nuevo sitio */
  const old=new Map([...list.querySelectorAll('.row')].map(r=>[r.dataset.id,r.getBoundingClientRect().top]));
  change(); if(calm.matches) return;
  list.querySelectorAll('.row').forEach(r=>{ const o=old.get(r.dataset.id); if(o==null) return; const d=o-r.getBoundingClientRect().top; if(Math.abs(d)>1) r.animate([{transform:`translateY(${d}px)`},{transform:'none'}],{duration:480,easing:EASE}); });
}

/* ---------- Menú de nota (⋯ del panel) ---------- */
const outsideMenu=e=>{ if(nmenu && !nmenu.contains(e.target)) closeNmenu(); };
function closeNmenu(){
  if(!nmenu) return; const m=nmenu; nmenu=null; document.removeEventListener('pointerdown',outsideMenu,true);
  if(calm.matches) m.remove(); else m.animate([{opacity:1},{opacity:0,transform:'scale(.96)'}],{duration:140,fill:'forwards'}).onfinish=()=>m.remove();
}
function openNmenu(n,btn){
  closeNmenu();
  const m=el('div','nmenu'); m.setAttribute('role','menu');
  [[n.pinned?'Quitar fijado':'Fijar nota',()=>pinNote(n)],['Fecha límite',()=>openDue(n,()=>{ n.updated=Date.now(); persist(n); drawList(); })],['Historial de versiones',()=>openHistory(n)],['Duplicar',()=>dupNote(n)],['Copiar como Markdown',()=>copyNote(n)],['Mover a la papelera',()=>remove(n)]]
    .filter(([t])=>n.kind!=='board'||!/Historial|Markdown|Fecha/.test(t))
    .forEach(([t,f])=>{ const b=el('button','',t); b.setAttribute('role','menuitem'); b.onclick=()=>{ closeNmenu(); f(); }; m.append(b); });
  panel.append(m);
  const pr=panel.getBoundingClientRect(), br=btn.getBoundingClientRect(), h=m.offsetHeight;
  let top=br.bottom-pr.top+4, up=false; if(top+h>pr.height-10){ top=Math.max(10,br.top-pr.top-h-4); up=true; }
  m.style.top=top+'px'; m.style.right=Math.max(8,pr.right-br.right)+'px'; m.style.transformOrigin=(up?'bottom':'top')+' right';
  if(!calm.matches) m.animate([{opacity:0,transform:'scale(.94) translateY(-4px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
  nmenu=m; setTimeout(()=>document.addEventListener('pointerdown',outsideMenu,true));
}
function pinNote(n){ flip(()=>{ n.pinned=!n.pinned; n.updated=Date.now(); persist(n); drawList(); }); toast(n.pinned?'Nota fijada.':'Nota sin fijar.'); }

/* ---------- Historial de versiones (local, 20 por nota) ---------- */
const VKEY='aurea.versions.v1', VMAX=20, VGAP=5*60e3;
let vers={};
try{ if(useIDB){ const v=await withTimeout(IDB.get(VKEY)); if(v && typeof v==='object') vers=v; } }catch(e){}
if(!Object.keys(vers).length){ try{ vers=JSON.parse(localStorage.getItem(VKEY))||{}; }catch(e){} }
for(const k in vers) if(!data.notes.some(n=>n.id===k)) delete vers[k];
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
const verWhen=t=>new Date(t).toLocaleString('es-CO',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
function openHistory(n){
  if(n===current && screen===editorScreen) touch();
  snapshot(n,true); swap(()=>{ hist=n; drawList(); });
}
function drawHistory(){
  const n=hist, l=vers[n.id]||[];
  list.append(el('p','note-local',`«${n.title}»`));
  if(!l.length){ list.append(el('p','empty','Aún no hay versiones de esta nota.')); return; }
  for(const v of l){
    const row=el('div','ver'), head=el('button','open'), body=el('div','vbody'), t=plain(v.html);
    head.append(el('b','',verWhen(v.t)), el('small','',t.slice(0,90)||'Sin texto'));
    body.hidden=true; body.append(el('p','',t.slice(0,500)||'Sin texto'));
    const r=el('button','','Restaurar esta versión'); r.onclick=()=>restoreVersion(n,v); body.append(r);
    head.onclick=()=>{
      const open=body.hidden; list.querySelectorAll('.vbody').forEach(b=>b.hidden=true); body.hidden=!open;
      if(open && !calm.matches) body.animate([{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'none'}],{duration:320,easing:EASE});
    };
    row.append(head,body); list.append(row);
  }
}
function restoreVersion(n,v){
  if(n===current && screen===editorScreen) touch();
  snapshot(n,true); const prev=vers[n.id][0];
  n.title=v.title; n.html=v.html; n.updated=Date.now(); persist();
  if(n===current) openNote(n);
  drawList(); toast('Versión restaurada.',()=>restoreVersion(n,prev));
}

/* ---------- Buscar en la nota abierta ---------- */
const findBar=$('findBar'), findInput=$('findInput'), findCount=$('findCount');
let findOpen=false, findRanges=[], findIdx=0, findReturn=null;
function findRun(keep){
  findHl?.clear(); findRanges=[];
  const q=fold(findInput.value);
  if(q) for(const l of lines()){
    const t=fold(l.textContent); let i=t.indexOf(q);
    while(i>=0){ const r=document.createRange(); r.setStart(...point(l,i)); r.setEnd(...point(l,i+q.length)); findRanges.push(r); findHl?.add(r); i=t.indexOf(q,i+q.length); }
  }
  findIdx=keep?Math.max(0,Math.min(findIdx,findRanges.length-1)):0;
  findShow(!keep);
}
function findShow(scroll){
  findCur?.clear(); const n=findRanges.length;
  findCount.textContent=!findInput.value?'':n?`${findIdx+1} de ${n}`:'Sin resultados';
  if(!n) return; const r=findRanges[findIdx]; findCur?.add(r);
  if(scroll){ const b=r.getBoundingClientRect(), sr=scroller.getBoundingClientRect(); if(b.top<sr.top+80||b.bottom>sr.bottom-90) glide(scroller.scrollTop+b.top-(sr.top+sr.height*.35)); }
}
function findStep(d){ if(!findRanges.length) return; findIdx=(findIdx+d+findRanges.length)%findRanges.length; findShow(true); }
function openFind(){
  if(screen!==editorScreen) return;
  findReturn=capture(); hideTool(); findOpen=true; findBar.inert=false; findBar.classList.add('show');
  findInput.focus({preventScroll:true}); findInput.select(); if(findInput.value) findRun();
}
function closeFind(){
  if(!findOpen) return; findOpen=false; findBar.classList.remove('show'); findBar.inert=true;
  findHl?.clear(); findCur?.clear(); findRanges=[];
  if(screen===editorScreen && !app.classList.contains('panel-open')){ editor.focus({preventScroll:true}); if(findReturn) restore(findReturn); }
  findReturn=null;
}
findInput.addEventListener('input',()=>findRun());
findInput.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); findStep(e.shiftKey?-1:1); } });
$('findPrev').addEventListener('click',()=>findStep(-1));
$('findNext').addEventListener('click',()=>findStep(1));
$('findClose').addEventListener('click',closeFind);

/* ================= Tableros ================= */
const boardScreen=$('boardScreen'), bView=$('bView'), bCanvas=$('bCanvas'), bTitle=$('bTitle'), bMag=$('bMag'), gX=$('gX'), gY=$('gY'), boardBack=$('boardBack');
const COLORS=['papel','arena','terracota','rosa','salvia','menta','cielo','lavanda'], CNAME=['Papel','Arena','Terracota','Rosa','Salvia','Menta','Cielo','Lavanda'], SHAPES=['plain','task','tab'], SNAME=['Lisa','Tarea','Pestaña'];
const ICON_BOARD='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="6" height="8" rx="1.5"/><rect x="11" y="3" width="6" height="5" rx="1.5"/><rect x="11" y="10" width="6" height="7" rx="1.5"/><rect x="3" y="13" width="6" height="4" rx="1.5"/></svg>';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const FH=40, GAP=14, SNAP=12, MARGIN=48, coarse=matchMedia('(pointer:coarse)');
let board=null, sel=null, sels=new Set(), mq=null, bZ=1, snapOn=false, bz=1, gest=null, movedAt=0, keyT=0;
const eh=c=>c.fold&&c.shape==='tab'?FH:c.h;
/* Historial del tablero: instantáneas de las tarjetas tras cada cambio; Ctrl+Z deshace y Ctrl+Y / Ctrl+Mayús+Z rehace */
let bHist=null, bApplying=false;
const bSnap=()=>board.cards.map(c=>({...c}));
const bSame=(a,b)=>a.length===b.length&&a.every(x=>{ const y=b.find(z=>z.id===x.id); return y&&sameCard(x,y); });
function bRecord(){
  if(bApplying||!board||screen!==boardScreen) return;
  const sn=bSnap();
  if(!bHist||bHist.id!==board.id){ bHist={id:board.id,st:[sn],i:0}; return; }
  if(bSame(bHist.st[bHist.i],sn)) return;
  bHist.st.splice(bHist.i+1,Infinity,sn); if(bHist.st.length>100) bHist.st.shift(); bHist.i=bHist.st.length-1;
}
function bApply(sn){
  const now=Date.now(), cur=new Map(board.cards.map(c=>[c.id,c])), want=new Set(sn.map(c=>c.id)), gone=board.gone=board.gone||{}, old=board.cards;
  for(const [id,c] of cur) if(!want.has(id)){ gone[id]=Math.max(now,(c.updated||0)+1); cardSig.delete(id); }
  board.cards=sn.map(x=>{ const o=cur.get(x.id); delete gone[x.id]; if(o&&sameCard(o,x)) return o; return {...x,updated:now}; });
  board.updated=now; refreshBoardCards(old); persist();
}
function bBatch(fn){ const was=bApplying; bApplying=true; try{ fn(); } finally{ bApplying=was; } if(!was) bRecord(); }   /* varios cambios = un solo paso del historial */
function bStep(d){
  if(!board||gest||mq||screen!==boardScreen) return; bRecord();
  const h=bHist; if(!h||h.id!==board.id) return; const j=h.i+d; if(j<0||j>=h.st.length) return;
  bApplying=true; try{ h.i=j; bApply(h.st[j]); } finally{ bApplying=false; }
  h.st[h.i]=bSnap();
}
const cardEl=c=>[...bCanvas.children].find(x=>x.dataset?.id===c.id);
const cardOf=e=>board?.cards.find(c=>c.id===e.dataset.id);
const boardOf=c=>data.notes.find(b=>b.kind==='board'&&b.cards?.includes(c));
const firstLine=c=>plain(c.html).split(' · ')[0];
function cleanCards(a){
  return (Array.isArray(a)?a:[]).slice(0,500).map(c=>({
    id:String(c?.id||uid()).slice(0,40), kind:'card', title:'', html:clean(String(c?.html||'<p><br></p>')), updated:+c?.updated||Date.now(), deleted:null,
    x:Math.max(0,+c?.x||0), y:Math.max(0,+c?.y||0), w:Math.max(150,+c?.w||260), h:Math.max(90,+c?.h||200),
    c:COLORS.includes(c?.c)?c.c:'papel', shape:c?.shape==='fold'?'task':(SHAPES.includes(c?.shape)?c.shape:'plain'), fold:!!c?.fold, done:!!c?.done, due:+c?.due||null, dueT:!!c?.dueT,
    img:typeof c?.img==='string'&&c.img.startsWith('data:image/')?c.img:null,
    imgFit:c?.imgFit==='contain'?'contain':'cover', imgX:Math.max(0,Math.min(100,+c?.imgX>=0?+c.imgX:50)), imgY:Math.max(0,Math.min(100,+c?.imgY>=0?+c.imgY:50)), iar:+c?.iar>.05&&+c.iar<20?+c.iar:null}));
}
/* ---- Fusión por tarjeta ----
   Cada tarjeta lleva su sello `updated`; las borradas dejan una «lápida» en board.gone ({id: instante}).
   Así dos dispositivos que editan tarjetas distintas del mismo tablero se suman en vez de pisarse. */
const GONE_TTL=60*864e5, GONE_MAX=300;
function cleanGone(g){
  const out={}, lim=Date.now()-GONE_TTL; if(!g||typeof g!=='object') return out;
  for(const k of Object.keys(g).slice(0,GONE_MAX*3)){ const t=+g[k]; if(Number.isFinite(t)&&t>lim) out[String(k).slice(0,40)]=t; }
  const ks=Object.keys(out); if(ks.length>GONE_MAX) for(const k of ks.sort((x,y)=>out[x]-out[y]).slice(0,ks.length-GONE_MAX)) delete out[k];
  return out;
}
const goneEq=(a,b)=>{ a=cleanGone(a); b=cleanGone(b); const k=Object.keys(a); return k.length===Object.keys(b).length && k.every(x=>a[x]===b[x]); };
function mergeBoardCards(mineCards,mineGone,incCards,incGone){
  const gone={...cleanGone(incGone)}; for(const [k,t] of Object.entries(cleanGone(mineGone))) gone[k]=Math.max(gone[k]||0,t);
  const inc=new Map(incCards.map(c=>[c.id,c])), mine=new Map(mineCards.map(c=>[c.id,c]));
  const live=c=>!(gone[c.id]>=(c.updated||0)), out=[]; let localOnly=false;
  for(const c of mineCards){
    const r=inc.get(c.id);
    if(!r){ if(live(c)){ out.push(c); localOnly=true; } continue; }      /* solo la tengo yo (o ya la borraron allí: lo dice la lápida) */
    const useR=(r.updated||0)>(c.updated||0);
    if(live(useR?r:c)){ out.push(useR?r:c); if(!useR && (c.updated||0)>(r.updated||0)) localOnly=true; }
  }
  for(const r of incCards) if(!mine.has(r.id) && live(r)) out.push(r);   /* nueva desde otro dispositivo */
  for(const [k,t] of Object.entries(cleanGone(mineGone))) if(!(cleanGone(incGone)[k]>=t)) localOnly=true;   /* una lápida mía que la nube no tiene */
  return {cards:out,gone:cleanGone(gone),localOnly};
}
function popMenu(items,btn,host,right){   /* menú flotante genérico; items: [texto,acción,desactivado] o nodos */
  closeNmenu(); const m=el('div','nmenu'); m.setAttribute('role','menu');
  for(const it of items){ if(it instanceof Node){ m.append(it); continue; } const b=el('button','',it[0]); b.disabled=!!it[2]; b.onclick=()=>{ closeNmenu(); it[1](); }; m.append(b); }
  host.append(m);
  const hr=host.getBoundingClientRect(), br=btn.getBoundingClientRect(), h=m.offsetHeight, w=m.offsetWidth;
  m.style.left=Math.max(8,Math.min(right?br.right-hr.left-w:br.left-hr.left,hr.width-w-8))+'px';
  let top=br.bottom-hr.top+4; if(top+h>hr.height-8) top=Math.max(8,br.top-hr.top-h-4); m.style.top=top+'px'; m.style.transformOrigin=right?'top right':'top left';
  if(!calm.matches) m.animate([{opacity:0,transform:'scale(.94) translateY(-4px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
  nmenu=m; setTimeout(()=>document.addEventListener('pointerdown',outsideMenu,true));
}
function newBoard(){
  const now=Date.now(), b={id:uid(),kind:'board',title:'Tablero',html:'',created:now,updated:now,deleted:null,cards:[]};
  data.notes.push(b); persist(b); returnTo=null; closePanel(false); openBoard(b);
}
function openBoard(b){
  if(reading) setReading(false,true);
  bZ=1; zTarget=1; cancelAnimationFrame(zT); bCanvas.style.zoom=''; syncZ(1); $('bPct').textContent='100%';
  draftLayer?.destroy(); draftLayer=null; current=null; board=b; sel=null; data.last=b.id; bTitle.value=b.title;
  document.documentElement.dataset.card=''; boardBack.classList.remove('show');
  bCanvas.querySelectorAll('.card').forEach(e=>e.remove()); b.cards.forEach(makeCard); sizeCanvas(); syncBoardFocus(); moveMag();
  show(boardScreen); showMenu(); persist();
  requestAnimationFrame(()=>{ bView.scrollLeft=b.cards.length?Math.max(0,Math.min(...b.cards.map(c=>c.x))-MARGIN):0; bView.scrollTop=b.cards.length?Math.max(0,Math.min(...b.cards.map(c=>c.y))-MARGIN-20):0; });
}
function sizeCanvas(){
  const cs=board.cards; let mx=0,my=0;
  for(const c of cs){ const r=c.x+c.w, b=c.y+eh(c); if(r>mx) mx=r; if(b>my) my=b; }
  const w=Math.max(mx+1200,bView.clientWidth/bZ+600)+'px', h=Math.max(my+900,bView.clientHeight/bZ+600)+'px';
  if(bCanvas.style.width!==w) bCanvas.style.width=w;      /* solo se escribe si cambió: evita recalcular el diseño en cada fotograma */
  if(bCanvas.style.height!==h) bCanvas.style.height=h;
}
function makeCard(c){
  const e=document.createElement('div'); e.className='card'; e.dataset.id=c.id; e.tabIndex=0; e.setAttribute('role','group');
  e.innerHTML='<div class="c-tab"><svg viewBox="0 0 20 20"><path d="M6 8l4 4 4-4"/></svg></div><div class="c-head"><button class="c-menu" type="button" aria-label="Opciones de la tarjeta">'+ICON_DOTS+'</button><span class="c-t"></span></div><div class="c-img" hidden><img alt="" draggable="false"><div class="c-ictl"><button type="button" class="c-fit" aria-label="Cambiar ajuste de la imagen" title="Llenar / ver completa"><svg class="i-full" viewBox="0 0 20 20"><path d="M7 3H4.500A1.500 1.500 0 0 0 3 4.500V7M13 3h2.500A1.500 1.500 0 0 1 17 4.500V7M7 17H4.500A1.500 1.500 0 0 1 3 15.500V13M13 17h2.500a1.500 1.500 0 0 0 1.500-1.500V13"/><rect x="7" y="7.500" width="6" height="5" rx="1"/></svg><svg class="i-fill" viewBox="0 0 20 20"><path d="M3 7V4.500A1.500 1.500 0 0 1 4.500 3H7M17 7V4.500A1.500 1.500 0 0 0 15.500 3H13M3 13v2.500A1.500 1.500 0 0 0 4.500 17H7M17 13v2.500a1.500 1.500 0 0 1-1.500 1.500H13"/><path d="M7.500 10h5M10 7.500v5"/></svg></button><button type="button" class="c-rf" aria-label="Reencuadrar la imagen" title="Reencuadrar"><svg viewBox="0 0 20 20"><path d="M10 3v14M3 10h14M10 3 8 5M10 3l2 2M10 17l-2-2M10 17l2-2M3 10l2-2M3 10l2 2M17 10l-2-2M17 10l-2 2"/></svg></button></div></div><div class="c-body"></div><button class="c-done" type="button" aria-label="Marcar como hecha"><svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 7" stroke-width="2"/></svg></button><i class="c-rsz"></i>';
  bCanvas.append(e); paintCard(c);
  if(!coarse.matches){ e.querySelector('.c-head').title='Arrastrar · Mayús: imán · Alt: copiar'; e.querySelector('.c-menu').title='Opciones de la tarjeta'; const z=e.querySelector('.c-rsz'); if(z) z.title='Redimensionar · Mayús: imán · Alt: proporcional · Mayús+Alt: ambos · Doble clic: ajustar'; }
}
function paintCard(c){
  const e=cardEl(c); if(!e) return;
  e.dataset.s=c.shape; e.dataset.fold=c.fold&&c.shape==='tab'?'1':''; e.style.setProperty('--cb',`var(--k-${c.c})`); e.style.setProperty('--tl',`var(--kl-${c.c})`);
  e.style.width=c.w+'px'; e.style.height=eh(c)+'px'; e.style.transform=`translate(${c.x}px,${c.y}px)`;   /* 2D en reposo: el texto se rasteriza al zoom real y no se emborrona */
  const body=e.querySelector('.c-body'), im=e.querySelector('.c-img'), t=firstLine(c);
  body.innerHTML=clean(c.html); e.querySelector('.c-t').textContent=t||'Sin título'; e.setAttribute('aria-label',t||'Tarjeta vacía');
  im.hidden=!c.img; const pic=im.firstChild; if(c.img&&pic.getAttribute('src')!==c.img) pic.src=c.img; e.dataset.notext=plain(c.html)?'':'1';
  e.dataset.fit=c.imgFit==='contain'?'contain':'cover'; im.style.setProperty('--ar',c.iar||1.333); im.style.setProperty('--ox',(c.imgX??50)+'%'); im.style.setProperty('--oy',(c.imgY??50)+'%');
  if(c.img&&!c.iar){ const k=()=>{ if(pic.naturalWidth){ c.iar=pic.naturalWidth/pic.naturalHeight; im.style.setProperty('--ar',c.iar); } }; pic.complete?k():pic.addEventListener('load',k,{once:true}); }   /* proporción real, para que la imagen no deje franjas */
  e.dataset.done=c.done&&c.shape==='task'?'1':''; e.querySelector('.c-head .due')?.remove(); if(c.due) e.querySelector('.c-head').append(dueBadge(c,e.dataset.done==='1'));
  refit(e);
}
const refit=e=>requestAnimationFrame(()=>{ const b=e.querySelector('.c-body'); e.classList.toggle('over',b.scrollHeight>b.clientHeight+2); });
function select(c){
  sels=new Set(c?[c]:[]); sel=c; bCanvas.querySelectorAll('.card').forEach(e=>e.classList.toggle('sel',!!c&&e.dataset.id===c.id));
  if(c){ const e=cardEl(c); if(e) e.style.zIndex=++bz; }
  syncBoardFocus(); moveMag();
}
function syncBoardFocus(){ bView.dataset.focus=(st.focus&&sels.size&&screen===boardScreen)?'on':''; }
function moveMag(){
  const on=sel&&coarse.matches&&!reading&&screen===boardScreen;
  const low=!!bCanvas.dataset.lz;
  bMag.classList.toggle('show',!!on&&!low); bMag.setAttribute('aria-pressed',snapOn);
  if(on&&!low) placeMag();
  placeCtl(!!on);
}
/* El imán es un bocadillo en pantalla: sigue la esquina superior derecha de la tarjeta, pero nunca sale de la zona visible */
function placeMag(){
  const e=sel&&cardEl(sel); if(!e) return;
  const r=e.getBoundingClientRect(), sr=boardScreen.getBoundingClientRect(), vr=bView.getBoundingClientRect(), d=bMag.offsetWidth||44;
  let x=r.right-sr.left-12, y=r.top-sr.top-d+2;
  x=Math.max(vr.left-sr.left+6,Math.min(x,vr.right-sr.left-d-6)); y=Math.max(vr.top-sr.top+6,Math.min(y,vr.bottom-sr.top-d-84));
  bMag.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
boardScreen.append(bMag);
bMag.addEventListener('click',()=>{ snapOn=!snapOn; buzz(snapOn?[6,30,6]:5); moveMag(); });
/* Barra flotante (en pantalla, tamaño fijo): con zoom muy bajo sustituye a los controles de la tarjeta seleccionada */
const bCtl=document.createElement('div'); bCtl.id='bCtl'; bCtl.setAttribute('role','toolbar'); bCtl.setAttribute('aria-label','Tarjeta seleccionada');
bCtl.innerHTML='<button type="button" id="bCtlMenu" aria-label="Opciones de la tarjeta"></button><button type="button" id="bCtlMag" aria-label="Imán" aria-pressed="false">'+bMag.innerHTML+'</button>';
boardScreen.append(bCtl);
$('bCtlMenu').addEventListener('click',e=>{ if(sel) openCardMenu(sel,e.currentTarget); });
$('bCtlMag').addEventListener('click',()=>{ snapOn=!snapOn; buzz(snapOn?[6,30,6]:5); moveMag(); });
function placeCtl(on){
  const low=!!bCanvas.dataset.lz, e=on&&low&&sel?cardEl(sel):null;
  bCtl.classList.toggle('show',!!e); if(!e) return;
  $('bCtlMag').setAttribute('aria-pressed',snapOn); { const m=$('bCtlMenu'); if(!m.firstChild) m.innerHTML=ICON_DOTS; }
  const r=e.getBoundingClientRect(), sr=boardScreen.getBoundingClientRect(), vr=bView.getBoundingClientRect(), w=bCtl.offsetWidth||104, h=bCtl.offsetHeight||56;
  let x=r.right-sr.left-w, y=r.top-sr.top-h-8;
  if(y<vr.top-sr.top+6) y=r.bottom-sr.top+8;
  x=Math.max(vr.left-sr.left+8,Math.min(x,vr.right-sr.left-w-8)); y=Math.max(vr.top-sr.top+6,Math.min(y,vr.bottom-sr.top-h-84));
  bCtl.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
let ctlRaf=0; bView.addEventListener('scroll',()=>{ if(!sel||!coarse.matches||ctlRaf) return; ctlRaf=requestAnimationFrame(()=>{ ctlRaf=0; moveMag(); }); },{passive:true});

/* Arrastrar y redimensionar, con imán (Shift o burbuja) */
const bBox=document.createElement('i'); bBox.id='bBox'; bCanvas.append(bBox);
function setSel(a){
  sels=new Set(a); sel=a[a.length-1]||null;
  bCanvas.querySelectorAll('.card').forEach(e=>{ const on=sels.has(cardOf(e)); e.classList.toggle('sel',on); if(on) e.style.zIndex=++bz; }); syncBoardFocus(); moveMag();
}
function tickMq(){   /* recuadro de selección: sigue al puntero con suavidad */
  if(!mq) return; const q=mq; q.vx+=(q.tx-q.vx)*.45; q.vy+=(q.ty-q.vy)*.45;
  const l=Math.min(q.x0,q.vx), t=Math.min(q.y0,q.vy), w=Math.abs(q.vx-q.x0), h=Math.abs(q.vy-q.y0);
  Object.assign(bBox.style,{left:l+'px',top:t+'px',width:w+'px',height:h+'px'}); bBox.classList.toggle('on',w+h>3);
  const all=[...new Set([...q.keep,...board.cards.filter(c=>c.x<l+w&&c.x+c.w>l&&c.y<t+h&&c.y+eh(c)>t)])], key=all.map(c=>c.id).join();
  if(key!==q.key){ q.key=key; setSel(all); }
  requestAnimationFrame(tickMq);
}
/* buzz (háptica) ahora vive en ui/haptics.js */
const near=(v,ls)=>{ let b=null; for(const l of ls) if(Math.abs(l-v)<=SNAP&&(b===null||Math.abs(l-v)<Math.abs(b-v))) b=l; return b; };
function axis(ms,sets){ let best=null; ms.forEach((m,i)=>{ const l=near(m,sets[i]); if(l!==null&&(best===null||Math.abs(l-m)<Math.abs(best.d))) best={d:l-m,l}; }); return best; }
function applyGest(){
  const g=gest, c=g.c, snapping=g.shift||snapOn, o=board.cards.filter(x=>!g.items.some(i=>i.o===x));
  const dx=(g.lx-g.x+bView.scrollLeft-g.sx)/bZ, dy=(g.ly-g.y+bView.scrollTop-g.sy)/bZ;
  const bx=o.flatMap(k=>[k.x,k.x+k.w/2,k.x+k.w]), by=o.flatMap(k=>[k.y,k.y+eh(k)/2,k.y+eh(k)]);
  let lx=null, ly=null, e=cardEl(c);
  if(g.mode==='drag'){
    let x=Math.max(0,g.ox+dx), y=Math.max(0,g.oy+dy);
    if(snapping){
      const sx=axis([x,x+c.w/2,x+c.w],[[MARGIN,...bx,...o.map(k=>k.x+k.w+GAP)],bx,[...bx,...o.map(k=>k.x-GAP)]]);
      const sy=axis([y,y+eh(c)/2,y+eh(c)],[[MARGIN,...by,...o.map(k=>k.y+eh(k)+GAP)],by,[...by,...o.map(k=>k.y-GAP)]]);
      if(sx){ x+=sx.d; lx=sx.l; } if(sy){ y+=sy.d; ly=sy.l; }
    }
    const ddx=x-g.ox, ddy=y-g.oy;
    for(const m of g.items){ m.tx=Math.max(0,m.ox+ddx); m.ty=Math.max(0,m.oy+ddy); m.o.x=Math.round(m.tx); m.o.y=Math.round(m.ty); }
  }else{
    let w=Math.max(150,g.ow+dx), h=Math.max(90,g.oh+dy); const q=g.ow/g.oh;
    const pr=g.alt||g.lock;
    if(pr){ const k=Math.max(w/g.ow,h/g.oh); w=Math.max(150,g.ow*k); h=w/q; if(h<90){ h=90; w=h*q; } }   /* Alt: proporcional */
    if(snapping){
      const r=near(c.x+w,[...bx,...o.map(k=>k.x-GAP)]), b=near(c.y+h,[...by,...o.map(k=>k.y-GAP)]);
      if(pr){ if(r!==null){ w=r-c.x; h=w/q; lx=r; } else if(b!==null){ h=b-c.y; w=h*q; ly=b; } }
      else{ if(r!==null){ w=r-c.x; lx=r; } if(b!==null){ h=b-c.y; ly=b; } }
      w=Math.max(150,w); h=Math.max(90,h);
    }
    c.w=Math.round(w); c.h=Math.round(h); e.style.width=c.w+'px'; e.style.height=c.h+'px';
  }
  if((lx!==null&&lx!==g.hx)||(ly!==null&&ly!==g.hy)) buzz(7);   /* un toque al «engancharse» al imán */
  g.hx=lx; g.hy=ly;
  gX.style.transform=`translateX(${lx??0}px)`; gX.classList.toggle('on',lx!==null); gY.style.transform=`translateY(${ly??0}px)`; gY.classList.toggle('on',ly!==null);
  moveMag(); if(!g.sz||performance.now()-g.sz>120){ g.sz=performance.now(); sizeCanvas(); }
}
function tick(){
  if(!gest) return; const r=bView.getBoundingClientRect(), g=gest; let dx=0, dy=0;
  if(g.mode==='drag') for(const m of g.items){ m.vx+=(m.tx-m.vx)*.4; m.vy+=(m.ty-m.vy)*.4; const k=cardEl(m.o); if(k) k.style.transform=`translate3d(${m.vx}px,${m.vy}px,0)`; }
  if(g.lx>r.right-48) dx=14; else if(g.lx<r.left+48) dx=-14;
  if(g.ly>r.bottom-70) dy=14; else if(g.ly<r.top+48) dy=-14;
  if(dx||dy){ bView.scrollLeft+=dx; bView.scrollTop+=dy; applyGest(); }
  requestAnimationFrame(tick);
}
function cloneDrag(src,c){   /* la copia nace bajo el original, se «levanta» con un fundido suave y queda seleccionada */
  const cl=src.map(o=>{ const d={...o,id:uid(),updated:Date.now()}; board.cards.push(d); makeCard(d); return d; }), c2=cl[src.indexOf(c)];
  setSel(cl); sel=c2; sizeCanvas(); board.updated=Date.now(); persist(); buzz(10);
  if(!calm.matches) cl.forEach(d=>cardEl(d)?.animate([{scale:.94,opacity:0},{scale:1,opacity:1}],{duration:420,easing:EASE}));
  return {src:cl,el2:cardEl(c2),c2};
}
bCanvas.addEventListener('pointerdown',e=>{
  if(e.target.closest('#bMag')) return;
  const el_=e.target.closest('.card'); if(!el_){
    const keep=e.shiftKey?[...sels]:[]; select(null); closeNmenu(); setReframe(null);
    if(e.pointerType==='mouse'&&e.button===0&&!reading){
      const r=bCanvas.getBoundingClientRect(), x=(e.clientX-r.left)/bZ, y=(e.clientY-r.top)/bZ;
      mq={id:e.pointerId,x0:x,y0:y,vx:x,vy:y,tx:x,ty:y,keep,key:''}; bCanvas.setPointerCapture(e.pointerId); tickMq();
    }
    return;
  }
  const c=cardOf(el_);
  if(c&&!reading&&e.pointerType==='mouse'&&e.button===0&&(e.ctrlKey||e.metaKey)&&e.shiftKey){   /* Ctrl + Mayús + clic: suma o resta esa tarjeta */
    const n=new Set(sels); n.has(c)?n.delete(c):n.add(c); setSel([...n]); closeNmenu(); setReframe(null); e.preventDefault(); return;
  }
  const wasSel=!!c&&sels.has(c); downSel=wasSel;
  if(sels.has(c)&&sels.size>1) sel=c; else select(c); if(reading||!c) return;
  const lzDrag=e.pointerType==='touch'&&!!bCanvas.dataset.lz&&wasSel&&!reframe&&!e.target.closest('button,.c-rsz');   /* zoom bajo: la tarjeta ya seleccionada se arrastra desde cualquier punto */
  const mode=e.target.closest('.c-rsz')?'rsz':((e.target.closest('.c-head')&&!e.target.closest('.c-menu'))||lzDrag)?'drag':null;
  if(reframe&&reframe!==c) setReframe(null);
  const pim=!mode&&e.target.closest('.c-img img');
  if(pim&&(e.pointerType==='mouse'||reframe===c)&&c.imgFit!=='contain'&&!e.altKey) return startPan(e,c,pim);   /* arrastrar la imagen = encuadrarla */
  if(!mode) return; closeNmenu();
  let src=sels.has(c)?[...sels]:[c], el2=el_, c2=c;
  if(e.altKey&&mode==='drag') ({src,el2,c2}=cloneDrag(src,c));   /* Alt: se arrastra una copia; con Mayús además se ancla */
  gest={body:lzDrag&&mode==='drag'&&!e.target.closest('.c-head'),lock:coarse.matches&&mode==='rsz'&&!!c.img&&!plain(c.html),mode,c:c2,id:e.pointerId,x:e.clientX,y:e.clientY,lx:e.clientX,ly:e.clientY,ox:c.x,oy:c.y,ow:c.w,oh:c.h,sx:bView.scrollLeft,sy:bView.scrollTop,moved:false,shift:e.shiftKey,alt:e.altKey&&mode==='rsz'&&e.pointerType==='mouse',items:src.map(o=>({o,ox:o.x,oy:o.y,vx:o.x,vy:o.y,tx:o.x,ty:o.y}))};
  if(mode==='rsz'&&c.fold){ gest=null; return; }
  el2.setPointerCapture(e.pointerId); el2.classList.add(mode==='drag'?'drag':'rsz'); e.preventDefault();
});
bCanvas.addEventListener('pointermove',e=>{
  if(mq&&e.pointerId===mq.id){ const r=bCanvas.getBoundingClientRect(); mq.tx=(e.clientX-r.left)/bZ; mq.ty=(e.clientY-r.top)/bZ; return; }
  if(!gest||e.pointerId!==gest.id) return;
  gest.lx=e.clientX; gest.ly=e.clientY; gest.shift=e.shiftKey; if(gest.mode==='rsz'&&e.pointerType==='mouse') gest.alt=e.altKey;
  if(!gest.moved){ if(Math.hypot(e.clientX-gest.x,e.clientY-gest.y)<4) return; gest.moved=true; buzz(4); requestAnimationFrame(tick); }
  applyGest();
});
const endGest=()=>{
  if(mq){ mq=null; bBox.classList.remove('on'); }
  if(!gest) return; const g=gest; gest=null; if(!g.moved) lastG={c:g.c,mode:g.mode,body:g.body,t:performance.now()};
  const e=cardEl(g.c); e?.classList.remove('drag','rsz'); gX.classList.remove('on'); gY.classList.remove('on');
  if(g.moved){
    movedAt=performance.now(); board.updated=Date.now(); persist(); if(e) refit(e);
    if(g.mode==='drag') for(const m of g.items){ const k=cardEl(m.o); if(!k) continue; const fin=`translate(${m.o.x}px,${m.o.y}px)`; k.animate([{transform:k.style.transform},{transform:fin}],{duration:170,easing:EASE}); k.style.transform=fin; }
  }
};
bCanvas.addEventListener('pointerup',endGest); bCanvas.addEventListener('pointercancel',endGest);
/* Botón central + arrastrar: desplaza el lienzo como en Photoshop / Illustrator */
let mp=null;
bView.addEventListener('pointerdown',e=>{
  if(e.button!==1||e.pointerType!=='mouse'||screen!==boardScreen) return;
  e.preventDefault(); e.stopPropagation();
  mp={id:e.pointerId,x:e.clientX,y:e.clientY,sl:bView.scrollLeft,st:bView.scrollTop};
  try{ bView.setPointerCapture(e.pointerId); }catch(_){} bView.classList.add('panning');
},true);
bView.addEventListener('pointermove',e=>{ if(!mp||e.pointerId!==mp.id) return; bView.scrollLeft=mp.sl-(e.clientX-mp.x); bView.scrollTop=mp.st-(e.clientY-mp.y); });
const mpEnd=e=>{ if(!mp||e.pointerId!==mp.id) return; try{ bView.releasePointerCapture(e.pointerId); }catch(_){} mp=null; bView.classList.remove('panning'); };
bView.addEventListener('pointerup',mpEnd); bView.addEventListener('pointercancel',mpEnd);
bView.addEventListener('mousedown',e=>{ if(e.button===1) e.preventDefault(); });   /* sin autodesplazamiento del navegador */
bView.addEventListener('auxclick',e=>{ if(e.button===1) e.preventDefault(); });
bCanvas.addEventListener('click',e=>{
  if((e.ctrlKey||e.metaKey)&&e.shiftKey) return;   /* ya lo resolvió el pointerdown */
  const e_=e.target.closest('.card'); if(!e_||performance.now()-movedAt<80) return; const c=cardOf(e_); if(!c) return;
  const lg=lastG&&lastG.c===c&&performance.now()-lastG.t<600?lastG:null; lastG=null;   /* pulsación en cabecera/esquina sin mover */
  const mb=e.target.closest('.c-menu'); if(mb) return openCardMenu(c,mb);
  if(e.target.closest('.c-fit')){ toggleFit(c); return; }
  if(e.target.closest('.c-rf')){ setReframe(reframe===c?null:c); return; }
  if(reframe===c&&e.target.closest('.c-img')) return;
  if(e.target.closest('.c-done')){ if(c.shape==='task'){ buzz(8); c.done=!c.done; c.updated=Date.now(); paintCard(c); persist(c); } return; }
  if(e.target.closest('.c-tab')){ if(c.shape==='tab'){ c.fold=!c.fold; paintCard(c); sizeCanvas(); persist(c); moveMag(); } return; }
  if(e.target.closest('.c-rsz')||lg?.mode==='rsz'){ const n=performance.now(); if(!reading&&rszTap.c===c&&n-rszTap.t<400){ rszTap.c=null; fitCard(c); } else rszTap={c,t:n}; return; }   /* doble toque en la esquina: ajustar al contenido */
  if(lg?.body&&!reading){ editCard(c); return; }   /* zoom bajo: tocar la tarjeta ya seleccionada la abre */
  if(reading||lg||e.target.closest('.c-head')) return;
  if(bCanvas.dataset.lz&&!downSel) return;   /* zoom bajo: el primer toque solo selecciona */
  editCard(c);
});
bCanvas.addEventListener('dblclick',e=>{ if(e.target!==bCanvas||reading) return; const r=bCanvas.getBoundingClientRect(); addCard((e.clientX-r.left)/bZ-130,(e.clientY-r.top)/bZ-20); });
bCanvas.addEventListener('keydown',e=>{
  const t=e.target; if(!t.classList?.contains('card')) return; const c=cardOf(t); if(!c||reading) return;
  if(e.key==='Enter'){ e.preventDefault(); editCard(c); }
  else if(e.key==='Delete'||e.key==='Backspace'){ e.preventDefault(); delCards(sels.size>1&&sels.has(c)?[...sels]:[c]); }
  else if(e.key.startsWith('Arrow')){
    e.preventDefault(); const k=e.shiftKey?32:8;
    c.x=Math.max(0,c.x+(e.key==='ArrowRight'?k:e.key==='ArrowLeft'?-k:0)); c.y=Math.max(0,c.y+(e.key==='ArrowDown'?k:e.key==='ArrowUp'?-k:0));
    t.style.transform=`translate(${c.x}px,${c.y}px)`; sizeCanvas(); moveMag();
    clearTimeout(keyT); keyT=setTimeout(()=>{ board.updated=Date.now(); persist(); },400);
  }
});
bView.addEventListener('scroll',()=>closeNmenu(),{passive:true});

let reframe=null;
function setReframe(c){
  if(reframe) cardEl(reframe)?.classList.remove('reframe'); reframe=c||null;
  if(reframe){ cardEl(reframe)?.classList.add('reframe'); toast('Arrastra la imagen para encuadrarla.',()=>setReframe(null),'Listo'); }
}
function toggleFit(c){   /* llenar la tarjeta (recorta) ⇄ ver la imagen completa */
  c.imgFit=c.imgFit==='contain'?'cover':'contain'; if(c.imgFit==='contain'&&reframe===c) setReframe(null); c.updated=Date.now(); paintCard(c); persist(c); buzz(5);
  if(!calm.matches) cardEl(c)?.querySelector('.c-img img')?.animate([{opacity:.3,scale:1.06},{opacity:1,scale:1}],{duration:460,easing:EASE});
}
function startPan(e,c,im){
  const box=im.parentElement, bw=box.clientWidth, bh=box.clientHeight, nw=im.naturalWidth, nh=im.naturalHeight; if(!nw||!nh) return;
  const k=Math.max(bw/nw,bh/nh), ox=Math.max(0,nw*k-bw), oy=Math.max(0,nh*k-bh); if(ox<2&&oy<2) return;
  const p={x:e.clientX,y:e.clientY,px:c.imgX??50,py:c.imgY??50,moved:false}; im.setPointerCapture(e.pointerId); box.classList.add('pan'); e.preventDefault();
  const mv=m=>{ const dx=(m.clientX-p.x)/bZ, dy=(m.clientY-p.y)/bZ; if(!p.moved&&Math.hypot(dx,dy)<3) return; p.moved=true;
    c.imgX=Math.max(0,Math.min(100,p.px-(ox>1?dx/ox*100:0))); c.imgY=Math.max(0,Math.min(100,p.py-(oy>1?dy/oy*100:0)));
    box.style.setProperty('--ox',c.imgX+'%'); box.style.setProperty('--oy',c.imgY+'%'); };
  const up=()=>{ im.removeEventListener('pointermove',mv); im.removeEventListener('pointerup',up); im.removeEventListener('pointercancel',up); box.classList.remove('pan');
    if(p.moved){ movedAt=performance.now(); c.updated=Date.now(); persist(c); } };
  im.addEventListener('pointermove',mv); im.addEventListener('pointerup',up); im.addEventListener('pointercancel',up);
}
let rszTap={c:null,t:0}, lastG=null, downSel=false;
function fitCard(c){   /* alto = lo que ocupa el texto (el ancho no cambia) */
  const e=cardEl(c); if(!e||c.fold) return;
  if(!plain(c.html)&&!c.img){ c.h=Math.max(90,c.w); c.updated=Date.now(); paintCard(c); sizeCanvas(); moveMag(); persist(c); return; }   /* vacía: cuadrada */
  const b=e.querySelector('.c-body'), keep=b.style.cssText, other=e.offsetHeight-b.offsetHeight;
  b.style.flex='none'; b.style.height='auto'; const need=other+b.offsetHeight; b.style.cssText=keep;
  c.h=Math.max(90,Math.ceil(need)+2); c.updated=Date.now(); paintCard(c); sizeCanvas(); moveMag(); persist(c);
}
/* Crear, editar, duplicar, borrar */
function addCard(x,y){
  if(x==null){ x=(bView.scrollLeft+bView.clientWidth/2)/bZ-130; y=(bView.scrollTop+bView.clientHeight/2)/bZ-100; }
  x=Math.max(0,x); y=Math.max(0,y);
  const free=(a,b)=>!board.cards.some(o=>a<o.x+o.w&&a+260>o.x&&b<o.y+eh(o)&&b+200>o.y);
  for(let i=0;i<30&&!free(x,y);i++){ x+=32; y+=32; }
  const c={id:uid(),kind:'card',title:'',html:'<p><br></p>',updated:Date.now(),deleted:null,x:Math.round(x),y:Math.round(y),w:260,h:200,c:COLORS[board.cards.length%8],shape:'plain',fold:false,img:null};
  board.cards.push(c); board.updated=Date.now(); persist(); makeCard(c); sizeCanvas(); select(c); buzz(6);   /* queda en el lienzo para colocarla; se escribe al tocarla */
  if(!calm.matches) cardEl(c)?.animate([{scale:.9,opacity:0},{scale:1,opacity:1}],{duration:480,easing:EASE});
  return c;
}
function editCard(c){   /* la tarjeta se abre como una hoja al centro, sin salir del tablero */
  const r=cardEl(c)?.getBoundingClientRect(), go=r&&!calm.matches;
  board.updated=Date.now(); persist(); openNote(c);
  editorScreen.style.setProperty('--sb',`var(--k-${c.c})`); editorScreen.style.setProperty('--sl',`var(--kl-${c.c})`);
  if(go){ editorScreen.style.transition='none'; caretHold=true; }
  show(editorScreen,true); showMenu(); focusEnd();
  sheetLayer?.destroy(); sheetLayer=closeLayer(backToBoard);
  if(go) flipSheet(r,true,()=>{ editorScreen.style.transition=''; caretHold=false; placeCaret(true); rest(); });
}
function flipSheet(r,open,done){
  const s=editorScreen.getBoundingClientRect(), k=Math.min(1,r.width/s.width,r.height/s.height);
  const from={transform:`translate(${r.left+r.width/2-s.left-s.width/2}px,${r.top+r.height/2-s.top-s.height/2}px) scale(${k})`,opacity:0}, to={transform:'none',opacity:1};
  editorScreen.animate(open?[from,to]:[to,from],{duration:open?460:340,easing:EASE,fill:open?'none':'forwards'}).onfinish=done;
}
function backToBoard(){
  if(current?.kind!=='card'||sheetClosing) return;
  touch(); const c=current, b=boardOf(c)||board; if(!b) return;
  b.updated=Date.now(); persist();
  if(!editorScreen.classList.contains('sheet')) return openBoard(b);
  sheetClosing=true; closeFind(); hideTool(); hideCaret(); editor.blur();
  const fin=()=>{
    sheetClosing=false; caretHold=false; editorScreen.style.transition='none'; current=null; board=b;
    document.documentElement.dataset.card=''; show(boardScreen); bRecord();
    void editorScreen.offsetWidth; editorScreen.getAnimations().forEach(a=>a.cancel()); editorScreen.style.transition='';
    paintCard(c); sizeCanvas(); select(c); showMenu();
  };
  const r=cardEl(c)?.getBoundingClientRect();
  if(r&&!calm.matches) flipSheet(r,false,fin); else fin();
}
boardBack.addEventListener('click',backToBoard);
$('sheetScrim').addEventListener('click',backToBoard);
function dupCard(c){
  const d={...c,id:uid(),x:c.x+28,y:c.y+28,updated:Date.now()}; board.cards.push(d); makeCard(d); sizeCanvas(); select(d); board.updated=Date.now(); persist();
}
function delCard(c,quiet){
  const e=cardEl(c), i=board.cards.indexOf(c); if(i<0) return null;
  board.cards.splice(i,1); if(sel===c) select(null);
  (board.gone=board.gone||{})[c.id]=Math.max(Date.now(),(c.updated||0)+1); cardSig.delete(c.id);
  const done=()=>{ e?.remove(); sizeCanvas(); };
  if(e&&!calm.matches) e.animate([{opacity:1,transform:e.style.transform},{opacity:0,transform:e.style.transform+' scale(.95)'}],{duration:240,easing:EASE,fill:'forwards'}).onfinish=done; else done();
  board.updated=Date.now(); persist();
  const undo=()=>{ delete board.gone?.[c.id]; c.updated=Date.now(); board.cards.splice(Math.min(i,board.cards.length),0,c); makeCard(c); sizeCanvas(); persist(c); };
  if(!quiet) toast('Tarjeta borrada.',undo);
  return undo;
}
function delCards(list){   /* borra varias tarjetas de golpe, con un único aviso para deshacerlas todas */
  list=[...new Set(list)].filter(c=>board.cards.includes(c)); if(!list.length) return;
  if(list.length===1) return delCard(list[0]);
  list.sort((a,b)=>board.cards.indexOf(a)-board.cards.indexOf(b)); select(null);
  let undos=[]; bBatch(()=>{ undos=[...list].reverse().map(c=>delCard(c,true)).reverse(); });   /* se borra de atrás hacia delante y se restaura de delante hacia atrás */
  toast(list.length+' tarjetas borradas.',()=>bBatch(()=>undos.forEach(u=>u&&u())));
}
function openCardMenu(c,btn){
  const sw=el('div','cm-row'), sh=el('div','cm-row');
  COLORS.forEach((k,i)=>{ const b=el('button','cm-sw'); b.style.background=`var(--k-${k})`; b.title=CNAME[i]; b.setAttribute('aria-label',CNAME[i]); b.setAttribute('aria-pressed',c.c===k);
    b.onclick=()=>{ c.c=k; paintCard(c); [...sw.children].forEach((x,j)=>x.setAttribute('aria-pressed',COLORS[j]===k)); persist(c); }; sw.append(b); });
  SHAPES.forEach((k,i)=>{ const b=el('button','cm-sh',SNAME[i]); b.setAttribute('aria-pressed',c.shape===k);
    b.onclick=()=>{ c.shape=k; if(k!=='tab') c.fold=false; if(k!=='task') c.done=false; paintCard(c); sizeCanvas(); [...sh.children].forEach((x,j)=>x.setAttribute('aria-pressed',SHAPES[j]===k)); persist(c); }; sh.append(b); });
  const items=[sw,sh,[c.img?'Cambiar imagen':'Añadir imagen',()=>{ imgFor=c; imgIn.click(); }]];
  if(c.img){ const cv=c.imgFit==='contain';
    items.push([cv?'Llenar la tarjeta con la imagen':'Ver la imagen completa',()=>toggleFit(c)]);
    if(!cv) items.push(['Reencuadrar imagen',()=>setReframe(c)]);
    items.push(['Quitar imagen',()=>{ c.img=null; c.iar=null; if(reframe===c) setReframe(null); paintCard(c); persist(c); }]); }
  items.push([c.due?'Cambiar fecha límite':'Fecha límite',()=>openDue(c,()=>{ paintCard(c); persist(c); })],['Duplicar',()=>dupCard(c)],['Borrar',()=>delCard(c)]);
  popMenu(items,btn,boardScreen,true);
}
const imgIn=document.createElement('input'); imgIn.type='file'; imgIn.accept='image/*'; imgIn.hidden=true; app.append(imgIn); let imgFor=null;
imgIn.addEventListener('change',()=>{ const f=imgIn.files[0], c=imgFor; imgFor=null; imgIn.value=''; if(f&&c) setCardImg(c,f); });
/* Tamaño predeterminado de una tarjeta solo-imagen: ancho por orientación (sin ampliar imágenes pequeñas), proporción entre 1:2 y 2:1,
   y nunca más grande que ~85 % del área visible. Si la tarjeta ya tenía imagen, se respeta su ancho. */
function imgCardBox(c,ar,nw,keepW){
  const a=Math.min(2,Math.max(.5,ar)), chrome=44+(c.shape==='task'?38:0);
  let w=keepW?c.w:(ar>1.15?300:ar<.87?240:260);
  if(!keepW&&nw) w=Math.min(w,Math.round(nw)+16);
  w=Math.max(150,Math.min(w,Math.floor(bView.clientWidth/bZ*.85)));
  let h=Math.round((w-16)/a)+chrome; const hmax=Math.max(120,Math.floor(bView.clientHeight/bZ*.8));
  if(h>hmax){ h=hmax; w=Math.max(150,Math.round((h-chrome)*a)+16); h=Math.round((w-16)/a)+chrome; }
  return {w,h:Math.max(120,h)};
}
async function setCardImg(c,f){
  try{
    const u=await fileToURL(f,CARD_STEPS,300000), dm=await imgDim(u), ar=dm.ar, old={img:c.img,iar:c.iar,imgFit:c.imgFit,imgX:c.imgX,imgY:c.imgY,h:c.h};
    Object.assign(c,{img:u,iar:ar,imgFit:'cover',imgX:50,imgY:50,updated:Date.now()});
    if(!plain(c.html)){ const b=imgCardBox(c,ar,dm.w,!!old.img); c.w=b.w; c.h=b.h; }   /* sin texto, la tarjeta toma la proporción de la imagen */
    persist(c); await lastWrite;
    if(!canStore){ Object.assign(c,old); persist(c); return toast('No hay espacio para la imagen.'); }
    paintCard(c); sizeCanvas(); moveMag(); toast('Imagen añadida.');
  }catch(_){ imgErr(f); }
}
bView.addEventListener('dragover',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
bView.addEventListener('drop',async e=>{   /* soltar imágenes: sobre una tarjeta la reemplaza; sobre el lienzo crea tarjetas */
  const fs=[...(e.dataTransfer?.files||[])].filter(isImg).slice(0,6); if(!fs.length||reading) return; e.preventDefault();
  const ce=e.target.closest('.card'), r=bCanvas.getBoundingClientRect();
  if(ce&&fs.length===1){ const c=cardOf(ce); if(c) return setCardImg(c,fs[0]); }
  let x=(e.clientX-r.left)/bZ-130, y=(e.clientY-r.top)/bZ-60;
  for(const f of fs){ const c=addCard(x,y); await setCardImg(c,f); x+=28; y+=28; }
});
addEventListener('paste',e=>{   /* Ctrl+V en el tablero: una captura o imagen copiada */
  if(screen!==boardScreen||reading) return; const f=imgFileOf(e.clipboardData); if(!f) return; e.preventDefault();
  setCardImg(sel&&sels.size===1&&!sel.fold&&!sel.img?sel:addCard(),f);
});
addEventListener('dragover',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });   /* soltar fuera de una zona no abre el archivo */
addEventListener('drop',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
const isImg=f=>/^image\//.test(f.type)||/\.(heic|heif|avif|webp|png|jpe?g|gif|bmp)$/i.test(f.name||'');
const imgFileOf=dt=>[...(dt?.files||[])].find(isImg);
const imgErr=f=>toast(/hei[cf]/i.test((f?.type||'')+(f?.name||''))?'Este navegador no puede leer HEIC. Prueba con JPG o PNG.':'No se pudo leer la imagen.');
const CARD_STEPS=[[1200,.82],[1000,.74],[760,.64],[560,.55]];
const imgDim=u=>new Promise(ok=>{ const i=new Image(); i.onload=()=>ok({ar:i.naturalWidth/i.naturalHeight||1.333,w:i.naturalWidth||0}); i.onerror=()=>ok({ar:1.333,w:0}); i.src=u; });
const imgAR=u=>new Promise(ok=>{ const i=new Image(); i.onload=()=>ok(i.naturalWidth/i.naturalHeight||1.333); i.onerror=()=>ok(1.333); i.src=u; });
const imgNew=document.createElement('input'); imgNew.type='file'; imgNew.accept='image/*'; imgNew.hidden=true; app.append(imgNew); let newAt=null;
imgNew.addEventListener('change',()=>{ const f=imgNew.files[0], p=newAt; newAt=null; imgNew.value=''; if(f&&isImg(f)) setCardImg(addCard(p?.[0],p?.[1]),f); });
const addImgCard=(x,y)=>{ newAt=[x,y]; imgNew.click(); };
$('bAdd').addEventListener('click',()=>popMenu([['Tarjeta vacía',()=>addCard()],['Tarjeta con imagen',()=>addImgCard()]],$('bAdd'),boardScreen));
$('bIndex').addEventListener('click',e=>{
  const tabs=board.cards.filter(c=>c.shape==='tab');
  popMenu(tabs.length?tabs.map(c=>[firstLine(c)||'Sin título',()=>{ select(c); bView.scrollTo({left:Math.max(0,(c.x-80)*bZ),top:Math.max(0,(c.y-120)*bZ),behavior:calm.matches?'auto':'smooth'}); }]):[['Aún no hay pestañas',()=>{},true]],e.currentTarget,boardScreen);
});
bTitle.addEventListener('input',()=>{ if(board){ board.title=bTitle.value; board.updated=Date.now(); saveSoon(); } });
bTitle.addEventListener('blur',()=>{ if(board&&!bTitle.value.trim()){ board.title=bTitle.value='Tablero'; saveSoon(); } });

/* Zoom del lienzo (PC): fluido; botones, Ctrl+rueda y «Ajustar» */
let zT=0, zTarget=1, fitT=0; const fitBtn=$('bFit');
const LZ=.5, zMin=()=>coarse.matches?.15:.05;   /* en táctil, el zoom no baja tanto como para volver todo inútil */
function syncZ(z){ bCanvas.style.setProperty('--bz',z); if(coarse.matches&&z<LZ) bCanvas.dataset.lz='1'; else delete bCanvas.dataset.lz; }
function applyZ(z){ bZ=z; bCanvas.style.zoom=z; syncZ(z); sizeCanvas(); $('bPct').textContent=Math.round(z*100)+'%'; moveMag(); }
function setZoom(z,cx,cy){
  const r=bView.getBoundingClientRect(); cx??=r.left+r.width/2; cy??=r.top+r.height/2;
  const px=(bView.scrollLeft+cx-r.left)/bZ, py=(bView.scrollTop+cy-r.top)/bZ;
  applyZ(z); bView.scrollLeft=px*z-(cx-r.left); bView.scrollTop=py*z-(cy-r.top);
}
function tween(ms,fn){
  cancelAnimationFrame(zT); if(calm.matches){ fn(1); return; }
  const t0=performance.now(); (function f(t){ const k=Math.min(1,(t-t0)/ms); fn(1-Math.pow(1-k,3)); if(k<1) zT=requestAnimationFrame(f); })(t0);
}
function zoomTo(z,cx,cy,ms=340){ z=zTarget=Math.min(2,Math.max(zMin(),z)); const f=bZ; tween(ms,e=>setZoom(f*Math.pow(z/f,e),cx,cy)); }
function fitZoom(){
  const cs=board.cards; if(!cs.length) return zoomTo(1);
  const x0=Math.min(...cs.map(c=>c.x)), y0=Math.min(...cs.map(c=>c.y)), x1=Math.max(...cs.map(c=>c.x+c.w)), y1=Math.max(...cs.map(c=>c.y+eh(c)));
  const z=zTarget=Math.max(zMin(),Math.min(1.5,(bView.clientWidth-96)/(x1-x0),(bView.clientHeight-170)/(y1-y0))), f=bZ, ax=bView.scrollLeft, ay=bView.scrollTop;
  const sx=Math.max(0,x0*z-(bView.clientWidth-(x1-x0)*z)/2), sy=Math.max(0,y0*z-(bView.clientHeight-(y1-y0)*z)/2);
  tween(560,e=>{ applyZ(f*Math.pow(z/f,e)); bView.scrollLeft=ax+(sx-ax)*e; bView.scrollTop=ay+(sy-ay)*e; });
}
$('bZm').addEventListener('click',()=>zoomTo(zTarget/1.25)); $('bZp').addEventListener('click',()=>zoomTo(zTarget*1.25));
bView.addEventListener('wheel',e=>{ if(e.ctrlKey){ e.preventDefault(); zoomTo(zTarget*Math.exp(-e.deltaY*.0015),e.clientX,e.clientY,220); } },{passive:false});
$('bPct').addEventListener('click',()=>{ fitBtn.classList.toggle('show'); clearTimeout(fitT); fitT=setTimeout(()=>fitBtn.classList.remove('show'),4000); });
fitBtn.addEventListener('click',()=>{ fitBtn.classList.remove('show'); fitZoom(); });

/* Pellizco con dos dedos (táctil): zoom del lienzo anclado entre los dedos; arrastrar con los dos dedos también desplaza */
let pz=null;
const tMid=t=>[(t[0].clientX+t[1].clientX)/2,(t[0].clientY+t[1].clientY)/2];
const tDist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY)||1;
let pzLoop=0;
function pinchTick(){   /* el zoom y el punto de anclaje persiguen al gesto con suavidad, y se asientan al soltar */
  const p=pz; if(!p){ pzLoop=0; return; }
  const r=bView.getBoundingClientRect();
  p.cx+=(p.mx-p.cx)*.4; p.cy+=(p.my-p.cy)*.4;
  let z=bZ+(p.tz-bZ)*.22; const done=p.end&&Math.abs(p.tz-z)<.003; if(done) z=p.tz;
  applyZ(z); bView.scrollLeft=p.px*z-(p.cx-r.left); bView.scrollTop=p.py*z-(p.cy-r.top);
  if(done){ pz=null; pzLoop=0; bView.style.overflow=''; movedAt=performance.now(); return; }
  pzLoop=requestAnimationFrame(pinchTick);
}
function pinchEnd(){ if(pz) pz.end=true; }
bView.addEventListener('touchstart',e=>{
  if(e.touches.length!==2){ if(e.touches.length>2) pinchEnd(); return; }
  endGest(); if(dr.mode) drEnd(true); closeNmenu(); cancelAnimationFrame(zT); movedAt=performance.now();   /* que un dedo cerca del borde no abra el panel */
  const r=bView.getBoundingClientRect(), [mx,my]=tMid(e.touches);
  pz={d:tDist(e.touches), z:bZ, tz:bZ, px:(bView.scrollLeft+mx-r.left)/bZ, py:(bView.scrollTop+my-r.top)/bZ, mx,my,cx:mx,cy:my,end:false};
  if(!pzLoop) pzLoop=requestAnimationFrame(pinchTick);
  bView.style.overflow='hidden';   /* detiene el desplazamiento nativo; el scroll lo llevamos nosotros */
},{passive:true});
bView.addEventListener('touchmove',e=>{
  if(!pz||pz.end||e.touches.length!==2) return;
  if(e.cancelable) e.preventDefault();
  const [mx,my]=tMid(e.touches); pz.mx=mx; pz.my=my;
  pz.tz=zTarget=Math.min(2,Math.max(zMin(),pz.z*tDist(e.touches)/pz.d));
},{passive:false});
['touchend','touchcancel'].forEach(t=>bView.addEventListener(t,e=>{ if(e.touches.length<2) pinchEnd(); }));
bView.addEventListener('gesturestart',e=>e.preventDefault());   /* iOS: sin zoom de página sobre el tablero */

/* ---------- Atajos, sangría, enlaces, contador, duplicar y nota de hoy ---------- */
const MD=new Map([['#','h'],['-','bullet'],['*','bullet'],['1.','number'],['[]','check'],['>','quote']]);
function indentLines(dir){
  const sel=capture(); if(!sel) return; const m=model(); let ch=false;
  for(let i=sel.a.i;i<=sel.b.i;i++) if(/^(bullet|number|check)$/.test(m[i].type)){
    const was=+m[i].lv||0, v=Math.max(0,Math.min(2,was+dir)); if(v!==was){ m[i].lv=v||''; ch=true; } }
  if(!ch) return; remember('block'); render(m); restore(sel); touch(); afterEdit();
}
const hrefOf=u=>/^www\./i.test(u)?'https://'+u:u;
function urlAt(){
  const s=capture(); if(!s||s.a.i!==s.b.i||s.a.o!==s.b.o) return null;
  for(const m of lines()[s.a.i].textContent.matchAll(URL_RE)) if(s.a.o>=m.index && s.a.o<=m.index+m[0].length) return m[0];
  return null;
}
editor.addEventListener('click', e=>{
  const u=urlAt(); if(!u) return; const go=()=>window.open(hrefOf(u),'_blank','noopener');
  if(e.ctrlKey||e.metaKey) go(); else toast(u.replace(/^https?:\/\/(www\.)?/,'').slice(0,42),go,'Abrir');
});
let wcT=0;
function updateWc(){
  if(!st.count) return; clearTimeout(wcT); wcT=setTimeout(wcNow,180);
}
function wcNow(){
  const n=lines().map(l=>l.textContent).join(' ').match(/\S+/g)?.length||0;
  wc.textContent=`${n} ${n===1?'palabra':'palabras'}`;
}
function dupNote(n){
  const now=Date.now();
  data.notes.push({...n,cards:n.cards?JSON.parse(JSON.stringify(n.cards)).map(c=>({...c,id:uid()})):undefined,id:now.toString(36)+Math.random().toString(36).slice(2,8),title:(n.title+' (copia)').slice(0,140),created:now,updated:now,deleted:null,pinned:false});
  persist(); drawList(); toast('Nota duplicada.');
}
async function copyNote(n){
  try{ await navigator.clipboard.writeText(mdOf(n)); toast('Nota copiada.'); }catch(e){ toast('No se pudo copiar.'); }
  drawList();
}
$('todayBtn').addEventListener('click', ()=>{
  let title=new Date().toLocaleDateString('es-CO',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  title=title[0].toUpperCase()+title.slice(1);
  let n=alive().find(x=>x.title===title);
  if(!n){ const now=Date.now(); n={id:now.toString(36)+Math.random().toString(36).slice(2,8),title,html:'<p><br></p>',created:now,updated:now,deleted:null}; data.notes.push(n); }
  draftLayer?.destroy(); draftLayer=null; returnTo=null; openNote(n); persist();
  closePanel(false); show(editorScreen); showMenu(); focusEnd();
});

/* ---------- Alineación (por línea; sirve también en celdas) ---------- */
const ALIGNS=['','center','right','justify'], AL_NAME={'':'izquierda',center:'centro',right:'derecha',justify:'justificado'};
const AL_PATH={'':'M3 5h14M3 9h9M3 13h14M3 17h9',center:'M3 5h14M6 9h8M3 13h14M6 17h8',right:'M3 5h14M8 9h9M3 13h14M8 17h9',justify:'M3 5h14M3 9h14M3 13h14M3 17h14'};
function alignIcon(v){
  const b=tool.querySelector('[data-cmd="align"]'); b.querySelector('path').setAttribute('d',AL_PATH[v]);
  b.setAttribute('aria-label','Alineación: '+AL_NAME[v]); b.title='Alineación: '+AL_NAME[v];
}
function alignCycle(){
  const sel=capture(); if(!sel) return; remember('block');
  const m=model(), next=ALIGNS[(ALIGNS.indexOf(m[sel.a.i].align)+1)%4];
  for(let i=sel.a.i;i<=sel.b.i;i++) m[i].align=next;
  render(m); restore(sel); touch(); afterEdit();
}

/* ---------- Tablas ---------- */
const mkCell=()=>{ const d=document.createElement('td'); d.append(document.createElement('br')); return d; };
const mkRow=n=>{ const r=document.createElement('tr'); for(let k=0;k<n;k++) r.append(mkCell()); return r; };
function putCaret(ti,r,c){
  const t=editor.children[ti], row=t?.rows[Math.min(r,t.rows.length-1)], d=row?.cells[Math.min(c,row.cells.length-1)];
  if(d) setCaret(d,d.textContent.length);
}
function cellCtx(td){
  const tr=td.parentElement, tbl=tr.parentElement.parentElement, rows=[...tbl.rows];
  return {tr,tbl,rows,ti:[...editor.children].indexOf(tbl),r:rows.indexOf(tr),c:[...tr.cells].indexOf(td),n:tr.cells.length};
}
function cellEnter(td){   /* Intro: baja; en la última fila crea otra; en una última fila vacía, sale */
  const x=cellCtx(td);
  if(x.r<x.rows.length-1) return putCaret(x.ti,x.r+1,x.c);
  if(x.rows.length>1 && [...x.tr.cells].every(d=>!d.textContent)){
    x.tr.remove(); render(model());
    const nx=editor.children[x.ti].nextElementSibling;
    return setCaret(nx.matches('table')?nx.querySelector('td'):nx.matches('ul,ol')?nx.firstElementChild:nx,0);
  }
  x.tr.after(mkRow(x.n)); render(model()); putCaret(x.ti,x.r+1,x.c);
}
function cellTab(td,back){
  const all=lines(), i=all.indexOf(td), nb=all[i+(back?-1:1)];
  if(nb?.tagName==='TD' && nb.closest('table')===td.closest('table')) return setCaret(nb,nb.textContent.length);
  if(back) return;
  const x=cellCtx(td); remember('block'); x.tr.after(mkRow(x.n)); render(model()); putCaret(x.ti,x.r+1,0); touch(); afterEdit();
}
function insertTable(grid){   /* grid: matriz de textos; sustituye una línea vacía o va después del bloque actual */
  const sel=capture(); if(!sel) return; remember('block');
  const line=lines()[sel.a.i], top=line.closest('ul,ol')||line, tbl=document.createElement('table'), tb=tbl.appendChild(document.createElement('tbody'));
  const w=Math.max(...grid.map(r=>r.length));
  for(const r of grid){ const tr=tb.appendChild(document.createElement('tr')); for(let k=0;k<w;k++){ const d=tr.appendChild(document.createElement('td')); if(r[k]) d.textContent=r[k]; else d.append(document.createElement('br')); } }
  if(line.tagName==='P' && !line.textContent) top.replaceWith(tbl); else top.after(tbl);
  const ti=[...editor.children].indexOf(tbl); render(model()); putCaret(ti,0,0);
}
function tableOp(cmd){
  const s=capture(), td=s&&lines()[s.a.i]; if(td?.tagName!=='TD') return;
  const x=cellCtx(td); let r=x.r, c=x.c; remember('block');
  if((cmd==='rowDel'&&x.rows.length===1)||(cmd==='colDel'&&x.n===1)||cmd==='tableDel'){
    const p=document.createElement('p'); p.append(document.createElement('br')); x.tbl.replaceWith(p);
    const i=lines().indexOf(p); render(model()); setCaret(lines()[i],0);
  }else{
    if(cmd==='rowAdd'){ x.tr.after(mkRow(x.n)); r++; }
    else if(cmd==='colAdd'){ x.rows.forEach(q=>q.cells[c].after(mkCell())); c++; }
    else if(cmd==='rowDel') x.tr.remove();
    else x.rows.forEach(q=>q.cells[c].remove());
    render(model()); putCaret(x.ti,r,c);
  }
  touch(); afterEdit();
}

/* ---------- Tinta: cada letra nueva se asienta ---------- */
const hasInk = typeof Highlight==='function' && window.CSS && CSS.highlights;
const inks = hasInk ? [new Highlight(),new Highlight(),new Highlight()] : [];
inks.forEach((h,i)=>CSS.highlights.set('ink'+(i+1),h));
/* Concentración: atenúa todas las líneas menos la del cursor */
const dim = hasInk ? new Highlight() : null;
if(dim){ dim.priority=-1; CSS.highlights.set('dim',dim); }
const linkHl = hasInk ? new Highlight() : null; if(linkHl) CSS.highlights.set('link',linkHl);
const findHl = hasInk ? new Highlight() : null, findCur = hasInk ? new Highlight() : null;
if(hasInk){ findHl.priority=1; findCur.priority=2; CSS.highlights.set('find',findHl); CSS.highlights.set('findcur',findCur); }
const URL_RE=/\b(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>"'.,;:!?)\]]/g;
let lkT=0;
function updateLinks(){
  linkHl.clear();
  for(const l of lines()){ const t=l.textContent; if(t.length<8) continue;
    for(const m of t.matchAll(URL_RE)){ const r=document.createRange(); r.setStart(...point(l,m.index)); r.setEnd(...point(l,m.index+m[0].length)); linkHl.add(r); } }
}
function updateFocus(){
  if(findOpen && document.activeElement!==findInput) findRun(true);
  if(!dim) return; clearTimeout(lkT); lkT=setTimeout(()=>{ updateLinks(); spellRun(); },250); dim.clear();
  if(!st.focus || reading || !inEditor()) return;
  const s=getSelection(), cur=pos(s.focusNode,s.focusOffset).i;
  lines().forEach((l,i)=>{ if(i!==cur && l.textContent){ const r=document.createRange(); r.selectNodeContents(l); dim.add(r); } });
}
/* ---------- Corrector ortográfico: Hunspell es-CO + es-MX con nspell; se carga aparte y, si falla, queda el del navegador ---------- */
const DKEY='aurea.dict.v1', DURL='https://cdn.jsdelivr.net/npm/dictionary-', WORD=/[\p{L}\p{M}]+/gu;
const spl={eng:null,loading:false,ok:new Map(),ign:new Set(),miss:[]}; let mine=new Set(), cmWord=null, lastIn=0, spT=0;
try{ mine=new Set(JSON.parse(localStorage.getItem(DKEY))||[]); }catch(e){}
const spellHl = hasInk ? new Highlight() : null; if(spellHl) CSS.highlights.set('spell',spellHl);
editor.addEventListener('input',()=>{ lastIn=performance.now(); });
async function dictTxt(u){   /* con caché propia para que funcione sin conexión tras la primera carga */
  try{ const c=await caches.open('dict-aurea'); let r=await c.match(u); if(!r){ r=await fetch(u); if(!r.ok) throw 0; await c.put(u,r.clone()); } return await r.text(); }
  catch(e){ const r=await fetch(u); if(!r.ok) throw 0; return r.text(); }
}
async function spellLoad(){
  if(spl.eng||spl.loading||!spellHl) return; spl.loading=true;
  try{
    const {default:nspell}=await import('https://esm.sh/nspell@2.1.5'), eng=[];
    for(const c of ['es-co','es-mx']){ const [a,d]=await Promise.all([dictTxt(DURL+c+'@2/index.aff'),dictTxt(DURL+c+'@2/index.dic')]); eng.push(nspell(a,d)); await wait(50); }
    mine.forEach(w=>eng.forEach(x=>x.add(w)));
    spl.eng=eng; spellSetup();
  }catch(e){ spl.loading=false; }
}
function spellSetup(){
  if(st.spell && !spl.eng) setTimeout(spellLoad,3500);          /* tras la animación de arranque */
  if(spl.eng){ editor.spellcheck=!st.spell; spellRun(); }       /* con el nuestro activo, se apaga el del navegador */
  else if(!st.spell){ spellHl?.clear(); spl.miss=[]; }
}
function spellOk(w){
  let r=spl.ok.get(w); if(r!==undefined) return r;
  r=mine.has(w)||spl.ign.has(w)||(w===w.toUpperCase()&&w.length<=5)||spl.eng.some(e=>e.correct(w)); spl.ok.set(w,r); return r;
}
function spellRun(){
  if(!spellHl) return; spellHl.clear(); spl.miss=[];
  if(!spl.eng||!st.spell||reading||screen!==editorScreen) return;
  const cs=capture(), cw=cs&&cs.a.i===cs.b.i?cs.a:null, typing=performance.now()-lastIn<3000; let held=false;
  lines().forEach((l,i)=>{
    const t=l.textContent; if(t.length<2) return;
    const urls=[...t.matchAll(URL_RE)].map(m=>[m.index,m.index+m[0].length]);
    for(const m of t.matchAll(WORD)){
      const s=m.index, e=s+m[0].length;
      if(m[0].length<2||/\d/.test(t[s-1]||'')||/\d/.test(t[e]||'')||urls.some(u=>s>=u[0]&&s<u[1])||spellOk(m[0])) continue;
      if(typing&&cw&&cw.i===i&&cw.o>=s&&cw.o<=e){ held=true; continue; }   /* no marcar la palabra que aún escribes */
      const r=document.createRange(); r.setStart(...point(l,s)); r.setEnd(...point(l,e)); spellHl.add(r); spl.miss.push({i,s,e,w:m[0]});
    }
  });
  clearTimeout(spT); if(held) spT=setTimeout(spellRun,3100);
}
function spellHit(){
  const s=capture(); if(!s||s.a.i!==s.b.i||s.a.o!==s.b.o) return null;
  return spl.miss.find(m=>m.i===s.a.i&&s.a.o>=m.s&&s.a.o<=m.e)||null;
}
function spellSug(w){ const out=[]; for(const e of spl.eng) for(const s of e.suggest(w)) if(!out.includes(s)) out.push(s); return out.slice(0,4); }
function spellAct(c){
  const hit=cmWord; cmWord=null; if(!hit) return;
  if(c==='spAdd'){ mine.add(hit.w); spl.eng.forEach(e=>e.add(hit.w)); try{ localStorage.setItem(DKEY,JSON.stringify([...mine])); }catch(e){} spl.ok.delete(hit.w); toast('«'+hit.w+'» añadida al diccionario.'); }
  else if(c==='spIgn'){ spl.ign.add(hit.w); spl.ok.delete(hit.w); }
  else{
    const w=hit.sg[+c.slice(2)]; if(!w) return;
    restore({a:{i:hit.i,o:hit.s},b:{i:hit.i,o:hit.e}}); remember('block'); insertPlain(w); touch(); return afterEdit();
  }
  spellRun();
}
let fresh=[], inking=false;
function inkIn(count){
  if(!hasInk||calm.matches||!st.ink) return;
  const s=capture(); if(!s||s.a.o<count) return;
  const line=lines()[s.a.i], r=document.createRange();
  r.setStart(...point(line,s.a.o-count)); r.setEnd(...point(line,s.a.o));
  inks[0].add(r); fresh.push({r,t:performance.now(),step:0});
  if(!inking){ inking=true; requestAnimationFrame(settle); }
}
function settle(now){
  fresh=fresh.filter(f=>{
    const step=Math.max(0,Math.floor((now-f.t)/48));
    if(step!==f.step){ inks[f.step]?.delete(f.r); inks[step]?.add(f.r); f.step=step; }
    return step<3;
  });
  inking=fresh.length>0; if(inking) requestAnimationFrame(settle);
}

/* ================= Cursor y squircle ================= */
let caretHold=false, breatheTimer=0, toolTimer=0, toolMode='dot', lastPointer=matchMedia('(pointer:coarse)').matches?'touch':'mouse', pointerHeld=false;
addEventListener('pointerdown', e => { lastPointer=e.pointerType||lastPointer; }, true);
editor.addEventListener('pointerdown', () => pointerHeld=true);
addEventListener('pointerup', () => { if(pointerHeld){ pointerHeld=false; scheduleTool(260); } });
addEventListener('pointercancel', () => pointerHeld=false);

function caretBox(){
  const s=getSelection(); if(!inEditor()) return null;
  const r=document.createRange(); r.setStart(s.focusNode,s.focusOffset); r.collapse(true);
  const p=pos(s.focusNode,s.focusOffset), line=lines()[p.i]; if(!line) return null;
  const cs=getComputedStyle(line), size=parseFloat(cs.fontSize);
  const nl=afterBreak(line,p.o,cs);
  let rect=r.getClientRects()[0], x, mid;
  if(nl){ x=nl.x; mid=nl.mid; }
  else if(rect && rect.height){ x=rect.left; mid=rect.top+rect.height/2; }
  else{
    const lr=line.getBoundingClientRect(), lh=parseFloat(cs.lineHeight);
    x=lr.left+parseFloat(cs.paddingLeft)+parseFloat(cs.borderLeftWidth); mid=lr.top+parseFloat(cs.paddingTop)+lh/2;
    if(p.o>0){
      const q=document.createRange(); q.setStart(...point(line,p.o-1)); q.setEnd(...point(line,p.o));
      const last=[...q.getClientRects()].at(-1); if(last){ x=last.right; mid=last.top+last.height/2; }
    }
  }
  const base=page.getBoundingClientRect(), h=size*1.3;
  return {x:x-base.left, y:mid-base.top-h/2, h, line, o:p.o};
}
function afterBreak(line,o,cs){   /* si el cursor sigue a un «\n», va al inicio de la línea visual siguiente */
  const tx=line.textContent; if(o<1||tx[o-1]!=='\n'||line.dataset.align) return null;
  let k=0; while(tx[o-1-k]==='\n') k++;
  const lr=line.getBoundingClientRect(), lh=parseFloat(cs.lineHeight), b=o-k-1;
  let mid=lr.top+parseFloat(cs.paddingTop)+lh/2;
  if(b>=0){ const q=document.createRange(); q.setStart(...point(line,b)); q.setEnd(...point(line,b+1)); const t=[...q.getClientRects()].at(-1); if(t) mid=t.top+t.height/2; }
  return {x:lr.left+parseFloat(cs.paddingLeft)+parseFloat(cs.borderLeftWidth), mid:mid+k*lh};
}
function hideCaret(){ caret.classList.remove('on','breathe'); }
function placeCaret(jump){
  updateFocus();
  const s=getSelection();
  if(screen!==editorScreen || document.activeElement!==editor || !inEditor() || !s.isCollapsed || caretHold || editorScreen.classList.contains('flying')) return hideCaret();   /* caretHold: la hoja aún se anima (escalada) */
  const c=caretBox(); if(!c) return hideCaret();
  const appearing=!caret.classList.contains('on');
  caret.classList.toggle('jump', !!jump||appearing);
  caret.style.height=c.h+'px';
  caret.style.transform=`translate(${c.x-1}px,${c.y}px)`;
  caret.classList.add('on');
}
function rest(){
  caret.classList.remove('breathe'); clearTimeout(breatheTimer);
  breatheTimer=setTimeout(()=>caret.classList.add('breathe'),550);
}
function keepVisible(){
  const c=caretBox(); if(!c) return;
  const top=page.getBoundingClientRect().top+c.y, sr=scroller.getBoundingClientRect();
  if(st.tw){ const d=top+c.h/2-(sr.top+sr.height*.42); if(Math.abs(d)>2) glide(scroller.scrollTop+d); return; }
  const over=top+c.h-(sr.bottom-Math.min(96,sr.height*.22)), under=sr.top+28-top;
  if(over>0) glide(scroller.scrollTop+over);
  else if(under>0) glide(scroller.scrollTop-under);
}
/* Desplazamiento propio: una nueva pulsación solo cambia el destino, no lo interrumpe */
let goal=null;
function glide(to){
  to=Math.max(0,Math.min(to,scroller.scrollHeight-scroller.clientHeight));
  if(calm.matches){ scroller.scrollTop=to; return; }
  const idle=goal===null; goal=to;
  if(idle) requestAnimationFrame(glideStep);
}
function glideStep(){
  if(goal===null) return;
  const d=goal-scroller.scrollTop;
  if(Math.abs(d)<1.5){ scroller.scrollTop=goal; goal=null; return; }
  const before=scroller.scrollTop;
  scroller.scrollTop=before+Math.sign(d)*Math.max(1,Math.abs(d)*.18);
  if(scroller.scrollTop===before){ goal=null; return; }
  requestAnimationFrame(glideStep);
}
['wheel','touchstart'].forEach(t=>scroller.addEventListener(t,()=>goal=null,{passive:true}));
function afterEdit(typing){
  placeCaret(); rest();
  requestAnimationFrame(keepVisible);   /* después del desplazamiento propio del navegador */
  hideTool(); scheduleTool(typing?1100:350);
}
function hideTool(){ clearTimeout(toolTimer); tool.classList.remove('show'); }
function scheduleTool(ms){ clearTimeout(toolTimer); toolTimer=setTimeout(()=>showTool(),ms); }
function showTool(mode){
  if(reading) return hideTool();
  const s=getSelection();
  if(screen!==editorScreen || document.activeElement!==editor || !inEditor() || composing && !s.isCollapsed || pointerHeld || editorScreen.classList.contains('flying') || app.classList.contains('panel-open') || cmOpen) return hideTool();
  const cs=capture(), inCell=!!cs && lines()[cs.a.i]?.tagName==='TD';
  toolMode = !s.isCollapsed ? 'format' : (inCell ? 'tbl' : mode==='more' ? 'more' : 'menu');
  const base=page.getBoundingClientRect(), sr=scroller.getBoundingClientRect();
  const pw=page.clientWidth, visBottom=sr.bottom-base.top, visTop=sr.top-base.top;
  const group=tool.querySelector(`[data-g="${toolMode}"]`);
  const w=toolMode==='dot'?40:group.offsetWidth+2, h=toolMode==='dot'?40:50;
  const clampX=x=>Math.max(12,Math.min(x,pw-w-12));
  let x,y;
  if(toolMode==='format'){
    const r=s.getRangeAt(0).getBoundingClientRect(); if(!r.width&&!r.height) return hideTool();
    x=clampX(r.left-base.left+r.width/2-w/2);
    const above=r.top-base.top-h-10, below=r.bottom-base.top+(lastPointer==='touch'?34:10);
    y = lastPointer==='touch' ? (below+h<visBottom?below:above) : (above>visTop?above:below);
    alignIcon(lines()[cs.a.i]?.dataset.align||'');
    ['bold','italic','underline'].forEach(c=>tool.querySelector(`[data-cmd="${c}"]`).setAttribute('aria-pressed',document.queryCommandState(c)));
  }else{
    const c=caretBox(); if(!c) return hideTool();
    if(c.y+c.h<visTop || c.y>visBottom) return hideTool();
    const atEnd=c.o>=c.line.textContent.length;
    if(toolMode==='dot' && atEnd && c.x+16+w < pw-8){ x=c.x+16; y=c.y+c.h/2-h/2; }
    else{
      x=clampX(c.x-20); y=c.y+c.h+8;
      if(y+h>visBottom) y=c.y-h-8;
    }
    if(toolMode==='menu'||toolMode==='more'){
      const type=typeOf(c.line);
      ['bullet','number','check','h','quote'].forEach(k=>tool.querySelector(`[data-g="${toolMode}"] [data-cmd="${k}"]`)?.setAttribute('aria-pressed',k===type));
      if(toolMode==='more'){
        tool.querySelector('[data-cmd="undo"]').disabled=!undoStack.length;
        tool.querySelector('[data-cmd="redo"]').disabled=!redoStack.length;
        tool.querySelector('[data-cmd="table"]').disabled=!(type==='p' && !c.line.textContent);
      }
    }
  }
  const hidden=!tool.classList.contains('show');
  if(hidden) tool.style.transitionProperty='none';
  tool.className=toolMode; tool.style.width=w+'px'; tool.style.translate=`${Math.round(x)}px ${Math.round(y)}px`;
  if(hidden){ void tool.offsetWidth; tool.style.transitionProperty=''; }
  tool.classList.add('show');
}
tool.addEventListener('pointerdown', e => e.preventDefault());
tool.addEventListener('mousedown', e => e.preventDefault());
const SC={number:'Ctrl+Mayús+7',bullet:'Ctrl+Mayús+8',check:'Ctrl+Mayús+9 · Ctrl+Intro marca',h:'Ctrl+Mayús+H',table:'Ctrl+Alt+T · en una línea vacía',image:'Ctrl+Alt+I'};
if(!coarse.matches) tool.querySelectorAll('[data-cmd]').forEach(b=>{ const k=SC[b.dataset.cmd]; if(k) b.title=b.title.replace(/ \(.*\)$/,'')+' ('+k+')'; });
function toolClick(e){
  const b=e.target.closest('button'); if(!b||b.disabled) return;
  const cmd=b.dataset.cmd;
  if(document.activeElement!==editor) editor.focus({preventScroll:true});
  if(/^sp(\d|Add|Ign)$/.test(cmd)) return spellAct(cmd);
  if(cmd==='open') return showTool('menu');
  if(cmd==='more') return showTool('more');
  if(cmd==='less') return showTool();
  if(cmd==='find') return openFind();
  if(cmd==='image'){ cmSel=capture(); return pickImage(insertImg); }
  if(cmd.startsWith('img')) return imgOp(cmd);
  if(cmd==='indent'||cmd==='outdent') return indentLines(cmd==='indent'?1:-1);
  if(cmd==='align') return alignCycle();
  if(cmd==='table'){ insertTable([['',''],['','']]); touch(); return afterEdit(); }
  if(['rowAdd','rowDel','colAdd','colDel','tableDel'].includes(cmd)) return tableOp(cmd);
  if(cmd==='undo') return undo();
  if(cmd==='redo') return redo();
  if(['bold','italic','underline'].includes(cmd)){ inline(cmd); return showTool(); }
  setType(cmd);
}
tool.addEventListener('click',toolClick);

let lastSel='';
document.addEventListener('selectionchange', () => {
  if(document.activeElement!==editor||!inEditor()) return;
  const s=capture(), key=JSON.stringify(s);
  placeCaret(); rest(); imgHandle();
  if(key===lastSel) return; lastSel=key;
  hideTool();
  scheduleTool(getSelection().isCollapsed?800:260);
});
scroller.addEventListener('click',e=>{   /* tocar el espacio vacío del cuerpo llama al teclado, con el cursor al final */
  if(reading||screen!==editorScreen||document.activeElement===editor||editor.contains(e.target)||e.target.closest('button,input,#tool,#findBar')) return;
  editor.focus({preventScroll:true}); const l=lines().at(-1); setCaret(l,l.textContent.length);
});
editor.addEventListener('focus', () => requestAnimationFrame(()=>{ placeCaret(true); rest(); scheduleTool(800); }));
editor.addEventListener('blur', () => { hideCaret(); setTimeout(imgHandle,0); setTimeout(()=>{ if(document.activeElement!==editor && !tool.contains(document.activeElement)) hideTool(); },80); });
new ResizeObserver(()=>{ imgHandle(); placeCaret(true); if(tool.classList.contains('show')) showTool(toolMode); }).observe(page);

/* ================= Notas ================= */
function openNote(n){
  if(n.kind==='board') return openBoard(n);
  if(reading) setReading(false,true);
  if(current && current!==n && !current.deleted) snapshot(current,true);
  snapshot(n);
  current=n; data.last=n.id;
  document.documentElement.dataset.card=n.kind==='card'?'on':''; boardBack.classList.toggle('show',n.kind==='card'); if(n.kind==='card') data.last=(boardOf(n)||board)?.id||data.last;
  noteTitle.value=n.title;
  editor.innerHTML=clean(n.html); render(model());
  undoStack=[]; redoStack=[]; lastKind=''; fresh=[]; inks.forEach(h=>h.clear());
  hideCaret(); hideTool(); goal=null; scroller.scrollTop=0; saveSoon(); updateWc(); setTimeout(spellRun,80);
}
noteTitle.addEventListener('input', () => { if(current){ current.title=noteTitle.value; current.updated=Date.now(); saveSoon(); } });
noteTitle.addEventListener('blur', () => { if(current && !noteTitle.value.trim()){ current.title=noteTitle.value='Sin título'; saveSoon(); } });
noteTitle.addEventListener('keydown', e => { if(e.key==='Enter' && !e.isComposing){ e.preventDefault(); editor.focus({preventScroll:true}); setCaret(lines()[0],0); } });

/* ================= Panel ================= */
let ptab='note', quietOpen=false, drawerPrepped=false, panelLayer=null, inTrash=false, inSet=false, hist=null, nmenu=null, query='', returnTo=null;
function prepList(){ inTrash=false; inSet=false; hist=null; query=''; $('search').value=''; ptab=(screen===boardScreen||current?.kind==='card')?'board':'note'; drawList(); drawerPrepped=true; }
function openPanel(fromDrag){
  const drag = fromDrag===true; if(drag) buzz(4);   /* abierto con el gesto: la lista ya se dibujó y lo pesado espera a que termine la animación */
  closeFind();
  const a=document.activeElement;
  returnTo = a===editor ? {el:editor, sel:capture()} : null;
  a?.blur?.(); hideTool(); hideCaret();
  const save=()=>{ if(current && screen===editorScreen) snapshot(current,true); persist(); };
  if(drag){ setTimeout(save,80); if(!drawerPrepped) prepList(); } else { save(); prepList(); }
  drawerPrepped=false;
  app.classList.add('panel-open'); panel.inert=false; menuBtn.setAttribute('aria-expanded','true');
  [titleScreen,editorScreen,boardScreen,menuBtn,homeBtn,readBtn,readFind,boardBack].forEach(x=>x.inert=true);
  panelLayer=closeLayer(()=>closePanel(true));
  if(lastPointer!=='touch') $('closeBtn').focus({preventScroll:true});
  if(!calm.matches && !quietOpen && !drag) [...list.children].slice(0,10).forEach((r,i)=>r.animate([{opacity:0,transform:'translateX(-14px)'},{opacity:1,transform:'none'}],{duration:520,delay:90+i*35,easing:'cubic-bezier(.32,.72,0,1)',fill:'backwards'}));
}
function closePanel(giveBack){
  if(!app.classList.contains('panel-open')) return;
  closeNmenu(); panelLayer?.destroy(); panelLayer=null;
  app.classList.remove('panel-open'); panel.inert=true; menuBtn.setAttribute('aria-expanded','false');
  menuBtn.inert=false; boardBack.inert=false; homeBtn.inert=false; readBtn.inert=false; readFind.inert=false; screen.inert=false; panel.style.transform='';
  if(giveBack && returnTo && screen===editorScreen){ if(lastPointer!=='touch') editor.focus({preventScroll:true}); restore(returnTo.sel); }   /* en táctil el teclado vuelve al tocar el cuerpo */
  returnTo=null;
}
const fmtHour=new Intl.DateTimeFormat('es-CO',{hour:'numeric',minute:'2-digit'}), fmtDay=new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short'});
const when = t => {
  const d=new Date(t), today=new Date(); const day=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((day(today)-day(d))/864e5);
  if(diff===0) return fmtHour.format(d);
  if(diff===1) return 'Ayer';
  return fmtDay.format(d);
};
function preview(html){ return plain(html).slice(0,90) || 'Sin texto'; }
function el(tag,cls,text){ const x=document.createElement(tag); if(cls) x.className=cls; if(text!=null) x.textContent=text; if(tag==='button') x.type='button'; return x; }
const GEAR_SVG=$('setToggle').querySelector('svg').outerHTML;
/* Al abrir Ajustes el engranaje da una vuelta que se va frenando hasta asentarse junto al título */
function gearTurn(){
  const g=$('panelName').querySelector('.gear'); if(!g||calm.matches) return;
  g.animate([{transform:'rotate(-360deg) scale(.55)',opacity:0},{transform:'rotate(0deg) scale(1)',opacity:1}],{duration:1100,easing:'cubic-bezier(.22,1,.36,1)'});
}
const ICON_TRASH=$('trashToggle').querySelector('svg').outerHTML;
const ICON_PIN='<svg viewBox="0 0 20 20" fill="currentColor" stroke="none"><path d="M7 3h6l-.8 5.2 2.3 2.3V12H10.8v5H9.200v-5H5.500v-1.500l2.300-2.300z"/></svg>';
const ICON_DOTS='<svg viewBox="0 0 20 20"><path d="M5 10h.01M10 10h.01M15 10h.01" stroke-width="2.6"/></svg>';
const fold = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const plainMemo=new Map();
const plain = html => {
  let r=plainMemo.get(html); if(r!==undefined) return r;
  r=[...new DOMParser().parseFromString(html,'text/html').body.querySelectorAll('p,h2,li,td,blockquote')].map(x=>x.textContent.trim()).filter(Boolean).join(' · ');
  if(plainMemo.size>1500) plainMemo.clear(); plainMemo.set(html,r); return r;
};
function snip(n,q){
  const t=plain(n.html), i=fold(t).indexOf(q);
  if(i<0) return preview(n.html);
  return (i>24?'…':'')+t.slice(Math.max(0,i-24),i+66);
}
function drawList(){
  const sub=inTrash||inSet||!!hist, q=sub?'':fold(query.trim());
  const hasB=alive().some(n=>n.kind==='board'), hasN=alive().some(n=>n.kind!=='board'), both=hasB&&hasN&&!sub;
  $('tabs').hidden=!both; if(both) $('tabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===ptab));
  const notes=inTrash?trashed():alive().filter(n=>q?fold(n.title+' '+plain(n.html)).includes(q):(!both||(n.kind==='board')===(ptab==='board'))).sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0));
  { const pn=$('panelName'); pn.textContent=inSet?'Ajustes':hist?'Historial':inTrash?'Papelera':(both&&!q&&ptab==='board')?'Tableros':'Notas';
    if(inSet){ const g=el('i','gear'); g.setAttribute('aria-hidden','true'); g.innerHTML=GEAR_SVG; pn.prepend(g); } }
  $('newBtn').hidden=sub; $('todayBtn').hidden=sub; $('searchBox').hidden=sub; $('trashBack').hidden=!sub; $('panelFoot').hidden=sub;
  $('trashLabel').textContent=trashed().length?`Papelera (${trashed().length})`:'Papelera';
  closeNmenu(); list.replaceChildren();
  if(inSet) return drawSettings();
  if(hist) return drawHistory();
  if(!notes.length){ list.append(el('p','empty',inTrash?'La papelera está vacía.':q?'Sin resultados.':'Aquí aparecerán tus notas.')); return; }
  if(inTrash) list.append(el('p','note-local','Se vacía sola a los 30 días.'));
  for(const n of notes){
    const row=el('div','row'+(!inTrash&&screen===editorScreen&&n===current?' current':''));
    const open=el(inTrash?'div':'button','open'); row.dataset.id=n.id;
    const tt=el('b'); if(n.pinned&&!inTrash){ const pi=el('i','pin'); pi.innerHTML=ICON_PIN; tt.append(pi); } if(n.kind==='board'){ const bi=el('i','pin'); bi.innerHTML=ICON_BOARD; tt.append(bi); } tt.append(n.title||'Sin título');
    open.append(tt, el('small','',`${when(n.updated)}   ${q?snip(n,q):n.kind==='board'?`Tablero · ${n.cards.length} ${n.cards.length===1?'tarjeta':'tarjetas'}`:preview(n.html)}`));
    row.append(open);
    if(inTrash){
      const back=el('button','icon-btn restore','Restaurar');
      back.onclick=()=>exitRow(n.id,()=>{ n.deleted=null; n.updated=Date.now(); persist(n); drawList(); });
      const kill=el('button','icon-btn'); kill.innerHTML=ICON_TRASH; kill.setAttribute('aria-label',`Eliminar «${n.title}» para siempre`);
      let armed=0;
      kill.onclick=()=>{
        if(!armed){ kill.className='icon-btn confirm'; kill.textContent='¿Eliminar?'; armed=setTimeout(()=>drawList(),3000); return; }
        clearTimeout(armed); exitRow(n.id,()=>{ data.notes=data.notes.filter(x=>x!==n); delete vers[n.id]; saveVers(); markPurged(n.id); persist(); drawList(); });
      };
      row.append(back,kill);
    }else{
      open.onclick=()=>{
        if(n.kind==='board'){ draftLayer?.destroy(); draftLayer=null; returnTo=null; closePanel(false); openBoard(n); return; }
        const same=n===current && screen===editorScreen;
        if(!same){ draftLayer?.destroy(); draftLayer=null; returnTo=null; openNote(n); }
        closePanel(same); if(!same){ show(editorScreen); showMenu(); }
      };
      if(n.kind==='board'){ if(n.cards.some(c=>c.due&&!c.done)) row.append(boardBadge()); } else if(n.due) row.append(dueBadge(n));
      const more=el('button','icon-btn del'); more.innerHTML=ICON_DOTS; more.setAttribute('aria-label',`Más acciones de «${n.title}»`);
      more.onclick=()=>openNmenu(n,more);
      row.append(more);
    }
    list.append(row);
  }
}
function remove(n){ if(app.classList.contains('panel-open')) return exitRow(n.id,()=>doRemove(n)); doRemove(n); }
function doRemove(n){
  const was=n===current, onBoard=n===board&&screen===boardScreen;
  n.deleted=Date.now();
  if(onBoard){
    returnTo=null; board=null; const o=alive()[0]; closePanel(false);
    if(!o){ data.last=null; newDraft(); } else if(o.kind==='board') openBoard(o); else { openNote(o); show(editorScreen); showMenu(); }
  }else if(was){
    returnTo=null;
    const other=alive().find(x=>x.kind!=='board');
    if(other){ if(screen===editorScreen) openNote(other); else current=null; }
    else { current=null; data.last=null; closePanel(false); newDraft(); }
  }
  persist(n); if(app.classList.contains('panel-open')) drawList();
  toast('Nota movida a la papelera', ()=>{
    n.deleted=null; n.updated=Date.now(); persist(n);
    if(onBoard){ draftLayer?.destroy(); draftLayer=null; closePanel(false); openBoard(n); }
    else if(was){ draftLayer?.destroy(); draftLayer=null; openNote(n); show(editorScreen); showMenu(); app.classList.contains('panel-open') && (editorScreen.inert=true); }
    if(app.classList.contains('panel-open')) drawList();
  });
}
menuBtn.addEventListener('click', openPanel);
$('closeBtn').addEventListener('click', ()=>closePanel(true));
$('scrim').addEventListener('click', ()=>closePanel(true));
$('newBtn').addEventListener('click', e=>popMenu([['Nota',()=>{ returnTo=null; closePanel(false); newDraft(); }],['Tablero',newBoard]],e.currentTarget,panel));
$('trashToggle').addEventListener('click', ()=>swap(()=>{ inTrash=true; drawList(); }));
$('trashBack').addEventListener('click', ()=>swap(()=>{ inTrash=false; inSet=false; hist=null; drawList(); },-1));
$('setToggle').addEventListener('click', ()=>{
  const ic=$('setToggle').querySelector('svg');   /* el del pie arranca el giro y el del título lo recoge */
  if(!calm.matches) ic.animate([{transform:'rotate(0deg)'},{transform:'rotate(110deg)'}],{duration:180,easing:'ease-in'});
  swap(()=>{ inSet=true; drawList(); gearTurn(); });
});
$('tabs').addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b||b.dataset.t===ptab) return; const t=b.dataset.t; swap(()=>{ ptab=t; drawList(); }, t==='board'?1:-1); });
$('search').addEventListener('input', e=>{ query=e.target.value; drawList(); });
$('search').addEventListener('keydown', e=>{ if(e.key==='Escape' && e.target.value){ e.stopPropagation(); e.target.value=''; query=''; drawList(); } });

/* ---------- Ajustes (vista del panel) ---------- */
const picker=document.createElement('input'); picker.type='file'; picker.accept='.json,application/json'; picker.hidden=true; app.append(picker);
/* Espacio que ocupan las notas en el navegador (se mide en segundo plano; se muestra la última medida) */
let usageMsg='';
function measureUsage(){
  if(useIDB && navigator.storage?.estimate){
    const prevMsg=usageMsg;
    navigator.storage.estimate().then(e=>{ const mb=(e.usage||0)/1e6, q=(e.quota||0)/1e6;
      usageMsg=`Espacio usado: ${mb.toFixed(1).replace('.',',')} MB`+(q?` de ${q>=1000?(q/1000).toFixed(1).replace('.',',')+' GB':Math.round(q)+' MB'} disponibles`:'')+(q&&mb>q*.8?'. Casi lleno: exporta una copia o quita imágenes.':'');
      if(inSet && usageMsg!==prevMsg) drawList(); }).catch(()=>{});
    return;
  }
  try{ let n=0; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); n+=k.length+(localStorage.getItem(k)||'').length; }
    const mb=n/1e6; usageMsg=`Espacio usado: ${mb.toFixed(1).replace('.',',')} MB de ~5 MB`+(mb>4?'. Casi lleno: exporta una copia o quita imágenes.':''); }catch(e){}
}
const usageText=()=>{ measureUsage(); return usageMsg; };
function drawSettings(){
  const box=el('div','set');
  const seg=(title,key,opts)=>{
    const w=el('div'), g=el('div','seg'); w.append(el('h3','',title)); g.setAttribute('role','group'); g.setAttribute('aria-label',title);
    for(const [v,label,css,name] of opts){
      const b=el('button','',label); if(css) b.style.cssText=css; if(name) b.setAttribute('aria-label',name);
      b.setAttribute('aria-pressed',st[key]===v);
      b.onclick=()=>{ st[key]=v; saveSt(); applySt(); [...g.children].forEach((c,i)=>c.setAttribute('aria-pressed',opts[i][0]===v)); };
      g.append(b);
    }
    w.append(g); return w;
  };
  const sw=(label,hint,key)=>{
    const b=el('button','sw'), t=el('span'); t.append(label,el('small','',hint)); b.append(t,el('i'));
    b.setAttribute('role','switch'); b.setAttribute('aria-checked',st[key]);
    b.onclick=()=>{ st[key]=!st[key]; b.setAttribute('aria-checked',st[key]); saveSt(); applySt(); };
    return b;
  };
    const act=(label,hint,fn)=>{ const b=el('button','sw'), t=el('span'); t.append(label,el('small','',hint)); b.append(t); b.onclick=fn; return b; };
  /* ---- 3.2 · Botones de Google ---- */
  const cloud = window.__aureaCloud;
  const cloudBtn = el('button', 'cloud-btn'); cloudBtn.innerHTML='<svg viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>'; cloudBtn.append(el('span','',cloud?.user ? (cloud.user.email||'Google') : 'Conectar con Google'));
  cloudBtn.title = cloud?.user ? 'Sincronizar ahora' : 'Conectar con Google';
  cloudBtn.onclick = async () => {
    if (!cloud) return;
    if (cloud.user) { if (!cloud.ready) { toast('Esperando conexión con la nube…'); return; } await cloud.flush(data.notes); toast(cloud.status); }
    else {
      try { await cloud.login(); toast('Cuenta de Google conectada.'); }
      catch (err) { toast('Error al iniciar sesión: ' + (err?.code || 'revisa el dominio')); }
    }
  };
  const logoutBtn = cloud?.user ? el('button', 'cloud-link', 'Cerrar sesión') : null;
  if (logoutBtn) logoutBtn.onclick = async () => { await cloud.logout(); toast('Sesión cerrada.'); if (inSet) drawList(); };
  /* ---- Fin 3.2 ---- */
  box.append(
    cloudBtn, ...(cloud?.user?[el('small','cloud-st',cloud.status)]:[]), ...(logoutBtn?[logoutBtn]:[]),
    seg('Iluminación','theme',[['auto','Auto','','Automática'],['light','Clara'],['dark','Oscura'],['vela','Vela']]),
    seg('Lectura','font',[['aurea','Clásica','font-family:var(--brand)'],['sans','Sans','font-family:Arial,Helvetica,sans-serif'],['humanist','Humanista','font-family:"EB Garamond",Garamond,serif;font-size:15.5px']]),
    seg('Tamaño de letra','size',[[0,'A','font-size:12px','Pequeño'],[1,'A','font-size:15px','Mediano'],[2,'A','font-size:18px','Grande'],[3,'A','font-size:21px','Muy grande']]),
    el('h3','','Escritura'),
    sw('Modo enfoque','Atenúa todo salvo lo que estás escribiendo','focus'),
    sw('Máquina de escribir','Mantiene la línea activa a media altura','tw'),
    sw('Tinta que se desvanece','Las palabras nuevas aparecen con suavidad','ink'),
    sw('Contador de palabras','Muestra cuántas palabras tiene la nota','count'),
    sw('Corrector ortográfico','Subraya errores (español de Colombia y México)','spell'),
    seg('Al abrir','start',[['last','Última nota'],['new','Nota nueva']]),
    el('h3','','Copias'),
    act('Exportar todas las notas', st.lastBackup?`Última copia: ${when(st.lastBackup)}`:'Descarga un archivo .json con todo', exportAll),
    act('Importar una copia','Añade o actualiza notas desde un archivo .json',()=>picker.click()),
    act('Exportar esta nota (.md)','Como Markdown',()=>{ if(!current) return toast('Abre una nota primero.'); exportNote(); }),
    act('Guardar esta nota como PDF','Abre el diálogo de impresión',()=>{ if(!current) return toast('Abre una nota primero.'); closePanel(false); exportPdf(); }),
    el('p','note-local',usageText())
  );
  list.append(box);
}
async function saveFile(name,type,text){
  const f=new File([text],name,{type});
  try{ if(lastPointer==='touch' && navigator.canShare?.({files:[f]})){ await navigator.share({files:[f]}); return true; } }
  catch(e){ if(e.name==='AbortError') return false; }
  const a=document.createElement('a'); a.href=URL.createObjectURL(f); a.download=name; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000); return true;
}
async function exportAll(){
  touch(); persist();
  const out={app:'aurea',version:1,exported:Date.now(),last:data.last,notes:data.notes};
  if(await saveFile(`aurea-${new Date().toISOString().slice(0,10)}.json`,'application/json',JSON.stringify(out))){
    st.lastBackup=Date.now(); saveSt(); toast('Copia exportada.'); if(inSet) drawList();
  }
}
function mdOf(n){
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
function exportPdf(){   /* imprime solo la nota: en el diálogo, «Guardar como PDF» */
  if(!current) return; touch();
  const sheet=$('sheet'), h=document.createElement('h1'); h.textContent=current.title;
  sheet.innerHTML=clean(current.html); sheet.prepend(h);
  const old=document.title; document.title=current.title;
  addEventListener('afterprint',()=>{ document.title=old; sheet.replaceChildren(); },{once:true});
  setTimeout(()=>print(),60);
}
async function exportNote(){
  if(!current) return; touch();
  const name=(current.title.replace(/[\\/:*?"<>|]+/g,'').trim().slice(0,60)||'nota')+'.md';
  if(await saveFile(name,'text/markdown',mdOf(current))) toast('Nota exportada.');
}
picker.addEventListener('change', async()=>{
  const f=picker.files[0]; picker.value=''; if(!f) return;
  let d; try{ d=JSON.parse(await f.text()); }catch(e){}
  if(!d || d.app!=='aurea' || !Array.isArray(d.notes)) return toast('Ese archivo no es una copia de AUREa.');
  touch();
  const prev=JSON.stringify(data.notes), prevLast=data.last, cid=current?.id;
  const num=v=>Number.isFinite(v)?v:0, stamp=n=>Math.max(num(n.updated),num(n.deleted));
  let add=0, upd=0;
  for(const x of d.notes){
    if(!x || typeof x.id!=='string' || typeof x.html!=='string') continue;
    const inc={id:x.id.slice(0,40), title:String(x.title||'Sin título').slice(0,140), html:clean(x.html), created:num(x.created)||Date.now(), updated:num(x.updated)||Date.now(), deleted:num(x.deleted)||null, pinned:!!x.pinned, due:num(x.due)||null, dueT:!!x.dueT, kind:x.kind==='board'?'board':undefined, cards:x.kind==='board'?cleanCards(x.cards):undefined};
    const mine=data.notes.find(n=>n.id===inc.id);
    if(!mine){ data.notes.push(inc); add++; }
    else if(stamp(inc)>stamp(mine)){ Object.assign(mine,inc); upd++; }
  }
  if(!add && !upd) return toast('No había nada nuevo que importar.');
  if(current?.deleted){ const o=alive()[0]; if(o) openNote(o); else { current=null; data.last=null; closePanel(false); newDraft(); } }
  else if(current && screen===editorScreen && editor.innerHTML!==clean(current.html)) openNote(current);
  persist(); drawList();
  toast(`Importadas ${add}, actualizadas ${upd}.`, ()=>{
    data.notes=JSON.parse(prev); data.last=prevLast; current=data.notes.find(n=>n.id===cid)||null;
    if(current && !current.deleted && screen===editorScreen) openNote(current);
    persist(); if(app.classList.contains('panel-open')) drawList();
  });
});

/* ---------- Gesto del panel: sigue al dedo y se asienta con la inercia del gesto ---------- */
/* Un solo controlador para abrir (desde el borde izquierdo) y cerrar (sobre el panel o el velo).
   El panel acompaña al dedo, y al soltar decide por posición y velocidad y se asienta desde donde está. */
const scrimEl=$('scrim');
const dr={mode:null,id:-1,x0:0,y0:0,xl:0,on:false,p:0,D:0,travel:1,pts:[],raf:0,busy:false,lastDrag:-1e9};
const drPos=p=>{ panel.style.transform=`translate3d(${(p-1)*dr.D}px,0,0)`; scrimEl.style.opacity=p; };
function drVel(){   /* px/ms sobre los últimos ~90 ms: la velocidad real del dedo, no la del último evento */
  const a=dr.pts, n=a.length; if(n<2) return 0;
  const l=a[n-1]; let f=a[0]; for(const q of a){ if(l.t-q.t<=90){ f=q; break; } }
  return l.t>f.t ? (l.x-f.x)/(l.t-f.t) : 0;
}
function drEnd(cancel){
  if(!dr.mode) return;
  const m=dr.mode, was=dr.on, v=cancel?0:drVel();
  cancelAnimationFrame(dr.raf); dr.raf=0; dr.mode=null; dr.on=false; dr.pts.length=0;
  if(!was) return;
  dr.lastDrag=performance.now();
  const p=dr.p, D=dr.D;
  let open;
  if(cancel) open = m==='close';                       /* gesto interrumpido: vuelve a donde estaba */
  else if(m==='open') open = v>.32 || (v>-.32 && p>.42);
  else open = !(v<-.28 || (v<.28 && p<.86));           /* cerrar: basta un empujón corto o un flick */
  const to=open?1:0, dist=Math.abs(to-p)*D;
  /* La curva arranca con la velocidad que llevaba el dedo: quieto, sale suave; en un flick, sigue a esa velocidad */
  const vt=Math.max(0, open ? v : -v);                                   /* px/ms hacia donde va a asentarse */
  const dur=calm.matches||dist<1 ? 0 : Math.round(Math.min(520,Math.max(180,dist/Math.max(vt*.7,.38))));
  const y1=dur?Math.min(.9,vt*dur/dist*.3):0;
  const opts={duration:dur,easing:`cubic-bezier(.3,${y1.toFixed(3)},.15,1)`,fill:'forwards'};
  dr.busy=true;
  const pa=panel.animate([{transform:`translate3d(${(p-1)*D}px,0,0)`},{transform:`translate3d(${(to-1)*D}px,0,0)`}],opts);
  const sa=scrimEl.animate([{opacity:p},{opacity:to}],opts);
  pa.onfinish=()=>{ pa.cancel(); sa.cancel(); panel.style.transform=''; panel.style.visibility=''; scrimEl.style.cssText=''; panel.classList.remove('dragging'); dr.busy=false; };
  /* el estado real cambia al soltar; la animación solo lo acompaña */
  if(m==='open' && open) openPanel(true);
  else if(m==='close' && !open) closePanel(true);
}
app.addEventListener('pointerdown', e => {
  if(dr.mode && e.pointerId!==dr.id){ drEnd(true); return; }   /* segundo dedo: es un pellizco, no un gesto */
  if(e.pointerType==='mouse' || !e.isPrimary || dr.busy || screen===welcome) return;
  if(app.classList.contains('panel-open')){
    if(!e.target.closest('#panel,#scrim')) return;
    dr.mode='close';
  }else{
    if(findOpen || dpOpen || cmOpen) return;
    if(e.clientX<12 || e.clientX>150 || e.target.closest('#tool,#findBar,#toast,#duePill,#dp,.card')) return;   /* el borde exacto es del sistema */
    const g=getSelection(); if(inEditor() && g.rangeCount && !g.isCollapsed) return;
    dr.mode='open';
  }
  dr.id=e.pointerId; dr.x0=e.clientX; dr.y0=e.clientY; dr.on=false; dr.pts=[{t:e.timeStamp,x:e.clientX}];
});
app.addEventListener('pointermove', e => {
  if(!dr.mode || e.pointerId!==dr.id) return;
  const dx=e.clientX-dr.x0, dy=e.clientY-dr.y0, a=dr.pts; a.push({t:e.timeStamp,x:e.clientX}); if(a.length>8) a.shift();
  if(!dr.on){
    if(dx*dx+dy*dy<36) return;                                   /* 8 px de holgura antes de decidir */
    const ok = dr.mode==='open' ? (dx>0 && dx>=Math.abs(dy)*.9) : (dx<0 && -dx>=Math.abs(dy)*.9);
    if(!ok){ dr.mode=null; return; }                             /* vertical o en sentido contrario: no es de este gesto */
    dr.on=true; dr.xl=e.clientX; dr.D=panel.offsetWidth+60;      /* el panel espera 60 px fuera de la pantalla */
    panel.classList.add('dragging'); panel.style.visibility='visible';
    if(dr.mode==='open'){
      dr.p=0; dr.travel=Math.max(150,(dr.D-52-dr.xl)*.82);       /* el borde del panel queda más o menos bajo el dedo */
      scrimEl.style.cssText='visibility:visible;transition:none'; drawerPrepped=false;
      requestAnimationFrame(()=>requestAnimationFrame(prepList)); /* la lista se dibuja tras el primer cuadro, sin frenar el arranque */
    }else{ dr.p=1; dr.travel=dr.D; scrimEl.style.cssText='transition:none'; }
    try{ app.setPointerCapture(e.pointerId); }catch(_){}
  }
  const r=dr.mode==='open' ? (e.clientX-dr.xl)/dr.travel : 1+(e.clientX-dr.xl)/dr.travel;
  dr.p=Math.min(1,Math.max(0,r));
  if(!dr.raf) dr.raf=requestAnimationFrame(()=>{ dr.raf=0; if(dr.on) drPos(dr.p); });
});
app.addEventListener('pointerup', e => { if(e.pointerId===dr.id) drEnd(false); });
app.addEventListener('pointercancel', e => { if(e.pointerId===dr.id) drEnd(true); });
addEventListener('click', e => { if(performance.now()-dr.lastDrag<350){ e.stopPropagation(); e.preventDefault(); } }, true);   /* soltar tras arrastrar no debe «pulsar» lo de debajo */

/* ---------- Avisos de vencimiento: una píldora anuncia lo que vence en las próximas 48 h (una vez al día por elemento) ---------- */
const ICON_NOTE='<svg viewBox="0 0 20 20"><path d="M6 2.800h5.800l3.700 3.700v9.200a1.500 1.500 0 0 1-1.500 1.500H6a1.500 1.500 0 0 1-1.500-1.500V4.300A1.500 1.500 0 0 1 6 2.800z"/><path d="M11.800 2.800v3.700h3.700M7.500 10h5M7.500 13h3"/></svg>';
const DUE_WIN=48*36e5, DUE_SEEN='aurea.dueSeen', pillEl=$('duePill');
let dueQ=[], dueBusy=false, dueT=0, dueCur=null, pillY=null;
const clip=(s,n=70)=>{ s=String(s||'').replace(/\s+/g,' ').trim(); return s.length>n?s.slice(0,n-1).trimEnd()+'…':s; };
const dueKey=it=>it.o.id+':'+it.o.due;
function dueItems(){
  const now=Date.now(), soon=o=>o.due&&!o.deleted&&o.due>=now&&o.due-now<=DUE_WIN, out=[];
  for(const n of alive()){
    if(n.kind==='board'){ if(soon(n)) out.push({o:n,b:n,k:'board'}); for(const c of n.cards||[]) if(!c.done&&soon(c)) out.push({o:c,b:n,k:'card'}); }
    else if(soon(n)) out.push({o:n,k:'note'});
  }
  return out.sort((a,b)=>a.o.due-b.o.due);
}
function dueParts(it){
  const o=it.o;
  if(it.k==='card') return [o.shape==='task'?'La Tarea ':o.shape==='tab'?'La Pestaña ':'La Tarjeta ', clip(o.title||plain(o.html).split(' · ')[0]||'sin título'), ' está por vencer'];
  return ['', clip(o.title||'Sin título'), ' está por vencer'];
}
function dueWhen(o){
  const d=daysTo(o.due), t=o.dueT?new Date(o.due).toLocaleTimeString('es-CO',{hour:'numeric',minute:'2-digit'}):'';
  return (d<=0?'Vence hoy':d===1?'Vence mañana':'Vence en '+d+' días')+(t?' · '+t:'');
}
function dueCheck(){
  try{
    if(screen===welcome){ setTimeout(dueCheck,2500); return; }
    let seen={}; try{ seen=JSON.parse(localStorage.getItem(DUE_SEEN))||{}; }catch(_){}
    const today=dayOf(new Date()), add=dueItems().filter(it=>seen[dueKey(it)]!==today&&!dueQ.some(q=>dueKey(q)===dueKey(it))&&(!dueCur||dueKey(dueCur)!==dueKey(it)));
    if(add.length){ dueQ.push(...add.slice(0,5)); dueNext(); }
  }catch(_){}
}
function dueNext(){
  if(dueBusy||!dueQ.length) return; const it=dueQ.shift(); dueBusy=true; dueCur=it;
  let seen={}; try{ seen=JSON.parse(localStorage.getItem(DUE_SEEN))||{}; }catch(_){}
  const today=dayOf(new Date()); seen[dueKey(it)]=today; for(const k in seen) if(seen[k]<today-3*864e5) delete seen[k];
  try{ localStorage.setItem(DUE_SEEN,JSON.stringify(seen)); }catch(_){}
  const [a,t,z]=dueParts(it), hd=pillEl.querySelector('.dp-h'), b=document.createElement('b'); b.textContent=t; hd.replaceChildren(Object.assign(document.createElement('span'),{textContent:a}),b,Object.assign(document.createElement('span'),{textContent:z}));
  pillEl.querySelector('.dp-ic').innerHTML=it.k==='note'?ICON_NOTE:ICON_BOARD; pillEl.querySelector('.dp-s').textContent=dueWhen(it.o);
  pillEl.setAttribute('aria-label',hd.textContent); void pillEl.offsetWidth; pillEl.classList.add('show'); buzz([8,40,8]);
  dueT=setTimeout(dueHide,5600);
}
function dueHide(){ clearTimeout(dueT); pillEl.classList.remove('show'); setTimeout(()=>{ dueBusy=false; dueCur=null; dueNext(); },750); }
function dueOpen(it){
  closePanel(false);
  if(it.k==='note'){ openNote(it.o); show(editorScreen); showMenu(); focusEnd(); }
  else{ openBoard(it.b); if(it.k==='card') requestAnimationFrame(()=>{ select(it.o); cardEl(it.o)?.scrollIntoView({block:'center',inline:'center',behavior:calm.matches?'auto':'smooth'}); }); }
}
pillEl.addEventListener('pointerenter',e=>{ if(e.pointerType==='mouse') clearTimeout(dueT); });
pillEl.addEventListener('pointerleave',e=>{ if(e.pointerType==='mouse'&&pillEl.classList.contains('show')) dueT=setTimeout(dueHide,2200); });
pillEl.addEventListener('pointerdown',e=>{ pillY=e.clientY; });
pillEl.addEventListener('pointercancel',()=>{ pillY=null; });
pillEl.addEventListener('pointerup',e=>{ if(pillY===null) return; const up=pillY-e.clientY>14, it=dueCur; pillY=null; dueHide(); if(!up&&it) dueOpen(it); });   /* deslizar hacia arriba la descarta; tocarla abre el elemento */
setTimeout(dueCheck,3500); setInterval(dueCheck,5*6e4); document.addEventListener('visibilitychange',()=>{ if(!document.hidden) setTimeout(dueCheck,600); });

/* ---------- Fecha límite ---------- */
const dayOf=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
const daysTo=t=>Math.round((dayOf(new Date(t))-dayOf(new Date()))/864e5);
const ICON_CLOCK='<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/><path d="M10 6.6V10l2.4 1.7"/></svg>';
function dueBadge(o,muted){   /* verde: lejos · amarillo: a medias · rojo: ≤ 2 días o vencida */
  const d=daysTo(o.due), b=el('span','due '+(muted?'dn':d<=2?'dr':d<=6?'dy':'dg')); b.innerHTML=ICON_CLOCK; b.append(d<0?'−'+(-d):String(d));
  b.title='Vence '+new Date(o.due).toLocaleString('es-CO',{weekday:'short',day:'numeric',month:'short',...(o.dueT?{hour:'numeric',minute:'2-digit'}:{})});
  return b;
}
function boardBadge(){ const b=el('span','due dn'); b.innerHTML=ICON_CLOCK; b.title='Tiene tarjetas con fecha límite'; return b; }
const dpEl=document.createElement('div'); dpEl.id='dp';
dpEl.innerHTML='<div class="dp-box" role="dialog" aria-modal="true" aria-label="Fecha límite"><div class="dp-head"><button type="button" class="icon-btn" data-m="-1" aria-label="Mes anterior"><svg viewBox="0 0 20 20"><path d="M12 4.500L6.500 10l5.500 5.500"/></svg></button><b class="dp-m"></b><button type="button" class="icon-btn" data-m="1" aria-label="Mes siguiente"><svg viewBox="0 0 20 20"><path d="M8 4.500L13.500 10 8 15.500"/></svg></button></div><div class="dp-wd"></div><div class="dp-grid"></div><div class="dp-time"><span>Hora</span><div class="dp-tv"></div></div><div class="dp-act"><button type="button" class="dp-clear">Quitar</button><button type="button" class="dp-ok">Listo</button></div></div>';
app.append(dpEl);
const dpM=dpEl.querySelector('.dp-m'), dpGrid=dpEl.querySelector('.dp-grid'), dpTv=dpEl.querySelector('.dp-tv');
dpEl.querySelector('.dp-wd').innerHTML=['L','M','X','J','V','S','D'].map(d=>`<span>${d}</span>`).join('');
let dp=null, dpOpen=false, dpLayer=null;
function dpDraw(){
  dpM.textContent=dp.m.toLocaleDateString('es-CO',{month:'long',year:'numeric'});
  const y=dp.m.getFullYear(), mo=dp.m.getMonth(), off=(new Date(y,mo,1).getDay()+6)%7, today=dayOf(new Date()), frag=document.createDocumentFragment();
  for(let i=0;i<42;i++){
    const d=new Date(y,mo,1-off+i), b=el('button','',String(d.getDate()));
    if(d.getMonth()!==mo) b.classList.add('out'); if(dayOf(d)===today) b.classList.add('today');
    b.setAttribute('aria-pressed',!!dp.s&&dayOf(d)===dayOf(dp.s)); b.setAttribute('aria-label',d.toLocaleDateString('es-CO',{weekday:'long',day:'numeric',month:'long'}));
    b.onclick=()=>{ dp.s=d; if(d.getMonth()!==mo) dp.m=new Date(d.getFullYear(),d.getMonth(),1); dpDraw(); };
    frag.append(b);
  }
  dpGrid.replaceChildren(frag);
}
function openDue(o,done){
  closeNmenu(); const b=o.due?new Date(o.due):new Date(), p=x=>String(x).padStart(2,'0');
  dp={o,done,m:new Date(b.getFullYear(),b.getMonth(),1),s:o.due?b:null}; dp.t=o.due&&o.dueT?b.getHours()*60+b.getMinutes():null; dpTDraw();
  dpDraw(); dpOpen=true; dpEl.classList.add('show'); dpLayer?.destroy(); dpLayer=closeLayer(dpClose);
}
function dpClose(){ if(!dpOpen) return; dpOpen=false; dpEl.classList.remove('show'); dpLayer?.destroy(); dpLayer=null; }
function dpApply(clear){
  const o=dp.o;
  if(clear){ o.due=null; o.dueT=false; }
  else{ if(!dp.s) return toast('Elige un día.'); const t=dp.t, h=t==null?23:t/60|0, m=t==null?59:t%60; o.due=new Date(dp.s.getFullYear(),dp.s.getMonth(),dp.s.getDate(),h,m).getTime(); o.dueT=t!=null; }
  const cb=dp.done; dpClose(); cb();
}
function dpTDraw(){
  const t=dp.t, ch=(a,d,l)=>`<button type="button" data-a="${a}" data-d="${d}" aria-label="${l}"><svg viewBox="0 0 20 20"><path d="${d>0?'M5 12.5l5-5 5 5':'M5 7.5l5 5 5-5'}"/></svg></button>`;
  if(t==null){ dpTv.innerHTML='<button type="button" class="tadd" data-a="add">Añadir hora</button>'; return; }
  const h=(t/60|0)%12||12, m=t%60, pm=t>=720;
  dpTv.innerHTML=`<div class="tc">${ch('h',1,'Más horas')}<b>${h}</b>${ch('h',-1,'Menos horas')}</div><i>:</i><div class="tc">${ch('m',1,'Más minutos')}<b>${String(m).padStart(2,'0')}</b>${ch('m',-1,'Menos minutos')}</div><div class="seg"><button type="button" data-a="p" aria-pressed="${!pm}">a. m.</button><button type="button" data-a="p" aria-pressed="${pm}">p. m.</button></div><button type="button" class="tx" data-a="del" aria-label="Quitar hora"><svg viewBox="0 0 20 20"><path d="M5.500 5.500l9 9M14.500 5.500l-9 9"/></svg></button>`;
}
function dpTStep(a,d){ const t=dp.t; dp.t=a==='h'?(t+d*60+1440)%1440:(t/60|0)*60+((t%60)+d*5+60)%60; dpTDraw(); }
dpTv.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b) return; const a=b.dataset.a;
  if(a==='add') dp.t=540; else if(a==='del') dp.t=null;
  else if(a==='p'){ if(b.getAttribute('aria-pressed')==='true') return; dp.t=(dp.t+720)%1440; }
  else return dpTStep(a,+b.dataset.d);
  dpTDraw();
});
dpTv.addEventListener('wheel',e=>{ const c=e.target.closest('.tc'); if(!c||dp.t==null) return; e.preventDefault(); dpTStep(c.querySelector('button').dataset.a,e.deltaY<0?1:-1); },{passive:false});
dpEl.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{ dp.m=new Date(dp.m.getFullYear(),dp.m.getMonth()+ +b.dataset.m,1); dpDraw(); });
dpEl.querySelector('.dp-ok').onclick=()=>dpApply(false); dpEl.querySelector('.dp-clear').onclick=()=>dpApply(true);
dpEl.addEventListener('pointerdown',e=>{ if(e.target===dpEl) dpClose(); });

/* ---------- Menú contextual (clic derecho / pulsación larga) e imágenes ---------- */
const fakeAt=(x,y)=>({getBoundingClientRect:()=>({left:x,right:x,top:y,bottom:y})});
const cm=el('div'); cm.id='cm'; cm.setAttribute('role','toolbar'); cm.setAttribute('aria-label','Menú'); app.append(cm);
const BS=[['','Círculo','●'],['square','Cuadrado','■'],['diamond','Diamante','◆'],['triangle','Triángulo','▸'],['star','Estrella','✦']];
let cmOpen=false, cmImg=-1, cmSel=null, pressT=0, press=null, nCb=null;
const CMI={imgS:'<rect x="7" y="7" width="6" height="6" rx="1.500"/>',imgM:'<rect x="5" y="5" width="10" height="10" rx="2"/>',imgF:'<rect x="3" y="3" width="14" height="14" rx="2.500"/>',imgRep:'<path d="M4 8h10l-2.500-2.500M16 12H6l2.500 2.500"/>'};
const CML={tableDel:'Eliminar tabla',imgL:'Izquierda',imgC:'Centro',imgR:'Derecha',imgS:'Pequeña',imgM:'Mediana',imgF:'Ancho completo',imgRep:'Reemplazar imagen',imgDel:'Quitar imagen'};
const IA={imgL:'',imgC:'center',imgR:'right'}, IW={imgS:'s',imgM:'m',imgF:''};
function cmBtn(c){
  const src=tool.querySelector(`[data-cmd="${c}"]`);
  if(src){ const b=src.cloneNode(true); b.disabled=false; b.removeAttribute('aria-pressed'); return b; }
  const b=el('button'); b.dataset.cmd=c; b.setAttribute('aria-label',CML[c]); b.title=CML[c];
  b.innerHTML=/Del$/.test(c)?ICON_TRASH:c in IA?`<svg viewBox="0 0 20 20"><path d="${AL_PATH[IA[c]]}"/></svg>`:`<svg viewBox="0 0 20 20">${CMI[c]}</svg>`;
  return b;
}
function openCm(x,y,tgt){
  hideTool(); const img=tgt?.closest?.('img'); let rows, ln=null; cmImg=-1;
  if(img && editor.contains(img)){ ln=img.closest('p,td'); cmImg=lines().indexOf(ln); rows=ln?.tagName==='TD'?[['imgRep','imgDel']]:[['imgL','imgC','imgR'],['imgS','imgM','imgF'],['imgRep','imgDel']]; }
  else{ const s=capture(), l=s&&lines()[s.a.i];
    rows=[['bold','italic','underline','align'],l?.tagName==='TD'?['rowAdd','rowDel','colAdd','colDel','tableDel','undo','redo']:['bullet','number','check','h','quote','table','image','undo','redo','find']]; }
  cm.replaceChildren(...rows.map((r,i)=>{ const v=!ln&&i>0, d=el('div','cmr'+(v?' v':'')); d.append(...r.map(cmBtn)); if(v) d.querySelectorAll('button').forEach(b=>{ b.append(el('span','',b.getAttribute('aria-label'))); const k=(SC[b.dataset.cmd]||'').split(' · ')[0]; if(k) b.append(el('span','sc',k)); }); return d; }));   /* fila 1: solo iconos; resto: icono + título */
  const bb=cm.querySelector('[data-cmd="bullet"]');   /* «Viñetas» abre su propio submenú; «Estilo de viñeta» es solo su encabezado */
  if(bb){ const s=capture(), l=s&&lines()[s.a.i], cur=l&&typeOf(l)==='bullet'?(l.dataset.bs||''):null, h=el('div','cmh'), d=el('div','cmsub');
    d.append(el('div','cmt','Estilo de viñeta'));
    BS.forEach(([k,n,g])=>{ const b=el('button'); b.dataset.bs=k; b.append(el('span','',g),el('span','',n)); if(cur===k) b.setAttribute('aria-pressed','true'); d.append(b); });
    bb.replaceWith(h); bb.append(el('span','chv','›')); h.append(bb,d);
    if(matchMedia('(hover:hover)').matches){ let ht=0;   /* ratón: se abre al pasar y se cierra con un pequeño margen, para poder cruzar en diagonal */
      h.addEventListener('mouseenter',()=>{ clearTimeout(ht); h.classList.add('open'); });
      h.addEventListener('mouseleave',()=>{ clearTimeout(ht); ht=setTimeout(()=>h.classList.remove('open'),320); }); } }
  cmWord=!ln&&spellHit();   /* palabra mal escrita bajo el cursor: sugerencias arriba */
  if(cmWord){ const d=el('div','cmr v'); cmWord.sg=spellSug(cmWord.w);
    [...cmWord.sg.map((w,k)=>['sp'+k,w]),['spAdd','Añadir al diccionario'],['spIgn','Ignorar']].forEach(([c,t])=>{ const b=el('button','',t); b.dataset.cmd=c; if(/^sp\d$/.test(c)) b.style.fontWeight=600; d.append(b); });
    cm.prepend(d); }
  const pr=(c,on)=>cm.querySelector(`[data-cmd="${c}"]`)?.setAttribute('aria-pressed',on);
  if(ln){ const a=ln.dataset.align||'', w=ln.dataset.w||''; pr('imgL',!a); pr('imgC',a==='center'); pr('imgR',a==='right'); pr('imgS',w==='s'); pr('imgM',w==='m'); pr('imgF',!w); }
  else{ const s=capture(), l=s&&lines()[s.a.i];
    ['bold','italic','underline'].forEach(c=>pr(c,document.queryCommandState(c))); if(l) pr(typeOf(l),true);
    cm.querySelector('[data-cmd="align"] path')?.setAttribute('d',AL_PATH[l?.dataset.align||'']);
    const u=cm.querySelector('[data-cmd="undo"]'), r=cm.querySelector('[data-cmd="redo"]'); if(u) u.disabled=!undoStack.length; if(r) r.disabled=!redoStack.length; }
  const a=app.getBoundingClientRect(), w=cm.offsetWidth||200, h=cm.offsetHeight||150;
  let px=Math.max(8,Math.min(x-a.left,a.width-w-8)), py=y-a.top; if(py+h>a.height-8) py=Math.max(8,py-h);
  cm.style.left=px+'px'; cm.style.top=py+'px'; placeSub(px,py,w,a); cm.classList.add('show'); cmOpen=true;
  setTimeout(()=>document.addEventListener('pointerdown',cmOut,true));
}
function placeSub(px,py,w,a){   /* el submenú se abre a la derecha; si no cabe, a la izquierda, y se ajusta en vertical */
  const h=cm.querySelector('.cmh'); if(!h) return; const d=h.querySelector('.cmsub'), sw=d.offsetWidth||180, sh=d.offsetHeight||240;
  h.classList.toggle('flip',px+w+sw+10>a.width-4&&px-sw-10>=4);
  const top=py+h.offsetTop-6; let dy=-6;
  if(top+sh>a.height-8) dy-=top+sh-(a.height-8);
  if(top+(dy+6)<8) dy=8-(py+h.offsetTop);
  d.style.top=dy+'px';
}
function cmOut(e){ if(!cm.contains(e.target)) closeCm(); }
function closeCm(){ if(!cmOpen) return; cmOpen=false; cm.classList.remove('show'); document.removeEventListener('pointerdown',cmOut,true); }
cm.addEventListener('pointerdown',e=>e.preventDefault());
cm.addEventListener('click',e=>{ const b=e.target.closest('button:not(:disabled)'); if(!b) return;
  if(e.target.closest('.chv')){ b.closest('.cmh').classList.toggle('open'); return; }   /* en táctil: la flechita abre el submenú */
  closeCm(); if(b.dataset.bs!==undefined) setBulletStyle(b.dataset.bs); else toolClick(e); });
function setBulletStyle(st){
  const sel=capture(); if(!sel) return; const m=model(); let a=sel.a.i, z=sel.b.i;
  if(m.slice(a,z+1).some(b=>b.type==='cell')) return;
  remember('block'); m.slice(a,z+1).forEach(b=>{ if(b.type!=='bullet'){ b.type='bullet'; b.done=false; } });
  while(a>0&&m[a-1].type==='bullet') a--; while(z<m.length-1&&m[z+1].type==='bullet') z++;
  for(let i=a;i<=z;i++) m[i].bs=st;
  render(m); restore(sel); touch(); afterEdit();
}
scroller.addEventListener('scroll',closeCm,{passive:true});
function caretAt(x,y){
  let n,o;
  if(document.caretPositionFromPoint){ const p=document.caretPositionFromPoint(x,y); if(p){ n=p.offsetNode; o=p.offset; } }
  else if(document.caretRangeFromPoint){ const r=document.caretRangeFromPoint(x,y); if(r){ n=r.startContainer; o=r.startOffset; } }
  if(n && editor.contains(n)) getSelection().collapse(n,o);
}
editor.addEventListener('contextmenu',e=>{
  if(e.shiftKey || reading) return;   /* Mayús + clic derecho: menú del navegador (ortografía) */
  e.preventDefault(); if(document.activeElement!==editor) editor.focus({preventScroll:true});
  if((lastPointer==='touch'||spl.miss.length) && getSelection().isCollapsed && !e.target.closest?.('img')) caretAt(e.clientX,e.clientY);
  openCm(e.clientX,e.clientY,e.target);
});
editor.addEventListener('pointerdown',e=>{   /* pulsación larga en pantallas táctiles */
  if(e.pointerType==='mouse' || !e.isPrimary || reading) return;
  clearTimeout(pressT); const x=e.clientX, y=e.clientY, t=e.target; press={x,y};
  pressT=setTimeout(()=>{ if(!press) return; press=null;
    const im=t.closest?.('img'); if(!im && !getSelection().isCollapsed) return;
    if(document.activeElement!==editor) editor.focus({preventScroll:true});
    if(!im) caretAt(x,y); openCm(x,y,t); },520);
});
editor.addEventListener('pointermove',e=>{ if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>9){ clearTimeout(pressT); press=null; } });
['pointerup','pointercancel'].forEach(t=>addEventListener(t,()=>{ clearTimeout(pressT); press=null; }));
/* Menús propios también en tarjetas, lienzo y lista de notas */
bCanvas.addEventListener('contextmenu',e=>{
  if(e.shiftKey || reading || e.target.closest('#bMag')) return; e.preventDefault();
  const ce=e.target.closest('.card'), a=fakeAt(e.clientX,e.clientY);
  if(ce){ const c=cardOf(ce); if(c){ select(c); openCardMenu(c,a); } }
  else{ const r=bCanvas.getBoundingClientRect(), x=(e.clientX-r.left)/bZ-130, y=(e.clientY-r.top)/bZ-20; popMenu([['Nueva tarjeta aquí',()=>addCard(x,y)],['Nueva tarjeta con imagen aquí',()=>addImgCard(x,y)]],a,boardScreen); }
});
list.addEventListener('contextmenu',e=>{
  const r=e.target.closest('.row'); if(!r || e.shiftKey || inTrash || inSet || hist) return;
  const n=data.notes.find(x=>x.id===r.dataset.id); if(!n) return; e.preventDefault();
  openNmenu(n,fakeAt(Math.max(e.clientX,panel.getBoundingClientRect().left+224),e.clientY));
});
/* Imágenes en las notas: un párrafo con <img>, comprimida y guardada dentro de la nota */
const nIn=document.createElement('input'); nIn.type='file'; nIn.accept='image/*'; nIn.hidden=true; app.append(nIn);
nIn.addEventListener('change',async()=>{
  const f=nIn.files[0], cb=nCb; nCb=null; nIn.value=''; if(!f||!cb) return;
  try{ cb(await fileToURL(f)); }catch(_){ imgErr(f); }
});
const pickImage=cb=>{ nCb=cb; nIn.click(); };
async function noteImgFile(f){ try{ insertImg(await fileToURL(f)); }catch(_){ imgErr(f); } }
async function fileToURL(f,steps=[[1000,.8],[760,.68],[560,.55]],lim=260000){
  let im; if(window.createImageBitmap){ try{ im=await createImageBitmap(f,{imageOrientation:'from-image'}); }catch(_){} }
  if(!im) im=await new Promise((ok,no)=>{ const r=new FileReader(); r.onerror=no; r.onload=()=>{ const i=new Image(); i.onload=()=>ok(i); i.onerror=no; i.src=r.result; }; r.readAsDataURL(f); });
  for(const [mx,q] of steps){
    const k=Math.min(1,mx/Math.max(im.width,im.height)), cv=document.createElement('canvas'); cv.width=Math.round(im.width*k); cv.height=Math.round(im.height*k);
    const g=cv.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.drawImage(im,0,0,cv.width,cv.height);
    const u=cv.toDataURL('image/jpeg',q); if(u.length<lim||mx===steps.at(-1)[0]) return u;
  }
}
function insertImg(url){
  editor.focus({preventScroll:true}); if(cmSel) restore(cmSel);
  const s=capture(); if(!s) return; const m=model(), i=s.a.i, l=lines()[i], img=`<img src="${url}" alt="">`; let j=i;
  if(m[i].type==='cell'){   /* en una celda la imagen se añade al final del contenido, al ancho de la celda */
    remember('block'); const e0=!l.textContent&&!l.querySelector('img'); m[i].html=e0?img:m[i].html.replace(/<br>$/,'')+'<br>'+img;
    render(m); const L=lines()[i]; setCaret(L,L.textContent.length); touch(); afterEdit(); return;
  }
  remember('block');
  if(m[i].type==='p' && !l.textContent && !l.querySelector('img')) m[i].html=img; else{ j=i+1; m.splice(j,0,{type:'p',html:img,done:false,align:'',lv:''}); }
  if(!m[j+1]) m.push({type:'p',html:'<br>',done:false,align:'',lv:''});
  render(m); setCaret(lines()[j+1],0); touch(); afterEdit();
  if(editor.innerHTML.length>850000) toast('Esta nota es muy grande y no se sincronizará con Google.');
}
/* Tirador de ancho: aparece en la esquina de la imagen donde está el cursor; el ancho se ajusta en pasos de 5 % */
const imgH=document.createElement('button'); imgH.id='imgH'; imgH.type='button'; imgH.setAttribute('aria-label','Cambiar el ancho de la imagen');
imgH.innerHTML='<svg viewBox="0 0 20 20"><path d="M7 13l6-6M9 13h4V9"/></svg>'; page.append(imgH);
let imgLine=null, imgDrag=null;
function imgHandle(){
  let l=null;
  if(imgDrag) l=imgDrag.l;
  else if(!reading&&screen===editorScreen&&document.activeElement===editor){ const s=capture(), x=s&&s.a.i===s.b.i&&lines()[s.a.i]; if(x&&x.tagName==='P'&&x.querySelector('img')) l=x; }
  imgLine=l; if(!l){ imgH.classList.remove('on'); return; }
  const r=l.querySelector('img').getBoundingClientRect(), pr=page.getBoundingClientRect(), left=l.dataset.align==='right';
  const sr=scroller.getBoundingClientRect(), y=Math.max(r.top+8,Math.min(r.bottom-22,sr.bottom-44));   /* siempre dentro de la zona visible */
  imgH.style.transform=`translate(${(left?r.left:r.right)-pr.left-(left?4:22)}px,${y-pr.top}px)`; imgH.classList.toggle('left',left); imgH.classList.add('on');
}
imgH.addEventListener('mousedown',e=>e.preventDefault());
imgH.addEventListener('pointerdown',e=>{
  const l=imgLine; if(!l) return; e.preventDefault(); imgH.setPointerCapture(e.pointerId);
  const im=l.querySelector('img'), cs=getComputedStyle(l), al=l.dataset.align;
  imgDrag={id:e.pointerId,x0:e.clientX,w0:im.getBoundingClientRect().width,pw:l.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),k:al==='center'?2:al==='right'?-1:1,im,l,w:null,rem:false};
});
imgH.addEventListener('pointermove',e=>{
  const d=imgDrag; if(!d||e.pointerId!==d.id) return;
  if(!d.rem){ remember('block'); d.rem=true; }
  d.w=Math.max(d.pw*.1,Math.min(d.pw,d.w0+(e.clientX-d.x0)*d.k)); d.im.style.width=d.w+'px'; imgHandle();
});
const imgEnd=e=>{
  const d=imgDrag; if(!d||e.pointerId!==d.id) return; imgDrag=null; d.im.style.width=''; if(d.w==null) return;
  const pct=Math.round(d.w/d.pw*20)*5; if(pct>=98) delete d.l.dataset.w; else d.l.dataset.w=String(Math.max(10,pct));
  buzz(5); touch(); afterEdit(); imgHandle();
};
imgH.addEventListener('pointerup',imgEnd); imgH.addEventListener('pointercancel',imgEnd);
function imgOp(cmd){
  const i=cmImg, l=lines()[i]; if(!l) return;
  if(cmd==='imgRep') return pickImage(u=>{ const g=lines()[i]?.querySelector('img'); if(!g) return; remember('block'); g.src=u; touch(); afterEdit(); });
  remember('block');
  if(cmd==='imgDel'){ l.querySelector('img')?.remove(); ensureBr(l); render(model()); }
  else{ const m=model(); if(cmd in IA) m[i].align=IA[cmd]; else m[i].w=IW[cmd]; render(m); }
  setCaret(lines()[i],0); touch(); afterEdit();
}

/* ---------- Atajos de escritorio ---------- */
addEventListener('keydown', e => {
  const open=app.classList.contains('panel-open');
  if(dpOpen){ if(e.key==='Escape'&&!dpLayer?.native()){ e.preventDefault(); dpClose(); } return; }
  if(cmOpen && e.key==='Escape'){ e.preventDefault(); closeCm(); return; }
  if((e.ctrlKey||e.metaKey) && !e.altKey && screen===boardScreen && !reading && !open && !cmOpen && !e.target?.closest?.('input,textarea,select,[contenteditable]')){   /* Ctrl+Z / Ctrl+Y en el tablero */
    const k=e.key.toLowerCase();
    if(k==='z'&&!e.shiftKey){ e.preventDefault(); bStep(-1); return; }
    if(k==='y'||(k==='z'&&e.shiftKey)){ e.preventDefault(); bStep(1); return; }
  }
  if(e.key==='Delete' && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && screen===boardScreen && !reading && !open && !cmOpen && !nmenu && sels.size && !e.target?.closest?.('input,textarea,select,[contenteditable]')){ e.preventDefault(); delCards([...sels]); return; }   /* Supr: borra todas las tarjetas seleccionadas */
  if((e.ctrlKey||e.metaKey) && !e.altKey && e.key.toLowerCase()==='f' && screen===editorScreen && !open){ e.preventDefault(); openFind(); return; }
  if(e.key==='Escape' && reframe){ e.preventDefault(); setReframe(null); return; }
  if(e.key==='Escape' && findOpen){ e.preventDefault(); closeFind(); return; }
  if(e.key==='Escape' && nmenu){ e.preventDefault(); closeNmenu(); return; }
  if(e.key==='Escape' && reading && !open){ setReading(false); return; }
  if(e.key==='Escape' && screen===editorScreen && current?.kind==='card' && !open){ e.preventDefault(); backToBoard(); return; }
  if(e.key==='Escape'){
    if(open){ if(!panelLayer?.native()){ e.preventDefault(); closePanel(true); } }
    else if(tool.classList.contains('menu')||tool.classList.contains('tbl')){ e.preventDefault(); hideTool(); }
    else if(screen===titleScreen && draftLayer && !draftLayer.native()){ e.preventDefault(); cancelDraft(); }
    return;
  }
  if(e.altKey && !e.ctrlKey && screen!==welcome){
    if(e.code==='KeyP' && menuBtn.classList.contains('show')){ e.preventDefault(); open?closePanel(true):openPanel(); }
    else if(e.code==='KeyN'){ e.preventDefault(); if(open) closePanel(false); newDraft(); titleInput.focus(); }
    return;
  }
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){ e.preventDefault(); persist(current||board); window.__aureaCloud?.flush(); if(canStore) toast('Ya está guardado.'); return; }
  if(screen===titleScreen && !open && document.activeElement!==titleInput && e.key.length===1 && !e.ctrlKey && !e.metaKey && e.key!==' ') titleInput.focus();
});

/* ---------- Teclado en pantalla ---------- */
const vv=window.visualViewport;
if(vv){
  const fit=()=>{
    const covered=vv.scale<1.05 && document.documentElement.clientHeight-vv.height>120;
    app.style.height=covered?vv.height+'px':'';
    if(covered) scrollTo(0,0);
    if(document.activeElement===editor) requestAnimationFrame(keepVisible);
  };
  vv.addEventListener('resize',fit);
}

applySt();
Promise.race([document.fonts?.ready ?? Promise.resolve(), wait(1200)]).then(intro);

/* ============ 3.3 · Sincronización: recepción desde la nube ============ */
window.__aureaGetNotes = () => data.notes;
const sameCard=(a,b)=>CARD_KEYS.every(k=>a[k]===b[k]);
function refreshBoardCards(old){   /* sin reiniciar el zoom ni el desplazamiento, ni cortar un arrastre en curso */
  if(gest){   /* lo que arrastras manda sobre lo que llega */
    for(const it of gest.items){ const i=board.cards.findIndex(c=>c.id===it.o.id); if(i>=0) board.cards[i]=it.o; }
    if(!gest.items.every(it=>board.cards.includes(it.o))) endGest();
  }
  const prev=new Map(old.map(c=>[c.id,c])), now=new Map(board.cards.map(c=>[c.id,c]));
  for(const [id,oc] of prev) if(!now.has(id)) cardEl(oc)?.remove();
  for(const nc of board.cards){ const oc=prev.get(nc.id); if(!oc) makeCard(nc); else if(oc!==nc && !sameCard(oc,nc)) paintCard(nc); }
  sels=new Set([...sels].map(c=>now.get(c.id)).filter(Boolean)); sel=(sel&&now.get(sel.id))||null;
  bCanvas.querySelectorAll('.card').forEach(e=>e.classList.toggle('sel',sels.has(cardOf(e))));
  sizeCanvas(); syncBoardFocus(); moveMag();
  if(!bApplying&&bHist&&bHist.id===board.id) bHist.st[bHist.i]=bSnap();   /* lo que llega de la nube no se deshace */
}
function applyRemoteNotes(remote){
  const num=v=>Number.isFinite(v)?v:0, stamp=n=>Math.max(num(n.updated),num(n.deleted));
  const lim=Date.now()-30*864e5, bump=[];
  let changed=false;
  for(const x of remote){
    if(!x || typeof x.id!=='string') continue;
    const id=x.id.slice(0,40);
    if(x.purged){   /* «lápida»: otro dispositivo la eliminó para siempre */
      const i=data.notes.findIndex(n=>n.id===id);
      if(i>=0){ data.notes.splice(i,1); changed=true; try{ delete vers[id]; saveVers(); }catch(_){} }
      sent.delete(id);
      continue;
    }
    if(typeof x.html!=='string') continue;
    const mine=data.notes.find(n=>n.id===id);
    if(!mine && num(x.deleted) && num(x.deleted)<lim){ markPurged(id); continue; }   /* papelera vencida */
    const inc={id, title:String(x.title||'Sin título').slice(0,140), html:clean(x.html), created:num(x.created)||Date.now(), updated:num(x.updated)||Date.now(), deleted:num(x.deleted)||null, pinned:!!x.pinned, due:num(x.due)||null, dueT:!!x.dueT, kind:x.kind==='board'?'board':undefined, cards:x.kind==='board'?cleanCards(x.cards):undefined, gone:x.kind==='board'?cleanGone(x.gone):undefined};
    if(!mine){ data.notes.push(inc); sent.set(id,sigOf(inc)); recSigs(inc); changed=true; }
    else if(mine.kind==='board' && inc.kind==='board' || stamp(inc)>stamp(mine)){
      let m=null, newer=stamp(inc)>stamp(mine);
      if(mine.kind==='board' && inc.kind==='board'){
        m=mergeBoardCards(mine.cards||[],mine.gone,inc.cards||[],inc.gone);
        const mc=mine.cards||[], ch=m.cards.length!==mc.length || m.cards.some((c,i)=>c!==mc[i]) || !goneEq(m.gone,mine.gone);
        if(!newer && !ch) continue;                         /* nada nuevo (p. ej. el eco de mi propio envío) */
        const base=newer?inc:{...mine}; Object.assign(inc,base,{cards:m.cards,gone:m.gone});
        if(m.localOnly) bump.push(mine);                    /* lo mío que la nube no tenía vuelve a subirse */
      }
      /* ¿se está editando una tarjeta de este tablero? Las tarjetas se reemplazan por objetos nuevos */
      const editing=(mine.cards && current && current.kind==='card' && mine.cards.includes(current))?current:null;
      if(editing && document.activeElement===editor) editing.html=editor.innerHTML;
      const oldCards=mine.cards?[...mine.cards]:[]; let rebuilt=false;
      Object.assign(mine,inc); recSigs(mine); sent.set(id,sigOf(mine)); changed=true;
      if(editing){
        const nc=mine.cards?.find(c=>c.id===editing.id);
        if(!nc){ current=null; if(screen===editorScreen){ openBoard(mine); rebuilt=true; } }
        else if(document.activeElement===editor){ nc.html=editing.html; current=nc; mine.updated=Date.now(); bump.push(mine); }   /* gana lo que estás escribiendo */
        else { current=nc; if(screen===editorScreen) openNote(nc); }
      }else{
        if(mine.deleted && mine===current){   /* la borraron en otro dispositivo mientras estaba abierta */
          const o=alive().find(n=>n.kind!=='board');
          if(screen===editorScreen){ if(o) openNote(o); else { current=null; data.last=null; closePanel(false); newDraft(); } }
          else current=null;
        }else if(mine===current && screen===editorScreen && document.activeElement!==editor) openNote(mine);
        if(mine===board && screen===boardScreen){ refreshBoardCards(oldCards); rebuilt=true; }
      }
      if(!rebuilt && mine===board && mine.kind==='board') refreshBoardCards(oldCards);   /* también con la hoja de una tarjeta abierta */
    }
  }
  if(changed){
    saveLocal();
    if(app.classList.contains('panel-open') && !inSet && !hist) drawList();
  }
  for(const m of bump) persist(m);
}
if(migrate) saveLocal();   /* migración única desde localStorage */
/* Enganche para las pruebas (tests/smoke.py): no se usa en la app */
window.__aureaTest={ toast, mergeBoardCards, applyRemoteNotes, getData:()=>data, whenSaved:()=>lastWrite };
/* El módulo de Firebase se ejecuta DESPUÉS de este script (los módulos son diferidos):
   dejamos los enganches listos y el módulo los recoge al arrancar. */
window.__aureaHooks = { onSync: applyRemoteNotes, onAuthUi: () => { if(app.classList.contains('panel-open') && inSet) drawList(); } };
if(window.__aureaCloud) Object.assign(window.__aureaCloud, window.__aureaHooks);
/* ============ Fin 3.3 ============ */
})().catch(e=>console.error('AUREa:',e)).finally(()=>window.__aureaResolve?.());
