/* Selector de fecha y hora. Estilos en kit.css (#dp). Uno por página. */
import { el } from './dom.js';
import { dayOf } from './due.js';
import { closeLayer } from './layer.js';
import { toast } from './toast.js';

export function createDatePicker(host){
const dpEl=document.createElement('div'); dpEl.id='dp';
dpEl.innerHTML='<div class="dp-box" role="dialog" aria-modal="true" aria-label="Fecha límite"><div class="dp-head"><button type="button" class="icon-btn" data-m="-1" aria-label="Mes anterior"><svg viewBox="0 0 20 20"><path d="M12 4.500L6.500 10l5.500 5.500"/></svg></button><b class="dp-m"></b><button type="button" class="icon-btn" data-m="1" aria-label="Mes siguiente"><svg viewBox="0 0 20 20"><path d="M8 4.500L13.500 10 8 15.500"/></svg></button></div><div class="dp-wd"></div><div class="dp-grid"></div><div class="dp-time"><span>Hora</span><div class="dp-tv"></div></div><div class="dp-act"><button type="button" class="dp-clear">Quitar</button><button type="button" class="dp-ok">Listo</button></div></div>';
host.append(dpEl);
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
function open(o,done){   /* escribe `due` y `dueT` en `o` y después llama a done() */
  const b=o.due?new Date(o.due):new Date();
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
return { open, isOpen, onKey };
}
