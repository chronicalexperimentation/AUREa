import { toast } from '../../ui/toast.js';
import { createBoard } from './board.js';
import { buzz } from '../../ui/haptics.js';
import { loadVersions } from '../../core/versions.js';
import { st, saveSt, applyTheme } from '../../ui/theme.js';
import { IDB, withTimeout, okData, stampData, isQuota } from '../../core/storage.js';
import { clean, cleanCards, cleanGone, COLORS, SHAPES, uid } from '../../core/sanitize.js';
import { mergeBoardCards, goneEq } from '../../core/merge.js';
import { S } from '../../core/state.js';
import { createSpeller } from './speller.js';
import { createBackup, mdOf } from './backup.js';
import { createPanel } from './panel.js';
import { el, fold, plain } from './text.js';
import { ICON_TRASH, ICON_DOTS } from './icons.js';
import { createDue } from './due.js';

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
let canStore=true, migrate=false; S.useIDB=false;
{
  let ls=null, lsErr=false, ix=null;
  try{ const raw=localStorage.getItem(KEY); if(raw){ const d=JSON.parse(raw); if(okData(d)) ls=d; } }catch(e){ lsErr=true; }
  try{ const d=await withTimeout(IDB.get(KEY)); S.useIDB=true; if(okData(d)) ix=d; }catch(e){ S.useIDB=false; }
  if(ix && ls) S.data = stampData(ls)>stampData(ix) ? ls : ix;   /* gana lo más reciente (p. ej. la copia corta de un cierre brusco) */
  else S.data = ix || ls || S.data;
  migrate = S.useIDB && S.data!==ix;                                   /* primera vez en IndexedDB: se copia */
  if(!S.useIDB && lsErr) canStore=false;
}
let saveTimer=0, warned=0, quotaFull=false, lastWrite=Promise.resolve();
function lsWrite(){ try{ localStorage.setItem(KEY, JSON.stringify(S.data)); canStore=true; quotaFull=false; return true; }catch(e){ canStore=false; quotaFull=isQuota(e); return false; } }
function saveLocal(){   /* guarda `data`; devuelve una promesa que se cumple cuando ya quedó (o falló) */
  const done=()=>{ if(canStore){ warned=0; } else if(Date.now()-warned>30000){ warned=Date.now(); warnLater(quotaFull?'Almacenamiento lleno. Exporta una copia o quita imágenes para seguir guardando.':'Este navegador no deja guardar. Las notas se perderán al cerrar.'); } };
  if(!S.useIDB){ lsWrite(); done(); return Promise.resolve(); }
  let p; try{ p=IDB.set(KEY,S.data); }catch(e){ p=Promise.reject(e); }
  return lastWrite=p.then(()=>{ canStore=true; quotaFull=false; try{ localStorage.removeItem(KEY); }catch(_){} done(); },
    e=>{ if(isQuota(e)){ canStore=false; quotaFull=true; } else lsWrite(); done(); });
}
function mirrorShort(){   /* al cerrar, una copia en localStorage si es pequeña: IndexedDB puede no terminar a tiempo */
  if(!S.useIDB) return;
  try{ const j=JSON.stringify(S.data); if(j.length<1.5e6) localStorage.setItem(KEY,j); }catch(e){}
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
for(const b of S.data.notes) recSigs(b);
const sigOf=n=>n.updated+'|'+n.deleted+'|'+(n.pinned?1:0);
const sent=new Map(S.data.notes.map(n=>[n.id,sigOf(n)]));   /* lo último que se encoló a la nube */
/* Los avisos van a una cola (ver toast): ninguno tapa a otro */
function warnLater(msg,ms=900){ setTimeout(()=>toast(msg),ms); }
function persist(changedNote){
  clearTimeout(saveTimer); saveTimer=0;
  try{ bRecord(); }catch(_){}   /* historial del tablero (Ctrl+Z / Ctrl+Y) */
  for(const b of S.data.notes) if(b.kind==='board'){ stampCards(b); if(b.gone) b.gone=cleanGone(b.gone); }
  if(changedNote && changedNote.kind==='card'){   /* una tarjeta se sincroniza dentro de su tablero */
    const b=S.data.notes.find(x=>x.kind==='board'&&x.cards?.includes(changedNote));
    if(b) b.updated=Math.max(Date.now(),b.updated||0);
    changedNote=b||null;
  }
  saveLocal();
  const cl=window.__aureaCloud;
  if(cl){
    if(changedNote && typeof changedNote.id==='string'){ sent.set(changedNote.id,sigOf(changedNote)); cl.queue(changedNote); }
    /* red de seguridad: cualquier nota cuyo sello cambió desde el último envío */
    for(const n of S.data.notes){ const sg=sigOf(n); if(sent.get(n.id)!==sg){ sent.set(n.id,sg); cl.queue(n); } }
  }
}
const saveSoon = n => { clearTimeout(saveTimer); saveTimer=setTimeout(()=>persist(n),700); };
addEventListener('pagehide', ()=>{ persist(); mirrorShort(); });
document.addEventListener('visibilitychange', () => { if(document.hidden){ persist(); mirrorShort(); window.__aureaCloud?.flush(); } });

/* ================= Ajustes ================= */
/* (los ajustes y el tema viven en ui/theme.js) */
function applySt(){
  const r=document.documentElement;
  applyTheme();
  r.dataset.tw=st.tw?'on':''; r.dataset.wc=st.count?'on':''; updateWc(); syncBoardFocus();
  updateFocus(); spell.setup();
  if(S.screen===editorScreen) requestAnimationFrame(()=>{ placeCaret(true); if(st.tw) keepVisible(); });
}

for(const n of S.data.notes) n.cards?.forEach(c=>{ if(c.shape==='fold') c.shape='task'; });
/* La papelera se vacía sola a los 30 días */
{ const lim=Date.now()-30*864e5; for(const n of S.data.notes) if(n.deleted&&n.deleted<=lim) markPurged(n.id); S.data.notes=S.data.notes.filter(n=>!n.deleted||n.deleted>lim); }

const alive = () => S.data.notes.filter(n=>!n.deleted).sort((a,b)=>b.updated-a.updated);
const trashed = () => S.data.notes.filter(n=>n.deleted).sort((a,b)=>b.deleted-a.deleted);
function touch(){
  if(!S.current) return;
  S.current.html=editor.innerHTML; S.current.updated=Date.now(); saveSoon(S.current); updateWc(); snapshot(S.current);
}

/* ================= Pantallas ================= */
S.screen=welcome; S.draftLayer=null;
function show(next,over){
  const sh=!!over&&next===editorScreen;
  editorScreen.classList.toggle('sheet',sh); document.documentElement.dataset.sheet=sh?'on':'';
  if(!sh){ S.sheetLayer?.destroy(); S.sheetLayer=null; }
  for(const s of [welcome,titleScreen,editorScreen,boardScreen]){
    const on=s===next||(sh&&s===boardScreen); s.classList.toggle('active',on); s.inert=!on||(sh&&s===boardScreen);
  }
  S.screen=next; homeBtn.classList.toggle('show',next!==welcome); closeFind(); readBtn.classList.toggle('show',next===editorScreen||next===boardScreen); boardBack.classList.toggle('show',next===editorScreen&&S.current?.kind==='card'); if(next!==editorScreen&&next!==boardScreen) setReading(false,true);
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
  if(S.screen===welcome) return;
  if(app.classList.contains('panel-open')) pnl.closePanel(false);
  if(S.screen===editorScreen && S.current){ touch(); snapshot(S.current,true); persist(); resume=S.current; } else resume=null;
  S.draftLayer?.destroy(); S.draftLayer=null; menuBtn.classList.remove('show','faint');
  show(welcome);
  mark.querySelectorAll('span').forEach(l=>l.classList.remove('in'));
  mark.classList.remove('lit'); markCaret.classList.remove('on','breathe'); startBtn.classList.remove('in'); field.classList.remove('hide');
  intro();
});
startBtn.addEventListener('click', () => {
  const notes=alive(), back=resume&&!resume.deleted?resume:null; resume=null;
  const last=back || notes.find(n=>n.id===S.data.last) || notes[0];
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
  S.draftLayer?.destroy(); S.draftLayer=null;
  if(alive().length){ menuBtn.classList.add('show','faint'); S.draftLayer=closeLayer(cancelDraft); }
  else menuBtn.classList.remove('show');
}
function cancelDraft(){
  S.draftLayer?.destroy(); S.draftLayer=null;
  const n=alive().find(x=>x.id===S.data.last) || alive()[0];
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
  if(!title || S.screen!==titleScreen) return;
  S.draftLayer?.destroy(); S.draftLayer=null;
  const now=Date.now();
  if(kindSel==='board' && !$('kind').hidden){
    const b={id:uid(),kind:'board',title,html:'',created:now,updated:now,deleted:null,cards:[]};
    S.data.notes.push(b); persist(b); openBoard(b); return;
  }
  const note={id:now.toString(36)+Math.random().toString(36).slice(2,8), title, html:'<p><br></p>', created:now, updated:now, deleted:null};
  S.data.notes.push(note);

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
  if(S.lastPointer!=='touch') editor.focus({preventScroll:true});   /* en táctil no se abre el teclado solo */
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
  if(S.screen!==editorScreen) return;
  const n=lines().map(l=>l.textContent).join(' ').match(/\S+/g)?.length||0;
  rt.textContent=`${Math.max(1,Math.ceil(n/220))} min de lectura`; rt.classList.add('show');
  clearTimeout(rtTimer); rtTimer=setTimeout(()=>rt.classList.remove('show'),3800);
}
function setReading(on,silent){
  if(reading===on) return;
  let l=null, top=0; const sr=scroller.getBoundingClientRect();
  if(!silent && S.screen===editorScreen){
    const g=getSelection(); readSel=on?capture():readSel;
    l=inEditor()&&g.rangeCount ? lines()[pos(g.focusNode,g.focusOffset).i] : lines().find(x=>x.getBoundingClientRect().bottom>sr.top+sr.height/2)||lines().at(-1);
    top=l?.getBoundingClientRect().top||0;
  }
  reading=on; hideTool(); hideCaret();
  document.documentElement.dataset.read=on?'on':'';
  editor.contentEditable=on?'false':'true'; $('noteTitle').readOnly=on;
  readBtn.setAttribute('aria-pressed',on); readBtn.title=on?'Salir del modo lectura':'Modo lectura'; readFind.classList.toggle('show',on&&S.screen===editorScreen); updateFocus(); readLock=performance.now()+800; lastTop=scroller.scrollTop;
  if(on){ chrome(false); showReadTime(); }
  else{ clearTimeout(chromeTimer); delete document.documentElement.dataset.chrome; clearTimeout(rtTimer); rt.classList.remove('show'); }
  if(on){ getSelection().removeAllRanges(); editor.blur(); }
  else if(!silent && S.lastPointer!=='touch'){ editor.focus({preventScroll:true}); if(readSel) restore(readSel); }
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
const outsideMenu=e=>{ if(S.nmenu && !S.nmenu.contains(e.target)) closeNmenu(); };
function closeNmenu(){
  if(!S.nmenu) return; const m=S.nmenu; S.nmenu=null; document.removeEventListener('pointerdown',outsideMenu,true);
  if(calm.matches) m.remove(); else m.animate([{opacity:1},{opacity:0,transform:'scale(.96)'}],{duration:140,fill:'forwards'}).onfinish=()=>m.remove();
}
function openNmenu(n,btn){
  closeNmenu();
  const m=el('div','nmenu'); m.setAttribute('role','menu');
  [[n.pinned?'Quitar fijado':'Fijar nota',()=>pinNote(n)],['Fecha límite',()=>due.openDue(n,()=>{ n.updated=Date.now(); persist(n); pnl.drawList(); })],['Historial de versiones',()=>openHistory(n)],['Duplicar',()=>dupNote(n)],['Copiar como Markdown',()=>copyNote(n)],['Mover a la papelera',()=>pnl.remove(n)]]
    .filter(([t])=>n.kind!=='board'||!/Historial|Markdown|Fecha/.test(t))
    .forEach(([t,f])=>{ const b=el('button','',t); b.setAttribute('role','menuitem'); b.onclick=()=>{ closeNmenu(); f(); }; m.append(b); });
  panel.append(m);
  const pr=panel.getBoundingClientRect(), br=btn.getBoundingClientRect(), h=m.offsetHeight;
  let top=br.bottom-pr.top+4, up=false; if(top+h>pr.height-10){ top=Math.max(10,br.top-pr.top-h-4); up=true; }
  m.style.top=top+'px'; m.style.right=Math.max(8,pr.right-br.right)+'px'; m.style.transformOrigin=(up?'bottom':'top')+' right';
  if(!calm.matches) m.animate([{opacity:0,transform:'scale(.94) translateY(-4px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
  S.nmenu=m; setTimeout(()=>document.addEventListener('pointerdown',outsideMenu,true));
}
function pinNote(n){ flip(()=>{ n.pinned=!n.pinned; n.updated=Date.now(); persist(n); pnl.drawList(); }); toast(n.pinned?'Nota fijada.':'Nota sin fijar.'); }

/* ---------- Historial de versiones (local, 20 por nota) ---------- */
/* ---------- Historial de versiones (core/versions.js) ---------- */
const { vers, saveVers, snapshot } = await loadVersions(S.useIDB, new Set(S.data.notes.map(n=>n.id)));
const verWhen=t=>new Date(t).toLocaleString('es-CO',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
function openHistory(n){
  if(n===S.current && S.screen===editorScreen) touch();
  snapshot(n,true); swap(()=>{ S.hist=n; pnl.drawList(); });
}
function drawHistory(){
  const n=S.hist, l=vers[n.id]||[];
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
  if(n===S.current && S.screen===editorScreen) touch();
  snapshot(n,true); const prev=vers[n.id][0];
  n.title=v.title; n.html=v.html; n.updated=Date.now(); persist();
  if(n===S.current) openNote(n);
  pnl.drawList(); toast('Versión restaurada.',()=>restoreVersion(n,prev));
}

/* ---------- Buscar en la nota abierta ---------- */
const findBar=$('findBar'), findInput=$('findInput'), findCount=$('findCount');
let findRanges=[], findIdx=0, findReturn=null; S.findOpen=false;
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
  if(S.screen!==editorScreen) return;
  findReturn=capture(); hideTool(); S.findOpen=true; findBar.inert=false; findBar.classList.add('show');
  findInput.focus({preventScroll:true}); findInput.select(); if(findInput.value) findRun();
}
function closeFind(){
  if(!S.findOpen) return; S.findOpen=false; findBar.classList.remove('show'); findBar.inert=true;
  findHl?.clear(); findCur?.clear(); findRanges=[];
  if(S.screen===editorScreen && !app.classList.contains('panel-open')){ editor.focus({preventScroll:true}); if(findReturn) restore(findReturn); }
  findReturn=null;
}
findInput.addEventListener('input',()=>findRun());
findInput.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); findStep(e.shiftKey?-1:1); } });
$('findPrev').addEventListener('click',()=>findStep(-1));
$('findNext').addEventListener('click',()=>findStep(1));
$('findClose').addEventListener('click',closeFind);

/* ================= Tableros (ver board.js) ================= */
const board = createBoard({ $, app, editor, editorScreen, calm, EASE, cardSig, CARD_KEYS, persist, closeNmenu, outsideMenu, setReading, show, showMenu, openNote, focusEnd, closeLayer, placeCaret, rest, touch, closeFind, hideTool, hideCaret, fileToURL, saveSoon,
  reading:()=>reading, canStore:()=>canStore, lastWrite:()=>lastWrite, get due(){ return due; }, get pnl(){ return pnl; } });
const { bRecord, syncBoardFocus, boardScreen, boardBack, openBoard, imgFileOf, coarse, boardOf, bCanvas, cardOf, select, openCardMenu, popMenu, addCard, addImgCard, imgErr, bStep, delCards, setReframe, backToBoard, endGest, cardEl, makeCard, paintCard, sizeCanvas, moveMag, bSnap, ICON_BOARD, newBoard, refreshBoardCards, selCount, selList, zoom, getReframe } = board;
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
  S.data.notes.push({...n,cards:n.cards?JSON.parse(JSON.stringify(n.cards)).map(c=>({...c,id:uid()})):undefined,id:now.toString(36)+Math.random().toString(36).slice(2,8),title:(n.title+' (copia)').slice(0,140),created:now,updated:now,deleted:null,pinned:false});
  persist(); pnl.drawList(); toast('Nota duplicada.');
}
async function copyNote(n){
  try{ await navigator.clipboard.writeText(mdOf(n)); toast('Nota copiada.'); }catch(e){ toast('No se pudo copiar.'); }
  pnl.drawList();
}
$('todayBtn').addEventListener('click', ()=>{
  let title=new Date().toLocaleDateString('es-CO',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  title=title[0].toUpperCase()+title.slice(1);
  let n=alive().find(x=>x.title===title);
  if(!n){ const now=Date.now(); n={id:now.toString(36)+Math.random().toString(36).slice(2,8),title,html:'<p><br></p>',created:now,updated:now,deleted:null}; S.data.notes.push(n); }
  S.draftLayer?.destroy(); S.draftLayer=null; S.returnTo=null; openNote(n); persist();
  pnl.closePanel(false); show(editorScreen); showMenu(); focusEnd();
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
  if(S.findOpen && document.activeElement!==findInput) findRun(true);
  if(!dim) return; clearTimeout(lkT); lkT=setTimeout(()=>{ updateLinks(); spell.run(); },250); dim.clear();
  if(!st.focus || reading || !inEditor()) return;
  const s=getSelection(), cur=pos(s.focusNode,s.focusOffset).i;
  lines().forEach((l,i)=>{ if(i!==cur && l.textContent){ const r=document.createRange(); r.selectNodeContents(l); dim.add(r); } });
}
const spell = createSpeller({ editor, st, hasInk, wait, toast, lines, point, capture, restore, remember, insertPlain, touch, afterEdit, URL_RE,
  canCheck:()=>!reading && S.screen===editorScreen });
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
let breatheTimer=0, toolTimer=0, toolMode='dot', pointerHeld=false; S.lastPointer=matchMedia('(pointer:coarse)').matches?'touch':'mouse';
addEventListener('pointerdown', e => { S.lastPointer=e.pointerType||S.lastPointer; }, true);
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
  if(S.screen!==editorScreen || document.activeElement!==editor || !inEditor() || !s.isCollapsed || S.caretHold || editorScreen.classList.contains('flying')) return hideCaret();   /* caretHold: la hoja aún se anima (escalada) */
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
  if(S.screen!==editorScreen || document.activeElement!==editor || !inEditor() || composing && !s.isCollapsed || pointerHeld || editorScreen.classList.contains('flying') || app.classList.contains('panel-open') || S.cmOpen) return hideTool();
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
    const above=r.top-base.top-h-10, below=r.bottom-base.top+(S.lastPointer==='touch'?34:10);
    y = S.lastPointer==='touch' ? (below+h<visBottom?below:above) : (above>visTop?above:below);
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
  if(/^sp(\d|Add|Ign)$/.test(cmd)) return spell.act(cmd);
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
  if(reading||S.screen!==editorScreen||document.activeElement===editor||editor.contains(e.target)||e.target.closest('button,input,#tool,#findBar')) return;
  editor.focus({preventScroll:true}); const l=lines().at(-1); setCaret(l,l.textContent.length);
});
editor.addEventListener('focus', () => requestAnimationFrame(()=>{ placeCaret(true); rest(); scheduleTool(800); }));
editor.addEventListener('blur', () => { hideCaret(); setTimeout(imgHandle,0); setTimeout(()=>{ if(document.activeElement!==editor && !tool.contains(document.activeElement)) hideTool(); },80); });
new ResizeObserver(()=>{ imgHandle(); placeCaret(true); if(tool.classList.contains('show')) showTool(toolMode); }).observe(page);

