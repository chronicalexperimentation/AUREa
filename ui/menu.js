/* Menú flotante: uno a la vez. Estilos en kit.css (.nmenu). */
import { el } from './dom.js';
import { EASE, calm } from './motion.js';

let cur=null;
const outside=e=>{ if(cur && !cur.contains(e.target)) closeMenu(); };
export const menuOpen=()=>!!cur;
export function closeMenu(){
  if(!cur) return; const m=cur; cur=null; document.removeEventListener('pointerdown',outside,true);
  if(calm.matches) m.remove(); else m.animate([{opacity:1},{opacity:0,transform:'scale(.96)'}],{duration:140,fill:'forwards'}).onfinish=()=>m.remove();
}
/* items: [texto, acción, desactivado] o nodos ya hechos. Se coloca junto a `btn`, dentro de `host`; `right` lo alinea por la derecha */
export function openMenu(items,btn,host,right){
  closeMenu(); const m=el('div','nmenu'); m.setAttribute('role','menu');
  for(const it of items){
    if(it instanceof Node){ m.append(it); continue; }
    const b=el('button','',it[0]); b.setAttribute('role','menuitem'); b.disabled=!!it[2]; b.onclick=()=>{ closeMenu(); it[1](); }; m.append(b);
  }
  host.append(m);
  const hr=host.getBoundingClientRect(), br=btn.getBoundingClientRect(), h=m.offsetHeight, w=m.offsetWidth;
  m.style.left=Math.max(8,Math.min(right?br.right-hr.left-w:br.left-hr.left,hr.width-w-8))+'px';
  let top=br.bottom-hr.top+4, up=false; if(top+h>hr.height-8){ top=Math.max(8,br.top-hr.top-h-4); up=true; }
  m.style.top=top+'px'; m.style.transformOrigin=(up?'bottom ':'top ')+(right?'right':'left');
  if(!calm.matches) m.animate([{opacity:0,transform:'scale(.94) translateY(-4px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
  cur=m; setTimeout(()=>document.addEventListener('pointerdown',outside,true));
}
