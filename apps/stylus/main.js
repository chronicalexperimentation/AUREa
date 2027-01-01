import { cloud, hooks, appReady } from '../../core/cloud.js';
import { createEditor } from './editor.js';
import { createFormat } from './format.js';
import { createContext } from './context.js';
import { toast } from '../../ui/toast.js';
import { createRemote } from './remote.js';
import { createBoard } from './board.js';
import { buzz } from '../../ui/haptics.js';
import { loadVersions } from '../../core/versions.js';
import { st, saveSt, applyTheme } from '../../ui/theme.js';
import './types.js';
import { migrateData, upgrade } from '../../core/format.js';
import { IDB, OLD_COPY, withTimeout, okData, stampData, isQuota } from '../../core/storage.js';
import { clean, cleanGone, uid } from '../../core/sanitize.js';
import { mergeBoardCards } from '../../core/merge.js';
import { linksOf } from '../../core/links.js';
import { S } from '../../core/state.js';
import { createBackup, mdOf } from './backup.js';
import { createPanel } from './panel.js';
import { el } from '../../ui/dom.js';
import { fold, plain } from '../../core/text.js';
import { createDue } from './due.js';

(async () => {
'use strict';
const hub={};   /* nombres compartidos entre main.js, editor.js, format.js y context.js */
const link=(k,get,set)=>Object.defineProperty(hub,k,{get,set});
link('editor', ()=>editor);
link('touch', ()=>touch, v=>{ touch=v; });
link('calm', ()=>calm);
link('MD', ()=>MD);
link('indentLines', ()=>indentLines, v=>{ indentLines=v; });
link('imgFileOf', ()=>imgFileOf);
link('reading', ()=>reading, v=>{ reading=v; });
link('tool', ()=>tool);
link('findInput', ()=>findInput);
link('findRun', ()=>findRun, v=>{ findRun=v; });
link('wait', ()=>wait);
link('editorScreen', ()=>editorScreen);
link('page', ()=>page);
link('caret', ()=>caret);
link('scroller', ()=>scroller);
link('app', ()=>app);
link('coarse', ()=>coarse);
link('openFind', ()=>openFind, v=>{ openFind=v; });
link('bCanvas', ()=>bCanvas);
link('cardOf', ()=>cardOf);
link('select', ()=>select);
link('openCardMenu', ()=>openCardMenu);
link('zoom', ()=>zoom);
link('popMenu', ()=>popMenu);
link('addCard', ()=>addCard);
link('addImgCard', ()=>addImgCard);
link('boardScreen', ()=>boardScreen);
link('list', ()=>list);
link('openNmenu', ()=>openNmenu, v=>{ openNmenu=v; });
link('panel', ()=>panel);
link('imgErr', ()=>imgErr);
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
  /* Formato v2: primero una copia intacta en este dispositivo; sin copia no se migra. La primera copia nunca se pisa */
  if(S.useIDB && await migrateData(S.data, async j=>{ if(typeof await withTimeout(IDB.get(OLD_COPY))!=='string') await withTimeout(IDB.set(OLD_COPY,j),15000); })==='migrado') migrate=true;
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
  cloud?._purgeSend?.();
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
  const cl=cloud;
  if(cl){
    if(changedNote && typeof changedNote.id==='string'){ sent.set(changedNote.id,sigOf(changedNote)); cl.queue(changedNote); }
    /* red de seguridad: cualquier nota cuyo sello cambió desde el último envío */
    for(const n of S.data.notes){ const sg=sigOf(n); if(sent.get(n.id)!==sg){ sent.set(n.id,sg); cl.queue(n); } }
  }
}
const saveSoon = n => { clearTimeout(saveTimer); saveTimer=setTimeout(()=>persist(n),700); };
addEventListener('pagehide', ()=>{ persist(); mirrorShort(); });
document.addEventListener('visibilitychange', () => { if(document.hidden){ persist(); mirrorShort(); cloud?.flush(); } });

/* ================= Ajustes ================= */
/* (los ajustes y el tema viven en ui/theme.js) */
function applySt(){
  const r=document.documentElement;
  applyTheme();
  r.dataset.tw=st.tw?'on':''; r.dataset.wc=st.count?'on':''; updateWc(); syncBoardFocus();
  hub.updateFocus(); hub.spell.setup();
  if(S.screen===editorScreen) requestAnimationFrame(()=>{ hub.placeCaret(true); if(st.tw) hub.keepVisible(); });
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
  if(next!==editorScreen){ hub.hideCaret(); hub.hideTool(); }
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
  if(last && (back || st.start!=='new')){ if(last.kind==='board'){ openBoard(last); return; } openNote(last); show(editorScreen); showMenu(); hub.focusEnd(); return; }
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
    const b=upgrade({id:uid(),kind:'board',title,html:'',created:now,updated:now,deleted:null,cards:[]});
    S.data.notes.push(b); persist(b); openBoard(b); return;
  }
  const note=upgrade({id:uid(), title, html:'<p><br></p>', created:now, updated:now, deleted:null});
  S.data.notes.push(note);

  const src=rel(titleInput.getBoundingClientRect()), scs=getComputedStyle(titleInput);
  const font=`${scs.fontWeight} ${scs.fontSize} ${scs.fontFamily}`, fromColor=scs.color, fromSize=parseFloat(scs.fontSize);
  const ctx=document.createElement('canvas').getContext('2d'); ctx.font=font;
  const textW=Math.min(ctx.measureText(title).width+2, src.width);

  openNote(note); persist(note);
  if(!calm.matches) editorScreen.classList.add('flying');
  show(editorScreen);
  menuBtn.classList.remove('show','faint');
  editor.focus({preventScroll:true}); hub.setCaret(hub.lines()[0],0);   /* dentro del gesto: el teclado no se cierra */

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
    hub.placeCaret(true); hub.scheduleTool(500);
  };
}