/* ================= Notas ================= */
function openNote(n){
  if(n.kind==='board') return openBoard(n);
  if(reading) setReading(false,true);
  if(S.current && S.current!==n && !S.current.deleted) snapshot(S.current,true);
  snapshot(n);
  S.current=n; S.data.last=n.id;
  document.documentElement.dataset.card=n.kind==='card'?'on':''; boardBack.classList.toggle('show',n.kind==='card'); if(n.kind==='card') S.data.last=(boardOf(n)||S.board)?.id||S.data.last;
  noteTitle.value=n.title;
  editor.innerHTML=clean(n.html); render(model());
  undoStack=[]; redoStack=[]; lastKind=''; fresh=[]; inks.forEach(h=>h.clear());
  hideCaret(); hideTool(); goal=null; scroller.scrollTop=0; saveSoon(); updateWc(); setTimeout(spell.run,80);
}
noteTitle.addEventListener('input', () => { if(S.current){ S.current.title=noteTitle.value; S.current.updated=Date.now(); saveSoon(); } });
noteTitle.addEventListener('blur', () => { if(S.current && !noteTitle.value.trim()){ S.current.title=noteTitle.value='Sin título'; saveSoon(); } });
noteTitle.addEventListener('keydown', e => { if(e.key==='Enter' && !e.isComposing){ e.preventDefault(); editor.focus({preventScroll:true}); setCaret(lines()[0],0); } });

