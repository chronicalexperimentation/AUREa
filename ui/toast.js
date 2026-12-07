/* Avisos con «Deshacer». Necesita en la página: #toast, #toastText y #toastBtn. */
const $ = id => document.getElementById(id);
/* ---------- Aviso con deshacer ---------- */
const toastQ=[]; let toastTimer=0, toastCur=null;
function toastHide(){ clearTimeout(toastTimer); $('toast').classList.remove('show'); toastCur=null; if(toastQ.length) toastTimer=setTimeout(toastNext,320); }
function toastNext(){
  const m=toastQ.shift(); if(!m) return;
  const t=$('toast'), b=$('toastBtn'); toastCur=m;
  $('toastText').textContent=m.text; b.hidden=!m.action; b.textContent=m.label||'Deshacer';
  b.onclick=()=>{ const f=m.action; toastHide(); f?.(); };
  t.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(toastHide,m.action?6000:4000);
}
/* Cola pequeña: los avisos se muestran de uno en uno; uno con «Deshacer» pasa por delante (es sensible al tiempo) */
export function toast(text,action,label){
  const m={text,action,label};
  if(toastCur && toastCur.text===text && !action) return;                 /* repetido en pantalla */
  const dup=toastQ.findIndex(q=>q.text===text && !q.action); if(dup>=0 && !action) return;
  if(!toastCur){ toastQ.push(m); toastNext(); return; }
  if(action){ if(!toastCur.action) toastQ.unshift(toastCur); toastQ.unshift(m); toastHide(); return; }
  toastQ.push(m); while(toastQ.length>4){ const i=toastQ.findIndex(q=>!q.action); toastQ.splice(i<0?0:i,1); }
}

