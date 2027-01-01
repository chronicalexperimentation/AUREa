/* Tableros de Stylus: tarjetas, gestos, zoom e historial del tablero.
   Todo el estado propio (selección, gesto, zoom, historial) es privado de este módulo.
   Lo de fuera se recibe en `d`; lo que otros necesitan se devuelve al final. */
import { S } from '../../core/state.js';
import { upgrade } from '../../core/format.js';
import { el } from '../../ui/dom.js';
import { plain } from '../../core/text.js';
import { ICON_DOTS } from './icons.js';
import { clean, COLORS, SHAPES, uid } from '../../core/sanitize.js';
import { st } from '../../ui/theme.js';
import { buzz } from '../../ui/haptics.js';
import { toast } from '../../ui/toast.js';

export function createBoard(d){
const { $, app, editor, editorScreen, calm, EASE, cardSig, CARD_KEYS, persist, closeNmenu, outsideMenu, setReading, show, showMenu, openNote, focusEnd, closeLayer, placeCaret, rest, touch, closeFind, hideTool, hideCaret, fileToURL, saveSoon } = d;
const boardScreen=$('boardScreen'), bView=$('bView'), bCanvas=$('bCanvas'), bTitle=$('bTitle'), bMag=$('bMag'), gX=$('gX'), gY=$('gY'), boardBack=$('boardBack');
const CNAME=['Papel','Arena','Terracota','Rosa','Salvia','Menta','Cielo','Lavanda'], SNAME=['Lisa','Tarea','Pestaña'];
const ICON_BOARD='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="6" height="8" rx="1.5"/><rect x="11" y="3" width="6" height="5" rx="1.5"/><rect x="11" y="10" width="6" height="7" rx="1.5"/><rect x="3" y="13" width="6" height="4" rx="1.5"/></svg>';
const FH=40, GAP=14, SNAP=12, MARGIN=48, coarse=matchMedia('(pointer:coarse)');
let sel=null, sels=new Set(), mq=null, bZ=1, snapOn=false, bz=1, gest=null, movedAt=0, keyT=0;
const eh=c=>c.fold&&c.shape==='tab'?FH:c.h;
/* Historial del tablero: instantáneas de las tarjetas tras cada cambio; Ctrl+Z deshace y Ctrl+Y / Ctrl+Mayús+Z rehace */
let bHist=null, bApplying=false;
const bSnap=()=>S.board.cards.map(c=>({...c}));
const bSame=(a,b)=>a.length===b.length&&a.every(x=>{ const y=b.find(z=>z.id===x.id); return y&&sameCard(x,y); });
function bRecord(){
  if(bApplying||!S.board||S.screen!==boardScreen) return;
  const sn=bSnap();
  if(!bHist||bHist.id!==S.board.id){ bHist={id:S.board.id,st:[sn],i:0}; return; }
  if(bSame(bHist.st[bHist.i],sn)) return;
  bHist.st.splice(bHist.i+1,Infinity,sn); if(bHist.st.length>100) bHist.st.shift(); bHist.i=bHist.st.length-1;
}
function bApply(sn){
  const now=Date.now(), cur=new Map(S.board.cards.map(c=>[c.id,c])), want=new Set(sn.map(c=>c.id)), gone=S.board.gone=S.board.gone||{}, old=S.board.cards;
  for(const [id,c] of cur) if(!want.has(id)){ gone[id]=Math.max(now,(c.updated||0)+1); cardSig.delete(id); }
  S.board.cards=sn.map(x=>{ const o=cur.get(x.id); delete gone[x.id]; if(o&&sameCard(o,x)) return o; return {...x,updated:now}; });
  S.board.updated=now; refreshBoardCards(old); persist();
}
function bBatch(fn){ const was=bApplying; bApplying=true; try{ fn(); } finally{ bApplying=was; } if(!was) bRecord(); }   /* varios cambios = un solo paso del historial */
function bStep(d){
  if(!S.board||gest||mq||S.screen!==boardScreen) return; bRecord();
  const h=bHist; if(!h||h.id!==S.board.id) return; const j=h.i+d; if(j<0||j>=h.st.length) return;
  bApplying=true; try{ h.i=j; bApply(h.st[j]); } finally{ bApplying=false; }
  h.st[h.i]=bSnap();
}
const cardEl=c=>[...bCanvas.children].find(x=>x.dataset?.id===c.id);
const cardOf=e=>S.board?.cards.find(c=>c.id===e.dataset.id);
const boardOf=c=>S.data.notes.find(b=>b.kind==='board'&&b.cards?.includes(c));
const firstLine=c=>plain(c.html).split(' · ')[0];
/* ---- Fusión por tarjeta ----
   Cada tarjeta lleva su sello `updated`; las borradas dejan una «lápida» en board.gone ({id: instante}).
   Así dos dispositivos que editan tarjetas distintas del mismo tablero se suman en vez de pisarse. */
function popMenu(items,btn,host,right){   /* menú flotante genérico; items: [texto,acción,desactivado] o nodos */
  closeNmenu(); const m=el('div','nmenu'); m.setAttribute('role','menu');
  for(const it of items){ if(it instanceof Node){ m.append(it); continue; } const b=el('button','',it[0]); b.disabled=!!it[2]; b.onclick=()=>{ closeNmenu(); it[1](); }; m.append(b); }
  host.append(m);
  const hr=host.getBoundingClientRect(), br=btn.getBoundingClientRect(), h=m.offsetHeight, w=m.offsetWidth;
  m.style.left=Math.max(8,Math.min(right?br.right-hr.left-w:br.left-hr.left,hr.width-w-8))+'px';
  let top=br.bottom-hr.top+4; if(top+h>hr.height-8) top=Math.max(8,br.top-hr.top-h-4); m.style.top=top+'px'; m.style.transformOrigin=right?'top right':'top left';
  if(!calm.matches) m.animate([{opacity:0,transform:'scale(.94) translateY(-4px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
  S.nmenu=m; setTimeout(()=>document.addEventListener('pointerdown',outsideMenu,true));
}
function newBoard(){
  const now=Date.now(), b=upgrade({id:uid(),kind:'board',title:'Tablero',html:'',created:now,updated:now,deleted:null,cards:[]});
  S.data.notes.push(b); persist(b); S.returnTo=null; d.pnl.closePanel(false); openBoard(b);
}
function openBoard(b){
  if(d.reading()) setReading(false,true);
  bZ=1; zTarget=1; cancelAnimationFrame(zT); bCanvas.style.zoom=''; syncZ(1); $('bPct').textContent='100%';
  S.draftLayer?.destroy(); S.draftLayer=null; S.current=null; S.board=b; sel=null; S.data.last=b.id; bTitle.value=b.title;
  document.documentElement.dataset.card=''; boardBack.classList.remove('show');
  bCanvas.querySelectorAll('.card').forEach(e=>e.remove()); b.cards.forEach(makeCard); sizeCanvas(); syncBoardFocus(); moveMag();
  show(boardScreen); showMenu(); persist();
  requestAnimationFrame(()=>{ bView.scrollLeft=b.cards.length?Math.max(0,Math.min(...b.cards.map(c=>c.x))-MARGIN):0; bView.scrollTop=b.cards.length?Math.max(0,Math.min(...b.cards.map(c=>c.y))-MARGIN-20):0; });
}
function sizeCanvas(){
  const cs=S.board.cards; let mx=0,my=0;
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
  e.dataset.done=c.done&&c.shape==='task'?'1':''; e.querySelector('.c-head .due')?.remove(); if(c.due) e.querySelector('.c-head').append(d.due.dueBadge(c,e.dataset.done==='1'));
  refit(e);
}
const refit=e=>requestAnimationFrame(()=>{ const b=e.querySelector('.c-body'); e.classList.toggle('over',b.scrollHeight>b.clientHeight+2); });
function select(c){
  sels=new Set(c?[c]:[]); sel=c; bCanvas.querySelectorAll('.card').forEach(e=>e.classList.toggle('sel',!!c&&e.dataset.id===c.id));
  if(c){ const e=cardEl(c); if(e) e.style.zIndex=++bz; }
  syncBoardFocus(); moveMag();
}
function syncBoardFocus(){ bView.dataset.focus=(st.focus&&sels.size&&S.screen===boardScreen)?'on':''; }
function moveMag(){
  const on=sel&&coarse.matches&&!d.reading()&&S.screen===boardScreen;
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
  const all=[...new Set([...q.keep,...S.board.cards.filter(c=>c.x<l+w&&c.x+c.w>l&&c.y<t+h&&c.y+eh(c)>t)])], key=all.map(c=>c.id).join();
  if(key!==q.key){ q.key=key; setSel(all); }
  requestAnimationFrame(tickMq);
}
/* buzz (háptica) ahora vive en ui/haptics.js */
const near=(v,ls)=>{ let b=null; for(const l of ls) if(Math.abs(l-v)<=SNAP&&(b===null||Math.abs(l-v)<Math.abs(b-v))) b=l; return b; };
function axis(ms,sets){ let best=null; ms.forEach((m,i)=>{ const l=near(m,sets[i]); if(l!==null&&(best===null||Math.abs(l-m)<Math.abs(best.d))) best={d:l-m,l}; }); return best; }
function applyGest(){
  const g=gest, c=g.c, snapping=g.shift||snapOn, o=S.board.cards.filter(x=>!g.items.some(i=>i.o===x));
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
  const cl=src.map(o=>{ const d={...o,id:uid(),updated:Date.now()}; S.board.cards.push(d); makeCard(d); return d; }), c2=cl[src.indexOf(c)];
  setSel(cl); sel=c2; sizeCanvas(); S.board.updated=Date.now(); persist(); buzz(10);
  if(!calm.matches) cl.forEach(d=>cardEl(d)?.animate([{scale:.94,opacity:0},{scale:1,opacity:1}],{duration:420,easing:EASE}));
  return {src:cl,el2:cardEl(c2),c2};
}
bCanvas.addEventListener('pointerdown',e=>{
  if(e.target.closest('#bMag')) return;
  const el_=e.target.closest('.card'); if(!el_){
    const keep=e.shiftKey?[...sels]:[]; select(null); closeNmenu(); setReframe(null);
    if(e.pointerType==='mouse'&&e.button===0&&!d.reading()){
      const r=bCanvas.getBoundingClientRect(), x=(e.clientX-r.left)/bZ, y=(e.clientY-r.top)/bZ;
      mq={id:e.pointerId,x0:x,y0:y,vx:x,vy:y,tx:x,ty:y,keep,key:''}; bCanvas.setPointerCapture(e.pointerId); tickMq();
    }
    return;
  }
  const c=cardOf(el_);
  if(c&&!d.reading()&&e.pointerType==='mouse'&&e.button===0&&(e.ctrlKey||e.metaKey)&&e.shiftKey){   /* Ctrl + Mayús + clic: suma o resta esa tarjeta */
    const n=new Set(sels); n.has(c)?n.delete(c):n.add(c); setSel([...n]); closeNmenu(); setReframe(null); e.preventDefault(); return;
  }
  const wasSel=!!c&&sels.has(c); downSel=wasSel;
  if(sels.has(c)&&sels.size>1) sel=c; else select(c); if(d.reading()||!c) return;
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
    movedAt=performance.now(); S.board.updated=Date.now(); persist(); if(e) refit(e);
    if(g.mode==='drag') for(const m of g.items){ const k=cardEl(m.o); if(!k) continue; const fin=`translate(${m.o.x}px,${m.o.y}px)`; k.animate([{transform:k.style.transform},{transform:fin}],{duration:170,easing:EASE}); k.style.transform=fin; }
  }
};
bCanvas.addEventListener('pointerup',endGest); bCanvas.addEventListener('pointercancel',endGest);
/* Botón central + arrastrar: desplaza el lienzo como en Photoshop / Illustrator */
let mp=null;
bView.addEventListener('pointerdown',e=>{
  if(e.button!==1||e.pointerType!=='mouse'||S.screen!==boardScreen) return;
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
  let li=e.target.closest('.c-body ul[data-type="check"]>li');   /* marcar una casilla sin abrir el editor (también en lectura) */
  const ul=!li&&e.target.closest('.c-body ul[data-type="check"]');   /* el hueco a la izquierda también vale: el dedo no es preciso */
  if(ul) li=[...ul.children].find(x=>{ const r=x.getBoundingClientRect(); return e.clientY>=r.top&&e.clientY<=r.bottom; });
  if(li && !e.target.closest('[contenteditable="true"]') && e.clientX<li.getBoundingClientRect().left && !(bCanvas.dataset.lz&&!downSel)){
    buzz(8); if(li.dataset.done==='true') delete li.dataset.done; else li.dataset.done='true';
    c.html=li.closest('.c-body').innerHTML; c.updated=Date.now(); persist(c); return;
  }
  if(e.target.closest('.c-tab')){ if(c.shape==='tab'){ c.fold=!c.fold; paintCard(c); sizeCanvas(); persist(c); moveMag(); } return; }
  if(e.target.closest('.c-rsz')||lg?.mode==='rsz'){ const n=performance.now(); if(!d.reading()&&rszTap.c===c&&n-rszTap.t<400){ rszTap.c=null; fitCard(c); } else rszTap={c,t:n}; return; }   /* doble toque en la esquina: ajustar al contenido */
  if(lg?.body&&!d.reading()){ editCard(c); return; }   /* zoom bajo: tocar la tarjeta ya seleccionada la abre */
  if(d.reading()||lg||e.target.closest('.c-head')) return;
  if(bCanvas.dataset.lz&&!downSel) return;   /* zoom bajo: el primer toque solo selecciona */
  editCard(c);
});
bCanvas.addEventListener('dblclick',e=>{ if(e.target!==bCanvas||d.reading()) return; const r=bCanvas.getBoundingClientRect(); addCard((e.clientX-r.left)/bZ-130,(e.clientY-r.top)/bZ-20); });
bCanvas.addEventListener('keydown',e=>{
  const t=e.target; if(!t.classList?.contains('card')) return; const c=cardOf(t); if(!c||d.reading()) return;
  if(e.key==='Enter'){ e.preventDefault(); editCard(c); }
  else if(e.key==='Delete'||e.key==='Backspace'){ e.preventDefault(); delCards(sels.size>1&&sels.has(c)?[...sels]:[c]); }
  else if(e.key.startsWith('Arrow')){
    e.preventDefault(); const k=e.shiftKey?32:8;
    c.x=Math.max(0,c.x+(e.key==='ArrowRight'?k:e.key==='ArrowLeft'?-k:0)); c.y=Math.max(0,c.y+(e.key==='ArrowDown'?k:e.key==='ArrowUp'?-k:0));
    t.style.transform=`translate(${c.x}px,${c.y}px)`; sizeCanvas(); moveMag();
    clearTimeout(keyT); keyT=setTimeout(()=>{ S.board.updated=Date.now(); persist(); },400);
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
  const free=(a,b)=>!S.board.cards.some(o=>a<o.x+o.w&&a+260>o.x&&b<o.y+eh(o)&&b+200>o.y);
  for(let i=0;i<30&&!free(x,y);i++){ x+=32; y+=32; }
  const c={id:uid(),kind:'card',title:'',html:'<p><br></p>',updated:Date.now(),deleted:null,x:Math.round(x),y:Math.round(y),w:260,h:200,c:COLORS[S.board.cards.length%8],shape:'plain',fold:false,img:null};
  S.board.cards.push(c); S.board.updated=Date.now(); persist(); makeCard(c); sizeCanvas(); select(c); buzz(6);   /* queda en el lienzo para colocarla; se escribe al tocarla */
  if(!calm.matches) cardEl(c)?.animate([{scale:.9,opacity:0},{scale:1,opacity:1}],{duration:480,easing:EASE});
  return c;
}
function editCard(c){   /* la tarjeta se abre como una hoja al centro, sin salir del tablero */
  const r=cardEl(c)?.getBoundingClientRect(), go=r&&!calm.matches;
  S.board.updated=Date.now(); persist(); openNote(c);
  editorScreen.style.setProperty('--sb',`var(--k-${c.c})`); editorScreen.style.setProperty('--sl',`var(--kl-${c.c})`);
  if(go){ editorScreen.style.transition='none'; S.caretHold=true; }
  show(editorScreen,true); showMenu(); focusEnd();
  S.sheetLayer?.destroy(); S.sheetLayer=closeLayer(backToBoard);
  if(go) flipSheet(r,true,()=>{ editorScreen.style.transition=''; S.caretHold=false; placeCaret(true); rest(); });
}
function flipSheet(r,open,done){
  const s=editorScreen.getBoundingClientRect(), k=Math.min(1,r.width/s.width,r.height/s.height);
  const from={transform:`translate(${r.left+r.width/2-s.left-s.width/2}px,${r.top+r.height/2-s.top-s.height/2}px) scale(${k})`,opacity:0}, to={transform:'none',opacity:1};
  editorScreen.animate(open?[from,to]:[to,from],{duration:open?460:340,easing:EASE,fill:open?'none':'forwards'}).onfinish=done;
}
function backToBoard(){
  if(S.current?.kind!=='card'||S.sheetClosing) return;
  touch(); const c=S.current, b=boardOf(c)||S.board; if(!b) return;
  b.updated=Date.now(); persist();
  if(!editorScreen.classList.contains('sheet')) return openBoard(b);
  S.sheetClosing=true; closeFind(); hideTool(); hideCaret(); editor.blur();
  const fin=()=>{
    S.sheetClosing=false; S.caretHold=false; editorScreen.style.transition='none'; S.current=null; S.board=b;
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
  const d={...c,id:uid(),x:c.x+28,y:c.y+28,updated:Date.now()}; S.board.cards.push(d); makeCard(d); sizeCanvas(); select(d); S.board.updated=Date.now(); persist();
}
function delCard(c,quiet){
  const e=cardEl(c), i=S.board.cards.indexOf(c); if(i<0) return null;
  S.board.cards.splice(i,1); if(sel===c) select(null);
  (S.board.gone=S.board.gone||{})[c.id]=Math.max(Date.now(),(c.updated||0)+1); cardSig.delete(c.id);
  const done=()=>{ e?.remove(); sizeCanvas(); };
  if(e&&!calm.matches) e.animate([{opacity:1,transform:e.style.transform},{opacity:0,transform:e.style.transform+' scale(.95)'}],{duration:240,easing:EASE,fill:'forwards'}).onfinish=done; else done();
  S.board.updated=Date.now(); persist();
  const undo=()=>{ delete S.board.gone?.[c.id]; c.updated=Date.now(); S.board.cards.splice(Math.min(i,S.board.cards.length),0,c); makeCard(c); sizeCanvas(); persist(c); };
  if(!quiet) toast('Tarjeta borrada.',undo);
  return undo;
}
function delCards(list){   /* borra varias tarjetas de golpe, con un único aviso para deshacerlas todas */
  list=[...new Set(list)].filter(c=>S.board.cards.includes(c)); if(!list.length) return;
  if(list.length===1) return delCard(list[0]);
  list.sort((a,b)=>S.board.cards.indexOf(a)-S.board.cards.indexOf(b)); select(null);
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
  items.push([c.due?'Cambiar fecha límite':'Fecha límite',()=>d.due.openDue(c,()=>{ paintCard(c); persist(c); })],['Duplicar',()=>dupCard(c)],['Borrar',()=>delCard(c)]);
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
    persist(c); await d.lastWrite();
    if(!d.canStore()){ Object.assign(c,old); persist(c); return toast('No hay espacio para la imagen.'); }
    paintCard(c); sizeCanvas(); moveMag(); toast('Imagen añadida.');
  }catch(_){ imgErr(f); }
}
bView.addEventListener('dragover',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
bView.addEventListener('drop',async e=>{   /* soltar imágenes: sobre una tarjeta la reemplaza; sobre el lienzo crea tarjetas */
  const fs=[...(e.dataTransfer?.files||[])].filter(isImg).slice(0,6); if(!fs.length||d.reading()) return; e.preventDefault();
  const ce=e.target.closest('.card'), r=bCanvas.getBoundingClientRect();
  if(ce&&fs.length===1){ const c=cardOf(ce); if(c) return setCardImg(c,fs[0]); }
  let x=(e.clientX-r.left)/bZ-130, y=(e.clientY-r.top)/bZ-60;
  for(const f of fs){ const c=addCard(x,y); await setCardImg(c,f); x+=28; y+=28; }
});
addEventListener('paste',e=>{   /* Ctrl+V en el tablero: una captura o imagen copiada */
  if(S.screen!==boardScreen||d.reading()) return; const f=imgFileOf(e.clipboardData); if(!f) return; e.preventDefault();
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
  const tabs=S.board.cards.filter(c=>c.shape==='tab');
  popMenu(tabs.length?tabs.map(c=>[firstLine(c)||'Sin título',()=>{ select(c); bView.scrollTo({left:Math.max(0,(c.x-80)*bZ),top:Math.max(0,(c.y-120)*bZ),behavior:calm.matches?'auto':'smooth'}); }]):[['Aún no hay pestañas',()=>{},true]],e.currentTarget,boardScreen);
});
bTitle.addEventListener('input',()=>{ if(S.board){ S.board.title=bTitle.value; S.board.updated=Date.now(); saveSoon(); } });
bTitle.addEventListener('blur',()=>{ if(S.board&&!bTitle.value.trim()){ S.board.title=bTitle.value='Tablero'; saveSoon(); } });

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
  const cs=S.board.cards; if(!cs.length) return zoomTo(1);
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
  endGest(); if(d.pnl.dr.mode) d.pnl.drEnd(true); closeNmenu(); cancelAnimationFrame(zT); movedAt=performance.now();   /* que un dedo cerca del borde no abra el panel */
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


/* ---- Recepción desde la nube: repinta el tablero abierto ---- */
const sameCard=(a,b)=>CARD_KEYS.every(k=>a[k]===b[k]);
function refreshBoardCards(old){   /* sin reiniciar el zoom ni el desplazamiento, ni cortar un arrastre en curso */
  if(gest){   /* lo que arrastras manda sobre lo que llega */
    for(const it of gest.items){ const i=S.board.cards.findIndex(c=>c.id===it.o.id); if(i>=0) S.board.cards[i]=it.o; }
    if(!gest.items.every(it=>S.board.cards.includes(it.o))) endGest();
  }
  const prev=new Map(old.map(c=>[c.id,c])), now=new Map(S.board.cards.map(c=>[c.id,c]));
  for(const [id,oc] of prev) if(!now.has(id)) cardEl(oc)?.remove();
  for(const nc of S.board.cards){ const oc=prev.get(nc.id); if(!oc) makeCard(nc); else if(oc!==nc && !sameCard(oc,nc)) paintCard(nc); }
  sels=new Set([...sels].map(c=>now.get(c.id)).filter(Boolean)); sel=(sel&&now.get(sel.id))||null;
  bCanvas.querySelectorAll('.card').forEach(e=>e.classList.toggle('sel',sels.has(cardOf(e))));
  sizeCanvas(); syncBoardFocus(); moveMag();
  if(!bApplying&&bHist&&bHist.id===S.board.id) bHist.st[bHist.i]=bSnap();   /* lo que llega de la nube no se deshace */
}

return { boardScreen, bView, bCanvas, bTitle, bMag, gX, gY, boardBack, CNAME, SNAME, ICON_BOARD, FH, GAP, SNAP, MARGIN, coarse, eh, bSnap, bSame, bRecord, bApply, bBatch, bStep, cardEl, cardOf, boardOf, firstLine, popMenu, newBoard, openBoard, sizeCanvas, makeCard, paintCard, refit, select, syncBoardFocus, moveMag, placeMag, bCtl, placeCtl, bBox, setSel, tickMq, near, axis, applyGest, tick, cloneDrag, endGest, mpEnd, setReframe, toggleFit, startPan, fitCard, addCard, editCard, flipSheet, backToBoard, dupCard, delCard, delCards, openCardMenu, imgIn, imgCardBox, setCardImg, isImg, imgFileOf, imgErr, CARD_STEPS, imgDim, imgAR, imgNew, addImgCard, fitBtn, LZ, zMin, syncZ, applyZ, setZoom, tween, zoomTo, fitZoom, tMid, tDist, pinchTick, pinchEnd, sameCard, refreshBoardCards, selCount:()=>sels.size, selList:()=>[...sels], zoom:()=>bZ, getReframe:()=>reframe };
}