const backup = createBackup({ app, st, saveSt, toast, touch, persist, alive, newDraft, openNote, editor, editorScreen, $,
  redraw:()=>pnl.drawList(), leavePanel:g=>pnl.closePanel(g),   /* el panel se crea justo después */
  getUseIDB:()=>S.useIDB, getInSet:()=>S.inSet, getLastPointer:()=>S.lastPointer });
const pnl = createPanel({ $, app, welcome, titleScreen, editorScreen, editor, menuBtn, panel, list, homeBtn, readBtn, readFind, calm, markPurged, persist, applySt, alive, trashed, touch, show, closeLayer, newDraft, showMenu, inEditor, capture, restore, swap, exitRow, closeNmenu, openNmenu, vers, saveVers, snapshot, drawHistory, closeFind, boardScreen, boardBack, ICON_BOARD, popMenu, newBoard, openBoard, hideCaret, hideTool, openNote, backup, dueOf:()=>due });

const due = createDue({ $, ICON_BOARD, alive, app, buzz, calm, cardEl, closeLayer, closeNmenu, closePanel:pnl.closePanel, editorScreen, focusEnd, openBoard, openNote, select, show, showMenu, toast, welcome });
/* ---------- Menú contextual (clic derecho / pulsación larga) e imágenes ---------- */
const fakeAt=(x,y)=>({getBoundingClientRect:()=>({left:x,right:x,top:y,bottom:y})});
const cm=el('div'); cm.id='cm'; cm.setAttribute('role','toolbar'); cm.setAttribute('aria-label','Menú'); app.append(cm);
const BS=[['','Círculo','●'],['square','Cuadrado','■'],['diamond','Diamante','◆'],['triangle','Triángulo','▸'],['star','Estrella','✦']];
let cmImg=-1, cmSel=null, pressT=0, press=null, nCb=null; S.cmOpen=false;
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
  spell.cmWord=!ln&&spell.hit();   /* palabra mal escrita bajo el cursor: sugerencias arriba */
  if(spell.cmWord){ const d=el('div','cmr v'); spell.cmWord.sg=spell.sug(spell.cmWord.w);
    [...spell.cmWord.sg.map((w,k)=>['sp'+k,w]),['spAdd','Añadir al diccionario'],['spIgn','Ignorar']].forEach(([c,t])=>{ const b=el('button','',t); b.dataset.cmd=c; if(/^sp\d$/.test(c)) b.style.fontWeight=600; d.append(b); });
    cm.prepend(d); }
  const pr=(c,on)=>cm.querySelector(`[data-cmd="${c}"]`)?.setAttribute('aria-pressed',on);
  if(ln){ const a=ln.dataset.align||'', w=ln.dataset.w||''; pr('imgL',!a); pr('imgC',a==='center'); pr('imgR',a==='right'); pr('imgS',w==='s'); pr('imgM',w==='m'); pr('imgF',!w); }
  else{ const s=capture(), l=s&&lines()[s.a.i];
    ['bold','italic','underline'].forEach(c=>pr(c,document.queryCommandState(c))); if(l) pr(typeOf(l),true);
    cm.querySelector('[data-cmd="align"] path')?.setAttribute('d',AL_PATH[l?.dataset.align||'']);
    const u=cm.querySelector('[data-cmd="undo"]'), r=cm.querySelector('[data-cmd="redo"]'); if(u) u.disabled=!undoStack.length; if(r) r.disabled=!redoStack.length; }
  const a=app.getBoundingClientRect(), w=cm.offsetWidth||200, h=cm.offsetHeight||150;
  let px=Math.max(8,Math.min(x-a.left,a.width-w-8)), py=y-a.top; if(py+h>a.height-8) py=Math.max(8,py-h);
  cm.style.left=px+'px'; cm.style.top=py+'px'; placeSub(px,py,w,a); cm.classList.add('show'); S.cmOpen=true;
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
function closeCm(){ if(!S.cmOpen) return; S.cmOpen=false; cm.classList.remove('show'); document.removeEventListener('pointerdown',cmOut,true); }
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
  if((S.lastPointer==='touch'||spell.count()) && getSelection().isCollapsed && !e.target.closest?.('img')) caretAt(e.clientX,e.clientY);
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
  else{ const r=bCanvas.getBoundingClientRect(), x=(e.clientX-r.left)/zoom()-130, y=(e.clientY-r.top)/zoom()-20; popMenu([['Nueva tarjeta aquí',()=>addCard(x,y)],['Nueva tarjeta con imagen aquí',()=>addImgCard(x,y)]],a,boardScreen); }
});
list.addEventListener('contextmenu',e=>{
  const r=e.target.closest('.row'); if(!r || e.shiftKey || S.inTrash || S.inSet || S.hist) return;
  const n=S.data.notes.find(x=>x.id===r.dataset.id); if(!n) return; e.preventDefault();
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
  else if(!reading&&S.screen===editorScreen&&document.activeElement===editor){ const s=capture(), x=s&&s.a.i===s.b.i&&lines()[s.a.i]; if(x&&x.tagName==='P'&&x.querySelector('img')) l=x; }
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
  if(due.onKey(e)) return;
  if(S.cmOpen && e.key==='Escape'){ e.preventDefault(); closeCm(); return; }
  if((e.ctrlKey||e.metaKey) && !e.altKey && S.screen===boardScreen && !reading && !open && !S.cmOpen && !e.target?.closest?.('input,textarea,select,[contenteditable]')){   /* Ctrl+Z / Ctrl+Y en el tablero */
    const k=e.key.toLowerCase();
    if(k==='z'&&!e.shiftKey){ e.preventDefault(); bStep(-1); return; }
    if(k==='y'||(k==='z'&&e.shiftKey)){ e.preventDefault(); bStep(1); return; }
  }
  if(e.key==='Delete' && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && S.screen===boardScreen && !reading && !open && !S.cmOpen && !S.nmenu && selCount() && !e.target?.closest?.('input,textarea,select,[contenteditable]')){ e.preventDefault(); delCards(selList()); return; }   /* Supr: borra todas las tarjetas seleccionadas */
  if((e.ctrlKey||e.metaKey) && !e.altKey && e.key.toLowerCase()==='f' && S.screen===editorScreen && !open){ e.preventDefault(); openFind(); return; }
  if(e.key==='Escape' && getReframe()){ e.preventDefault(); setReframe(null); return; }
  if(e.key==='Escape' && S.findOpen){ e.preventDefault(); closeFind(); return; }
  if(e.key==='Escape' && S.nmenu){ e.preventDefault(); closeNmenu(); return; }
  if(e.key==='Escape' && reading && !open){ setReading(false); return; }
  if(e.key==='Escape' && S.screen===editorScreen && S.current?.kind==='card' && !open){ e.preventDefault(); backToBoard(); return; }
  if(e.key==='Escape'){
    if(open){ if(!S.panelLayer?.native()){ e.preventDefault(); pnl.closePanel(true); } }
    else if(tool.classList.contains('menu')||tool.classList.contains('tbl')){ e.preventDefault(); hideTool(); }
    else if(S.screen===titleScreen && S.draftLayer && !S.draftLayer.native()){ e.preventDefault(); cancelDraft(); }
    return;
  }
  if(e.altKey && !e.ctrlKey && S.screen!==welcome){
    if(e.code==='KeyP' && menuBtn.classList.contains('show')){ e.preventDefault(); open?pnl.closePanel(true):pnl.openPanel(); }
    else if(e.code==='KeyN'){ e.preventDefault(); if(open) pnl.closePanel(false); newDraft(); titleInput.focus(); }
    return;
  }
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){ e.preventDefault(); persist(S.current||S.board); window.__aureaCloud?.flush(); if(canStore) toast('Ya está guardado.'); return; }
  if(S.screen===titleScreen && !open && document.activeElement!==titleInput && e.key.length===1 && !e.ctrlKey && !e.metaKey && e.key!==' ') titleInput.focus();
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
window.__aureaGetNotes = () => S.data.notes;
function applyRemoteNotes(remote){
  const num=v=>Number.isFinite(v)?v:0, stamp=n=>Math.max(num(n.updated),num(n.deleted));
  const lim=Date.now()-30*864e5, bump=[];
  let changed=false;
  for(const x of remote){
    if(!x || typeof x.id!=='string') continue;
    const id=x.id.slice(0,40);
    if(x.purged){   /* «lápida»: otro dispositivo la eliminó para siempre */
      const i=S.data.notes.findIndex(n=>n.id===id);
      if(i>=0){ S.data.notes.splice(i,1); changed=true; try{ delete vers[id]; saveVers(); }catch(_){} }
      sent.delete(id);
      continue;
    }
    if(typeof x.html!=='string') continue;
    const mine=S.data.notes.find(n=>n.id===id);
    if(!mine && num(x.deleted) && num(x.deleted)<lim){ markPurged(id); continue; }   /* papelera vencida */
    const inc={id, title:String(x.title||'Sin título').slice(0,140), html:clean(x.html), created:num(x.created)||Date.now(), updated:num(x.updated)||Date.now(), deleted:num(x.deleted)||null, pinned:!!x.pinned, due:num(x.due)||null, dueT:!!x.dueT, kind:x.kind==='board'?'board':undefined, cards:x.kind==='board'?cleanCards(x.cards):undefined, gone:x.kind==='board'?cleanGone(x.gone):undefined};
    if(!mine){ S.data.notes.push(inc); sent.set(id,sigOf(inc)); recSigs(inc); changed=true; }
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
      const editing=(mine.cards && S.current && S.current.kind==='card' && mine.cards.includes(S.current))?S.current:null;
      if(editing && document.activeElement===editor) editing.html=editor.innerHTML;
      const oldCards=mine.cards?[...mine.cards]:[]; let rebuilt=false;
      Object.assign(mine,inc); recSigs(mine); sent.set(id,sigOf(mine)); changed=true;
      if(editing){
        const nc=mine.cards?.find(c=>c.id===editing.id);
        if(!nc){ S.current=null; if(S.screen===editorScreen){ openBoard(mine); rebuilt=true; } }
        else if(document.activeElement===editor){ nc.html=editing.html; S.current=nc; mine.updated=Date.now(); bump.push(mine); }   /* gana lo que estás escribiendo */
        else { S.current=nc; if(S.screen===editorScreen) openNote(nc); }
      }else{
        if(mine.deleted && mine===S.current){   /* la borraron en otro dispositivo mientras estaba abierta */
          const o=alive().find(n=>n.kind!=='board');
          if(S.screen===editorScreen){ if(o) openNote(o); else { S.current=null; S.data.last=null; pnl.closePanel(false); newDraft(); } }
          else S.current=null;
        }else if(mine===S.current && S.screen===editorScreen && document.activeElement!==editor) openNote(mine);
        if(mine===S.board && S.screen===boardScreen){ refreshBoardCards(oldCards); rebuilt=true; }
      }
      if(!rebuilt && mine===S.board && mine.kind==='board') refreshBoardCards(oldCards);   /* también con la hoja de una tarjeta abierta */
    }
  }
  if(changed){
    saveLocal();
    if(app.classList.contains('panel-open') && !S.inSet && !S.hist) pnl.drawList();
  }
  for(const m of bump) persist(m);
}
if(migrate) saveLocal();   /* migración única desde localStorage */
/* Enganche para las pruebas (tests/smoke.py): no se usa en la app */
window.__aureaTest={ toast, mergeBoardCards, applyRemoteNotes, getData:()=>S.data, whenSaved:()=>lastWrite };
/* El módulo de Firebase se ejecuta DESPUÉS de este script (los módulos son diferidos):
   dejamos los enganches listos y el módulo los recoge al arrancar. */
window.__aureaHooks = { onSync: applyRemoteNotes, onAuthUi: () => { if(app.classList.contains('panel-open') && S.inSet) pnl.drawList(); } };
if(window.__aureaCloud) Object.assign(window.__aureaCloud, window.__aureaHooks);
/* ============ Fin 3.3 ============ */
})().catch(e=>console.error('AUREa:',e)).finally(()=>window.__aureaResolve?.());