createEditor(hub);   /* ver editor.js */
/* ---------- Modo lectura ---------- */
let reading=false, readSel=null, chromeTimer=null, rtTimer=null, lastTop=0, readLock=0;
const rt=$('rt'), hoverSel='#menuBtn:hover,#homeBtn:hover,#readFind:hover,#noteTitle:hover';
function tweenScroll(to,ms=560){
  to=Math.max(0,to); hub.goal=null;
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
  const n=hub.lines().map(l=>l.textContent).join(' ').match(/\S+/g)?.length||0;
  rt.textContent=`${Math.max(1,Math.ceil(n/220))} min de lectura`; rt.classList.add('show');
  clearTimeout(rtTimer); rtTimer=setTimeout(()=>rt.classList.remove('show'),3800);
}
function setReading(on,silent){
  if(reading===on) return;
  let l=null, top=0; const sr=scroller.getBoundingClientRect();
  if(!silent && S.screen===editorScreen){
    const g=getSelection(); readSel=on?hub.capture():readSel;
    l=hub.inEditor()&&g.rangeCount ? hub.lines()[hub.pos(g.focusNode,g.focusOffset).i] : hub.lines().find(x=>x.getBoundingClientRect().bottom>sr.top+sr.height/2)||hub.lines().at(-1);
    top=l?.getBoundingClientRect().top||0;
  }
  reading=on; hub.hideTool(); hub.hideCaret();
  document.documentElement.dataset.read=on?'on':'';
  editor.contentEditable=on?'false':'true'; $('noteTitle').readOnly=on;
  readBtn.setAttribute('aria-pressed',on); readBtn.title=on?'Salir del modo lectura':'Modo lectura'; readFind.classList.toggle('show',on&&S.screen===editorScreen); hub.updateFocus(); readLock=performance.now()+800; lastTop=scroller.scrollTop;
  if(on){ chrome(false); showReadTime(); }
  else{ clearTimeout(chromeTimer); delete document.documentElement.dataset.chrome; clearTimeout(rtTimer); rt.classList.remove('show'); }
  if(on){ getSelection().removeAllRanges(); editor.blur(); }
  else if(!silent && S.lastPointer!=='touch'){ editor.focus({preventScroll:true}); if(readSel) hub.restore(readSel); }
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
  hub.findHl?.clear(); findRanges=[];
  const q=fold(findInput.value);
  if(q) for(const l of hub.lines()){
    const t=fold(l.textContent); let i=t.indexOf(q);
    while(i>=0){ const r=document.createRange(); r.setStart(...hub.point(l,i)); r.setEnd(...hub.point(l,i+q.length)); findRanges.push(r); hub.findHl?.add(r); i=t.indexOf(q,i+q.length); }
  }
  findIdx=keep?Math.max(0,Math.min(findIdx,findRanges.length-1)):0;
  findShow(!keep);
}
function findShow(scroll){
  hub.findCur?.clear(); const n=findRanges.length;
  findCount.textContent=!findInput.value?'':n?`${findIdx+1} de ${n}`:'Sin resultados';
  if(!n) return; const r=findRanges[findIdx]; hub.findCur?.add(r);
  if(scroll){ const b=r.getBoundingClientRect(), sr=scroller.getBoundingClientRect(); if(b.top<sr.top+80||b.bottom>sr.bottom-90) hub.glide(scroller.scrollTop+b.top-(sr.top+sr.height*.35)); }
}
function findStep(d){ if(!findRanges.length) return; findIdx=(findIdx+d+findRanges.length)%findRanges.length; findShow(true); }
function openFind(){
  if(S.screen!==editorScreen) return;
  findReturn=hub.capture(); hub.hideTool(); S.findOpen=true; findBar.inert=false; findBar.classList.add('show');
  findInput.focus({preventScroll:true}); findInput.select(); if(findInput.value) findRun();
}
function closeFind(){
  if(!S.findOpen) return; S.findOpen=false; findBar.classList.remove('show'); findBar.inert=true;
  hub.findHl?.clear(); hub.findCur?.clear(); findRanges=[];
  if(S.screen===editorScreen && !app.classList.contains('panel-open')){ editor.focus({preventScroll:true}); if(findReturn) hub.restore(findReturn); }
  findReturn=null;
}
findInput.addEventListener('input',()=>findRun());
findInput.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); findStep(e.shiftKey?-1:1); } });
$('findPrev').addEventListener('click',()=>findStep(-1));
$('findNext').addEventListener('click',()=>findStep(1));
$('findClose').addEventListener('click',closeFind);

