/* Controles de ajustes. Estilos en kit.css (.seg, .sw). No saben qué se guarda: avisan por `onChange`. */
import { el } from './dom.js';

/* Opciones en fila; options: [valor, texto, css, nombre accesible] */
export function segmented(title,value,options,onChange){
  const w=el('div'), g=el('div','seg'); w.append(el('h3','',title)); g.setAttribute('role','group'); g.setAttribute('aria-label',title);
  for(const [v,label,css,name] of options){
    const b=el('button','',label); if(css) b.style.cssText=css; if(name) b.setAttribute('aria-label',name);
    b.setAttribute('aria-pressed',value===v);
    b.onclick=()=>{ onChange(v); [...g.children].forEach((c,i)=>c.setAttribute('aria-pressed',options[i][0]===v)); };
    g.append(b);
  }
  w.append(g); return w;
}
function line(label,hint){ const b=el('button','sw'), t=el('span'); t.append(label,el('small','',hint)); b.append(t); return b; }
export function toggle(label,hint,on,onChange){
  const b=line(label,hint); b.append(el('i')); b.setAttribute('role','switch'); b.setAttribute('aria-checked',on);
  b.onclick=()=>{ on=!on; b.setAttribute('aria-checked',on); onChange(on); }; return b;
}
export function action(label,hint,fn){ const b=line(label,hint); b.onclick=fn; return b; }
