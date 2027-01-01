/* Fechas límite de Stylus: píldora de avisos (lo que vence en 48 h), insignias de vencimiento y selector de fecha y hora. */
import { S } from '../../core/state.js';
import { allDates } from '../../core/types.js';
import { el } from '../../ui/dom.js';
import { closeMenu } from '../../ui/menu.js';
import { createDatePicker } from '../../ui/datepicker.js';
import { ICON_CLOCK, dayOf, daysTo, dueBadge } from '../../ui/due.js';
import { plain } from '../../core/text.js';
export function createDue(env){
const { $, ICON_BOARD, alive, app, buzz, calm, cardEl, closePanel, editorScreen, focusEnd, openBoard, openNote, select, show, showMenu, welcome } = env;
/* ---------- Avisos de vencimiento: una píldora anuncia lo que vence en las próximas 48 h (una vez al día por elemento) ---------- */
const ICON_NOTE='<svg viewBox="0 0 20 20"><path d="M6 2.800h5.800l3.700 3.700v9.200a1.500 1.500 0 0 1-1.500 1.500H6a1.500 1.500 0 0 1-1.500-1.500V4.300A1.500 1.500 0 0 1 6 2.800z"/><path d="M11.800 2.800v3.700h3.700M7.500 10h5M7.500 13h3"/></svg>';
const DUE_WIN=48*36e5, DUE_SEEN='aurea.dueSeen', pillEl=$('duePill');
let dueQ=[], dueBusy=false, dueT=0, dueCur=null, pillY=null;
const clip=(s,n=70)=>{ s=String(s||'').replace(/\s+/g,' ').trim(); return s.length>n?s.slice(0,n-1).trimEnd()+'…':s; };
const dueKey=it=>it.o.id+':'+it.o.due;
function dueItems(){
  const now=Date.now();
  return allDates(alive()).filter(d=>!d.done&&d.due>=now&&d.due-now<=DUE_WIN).map(({obj:b,part})=>part?{o:b.cards.find(c=>c.id===part),b,k:'card'}:b.kind==='board'?{o:b,b,k:'board'}:{o:b,k:'note'});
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
    if(S.screen===welcome){ setTimeout(dueCheck,2500); return; }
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

/* ---------- Fecha límite (ui/datepicker.js y ui/due.js) ---------- */
function boardBadge(){ const b=el('span','due dn'); b.innerHTML=ICON_CLOCK; b.title='Tiene tarjetas con fecha límite'; return b; }
const picker=createDatePicker(app), { isOpen, onKey }=picker;
const openDue=(o,done)=>{ closeMenu(); picker.open(o,done); };
return { boardBadge, dueBadge, openDue, isOpen, onKey };
}