/* ================= Tableros (ver board.js) ================= */
const board = createBoard({ $, app, editor, editorScreen, calm, EASE, cardSig, CARD_KEYS, persist, closeNmenu, outsideMenu, setReading, show, showMenu, openNote, focusEnd:hub.focusEnd, closeLayer, placeCaret:(...a)=>hub.placeCaret(...a), rest:(...a)=>hub.rest(...a), touch, closeFind, hideTool:(...a)=>hub.hideTool(...a), hideCaret:(...a)=>hub.hideCaret(...a), fileToURL:(...a)=>hub.fileToURL(...a), saveSoon,
  reading:()=>reading, canStore:()=>canStore, lastWrite:()=>lastWrite, get due(){ return due; }, get pnl(){ return pnl; } });
const { bRecord, syncBoardFocus, boardScreen, boardBack, openBoard, imgFileOf, coarse, boardOf, bCanvas, cardOf, select, openCardMenu, popMenu, addCard, addImgCard, imgErr, bStep, delCards, setReframe, backToBoard, cardEl, ICON_BOARD, newBoard, refreshBoardCards, selCount, selList, zoom, getReframe } = board;
/* ---------- Atajos, sangría, enlaces, contador, duplicar y nota de hoy ---------- */
const MD=new Map([['#','h'],['-','bullet'],['*','bullet'],['1.','number'],['[]','check'],['>','quote']]);
function indentLines(dir){
  const sel=hub.capture(); if(!sel) return; const m=hub.model(); let ch=false;
  for(let i=sel.a.i;i<=sel.b.i;i++) if(/^(bullet|number|check)$/.test(m[i].type)){
    const was=+m[i].lv||0, v=Math.max(0,Math.min(2,was+dir)); if(v!==was){ m[i].lv=v||''; ch=true; } }
  if(!ch) return; hub.remember('block'); hub.render(m); hub.restore(sel); touch(); hub.afterEdit();
}
const hrefOf=u=>/^www\./i.test(u)?'https://'+u:u;
function urlAt(){
  const s=hub.capture(); if(!s||s.a.i!==s.b.i||s.a.o!==s.b.o) return null;
  for(const m of hub.lines()[s.a.i].textContent.matchAll(hub.URL_RE)) if(s.a.o>=m.index && s.a.o<=m.index+m[0].length) return m[0];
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
  const n=hub.lines().map(l=>l.textContent).join(' ').match(/\S+/g)?.length||0;
  wc.textContent=`${n} ${n===1?'palabra':'palabras'}`;
}
function dupNote(n){
  const now=Date.now();
  S.data.notes.push({...n,cards:n.cards?JSON.parse(JSON.stringify(n.cards)).map(c=>({...c,id:uid()})):undefined,links:linksOf(n),id:uid(),title:(n.title+' (copia)').slice(0,140),created:now,updated:now,deleted:null,pinned:false});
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
  if(!n){ const now=Date.now(); n=upgrade({id:uid(),title,html:'<p><br></p>',created:now,updated:now,deleted:null}); S.data.notes.push(n); }
  S.draftLayer?.destroy(); S.draftLayer=null; S.returnTo=null; openNote(n); persist();
  pnl.closePanel(false); show(editorScreen); showMenu(); hub.focusEnd();
});

