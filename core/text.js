/* Texto sin formato y comparación sin tildes. Sin estado de la app: lo usan todas las apps y el registro de tipos. */
export const fold = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const plainMemo=new Map();
export const plain = html => {
  let r=plainMemo.get(html); if(r!==undefined) return r;
  r=[...new DOMParser().parseFromString(html,'text/html').body.querySelectorAll('p,h2,li,td,blockquote')].map(x=>x.textContent.trim()).filter(Boolean).join(' · ');
  if(plainMemo.size>1500) plainMemo.clear(); plainMemo.set(html,r); return r;
};
