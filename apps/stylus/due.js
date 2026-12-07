/* Fechas límite de Stylus: píldora de avisos (lo que vence en 48 h), insignias de vencimiento y selector de fecha y hora. */
import { S } from '../../core/state.js';
import { el, plain } from './text.js';
export function createDue(env){
const { $, ICON_BOARD, alive, app, buzz, calm, cardEl, closeLayer, closeNmenu, closePanel, editorScreen, focusEnd, openBoard, openNote, select, show, showMenu, toast, welcome } = env;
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

const isOpen=()=>dpOpen;
const onKey=e=>{ if(!dpOpen) return false; if(e.key==='Escape'&&!dpLayer?.native()){ e.preventDefault(); dpClose(); } return true; };   /* con el selector abierto, el teclado es suyo */
return { boardBadge, dueBadge, openDue, isOpen, onKey };
}