createFormat(hub);   /* ver format.js */
/* ================= Notas ================= */
function openNote(n){
  if(n.kind==='board') return openBoard(n);
  if(reading) setReading(false,true);
  if(S.current && S.current!==n && !S.current.deleted) snapshot(S.current,true);
  snapshot(n);
  S.current=n; S.data.last=n.id;
  document.documentElement.dataset.card=n.kind==='card'?'on':''; boardBack.classList.toggle('show',n.kind==='card'); if(n.kind==='card') S.data.last=(boardOf(n)||S.board)?.id||S.data.last;
  noteTitle.value=n.title;
  editor.innerHTML=clean(n.html); hub.render(hub.model());
  hub.undoStack=[]; hub.redoStack=[]; hub.lastKind=''; hub.fresh=[]; hub.inks.forEach(h=>h.clear());
  hub.hideCaret(); hub.hideTool(); hub.goal=null; scroller.scrollTop=0; saveSoon(); updateWc(); setTimeout(hub.spell.run,80);
}
noteTitle.addEventListener('input', () => { if(S.current){ S.current.title=noteTitle.value; S.current.updated=Date.now(); saveSoon(); } });
noteTitle.addEventListener('blur', () => { if(S.current && !noteTitle.value.trim()){ S.current.title=noteTitle.value='Sin título'; saveSoon(); } });
noteTitle.addEventListener('keydown', e => { if(e.key==='Enter' && !e.isComposing){ e.preventDefault(); editor.focus({preventScroll:true}); hub.setCaret(hub.lines()[0],0); } });

const backup = createBackup({ recSigs, app, st, saveSt, toast, touch, persist, alive, newDraft, openNote, editor, editorScreen, $,
  redraw:()=>pnl.drawList(), leavePanel:g=>pnl.closePanel(g),   /* el panel se crea justo después */
  getUseIDB:()=>S.useIDB, getInSet:()=>S.inSet, getLastPointer:()=>S.lastPointer });
const pnl = createPanel({ $, app, welcome, titleScreen, editorScreen, editor, menuBtn, panel, list, homeBtn, readBtn, readFind, calm, markPurged, persist, applySt, alive, trashed, touch, show, closeLayer, newDraft, showMenu, inEditor:hub.inEditor, capture:hub.capture, restore:hub.restore, swap, exitRow, closeNmenu, openNmenu, vers, saveVers, snapshot, drawHistory, closeFind, boardScreen, boardBack, ICON_BOARD, popMenu, newBoard, openBoard, hideCaret:hub.hideCaret, hideTool:hub.hideTool, openNote, backup, dueOf:()=>due });

const due = createDue({ $, ICON_BOARD, alive, app, buzz, calm, cardEl, closeLayer, closeNmenu, closePanel:pnl.closePanel, editorScreen, focusEnd:hub.focusEnd, openBoard, openNote, select, show, showMenu, toast, welcome });
createContext(hub);   /* ver context.js */
/* ---------- Atajos de escritorio ---------- */
addEventListener('keydown', e => {
  const open=app.classList.contains('panel-open');
  if(due.onKey(e)) return;
  if(S.cmOpen && e.key==='Escape'){ e.preventDefault(); hub.closeCm(); return; }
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
    else if(tool.classList.contains('menu')||tool.classList.contains('tbl')){ e.preventDefault(); hub.hideTool(); }
    else if(S.screen===titleScreen && S.draftLayer && !S.draftLayer.native()){ e.preventDefault(); cancelDraft(); }
    return;
  }
  if(e.altKey && !e.ctrlKey && S.screen!==welcome){
    if(e.code==='KeyP' && menuBtn.classList.contains('show')){ e.preventDefault(); open?pnl.closePanel(true):pnl.openPanel(); }
    else if(e.code==='KeyN'){ e.preventDefault(); if(open) pnl.closePanel(false); newDraft(); titleInput.focus(); }
    return;
  }
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){ e.preventDefault(); persist(S.current||S.board); cloud?.flush(); if(canStore) toast('Ya está guardado.'); return; }
  if(S.screen===titleScreen && !open && document.activeElement!==titleInput && e.key.length===1 && !e.ctrlKey && !e.metaKey && e.key!==' ') titleInput.focus();
});

/* ---------- Teclado en pantalla ---------- */
const vv=window.visualViewport;
if(vv){
  const fit=()=>{
    const covered=vv.scale<1.05 && document.documentElement.clientHeight-vv.height>120;
    app.style.height=covered?vv.height+'px':'';
    if(covered) scrollTo(0,0);
    if(document.activeElement===editor) requestAnimationFrame(hub.keepVisible);
  };
  vv.addEventListener('resize',fit);
}

applySt();
Promise.race([document.fonts?.ready ?? Promise.resolve(), wait(1200)]).then(intro);

/* ============ 3.3 · Sincronización: recepción desde la nube ============ */
hooks.getNotes = () => S.data.notes;
const { applyRemoteNotes } = createRemote({ vers, saveVers, sent, markPurged, sigOf, recSigs, editor, editorScreen, boardScreen, openBoard, openNote, alive, pnl, newDraft, refreshBoardCards, saveLocal, app, persist });
if(migrate) saveLocal();   /* migración única desde localStorage */
/* Enganche para las pruebas (tests/smoke.py): no se usa en la app */
window.__aureaTest={ toast, mergeBoardCards, applyRemoteNotes, getData:()=>S.data, whenSaved:()=>lastWrite };
/* El módulo de Firebase se ejecuta DESPUÉS de este script (los módulos son diferidos):
   dejamos los enganches listos y el módulo los recoge al arrancar. */
Object.assign(hooks, { onSync: applyRemoteNotes, onAuthUi: () => { if(app.classList.contains('panel-open') && S.inSet) pnl.drawList(); } });
/* ============ Fin 3.3 ============ */
})().catch(e=>console.error('AUREa:',e)).finally(appReady);
