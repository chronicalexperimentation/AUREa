/* Vínculos entre objetos: se guardan solo en el origen; «quién me enlaza» se calcula (docs/contrato-datos.md, sección 2).
   `to` es el id del objeto o «id/parte» para apuntar a una tarjeta o una casilla. */
import { cleanLinks } from './sanitize.js';

const next=(...t)=>Math.max(Date.now(),...t.map(x=>(x||0)+1));     /* siempre posterior a lo que ya había */
export const linksOf=o=>cleanLinks(o?.links).filter(l=>!l.deleted);
export function addLink(o,to){
  if(!to || to===o.id || linksOf(o).some(l=>l.to===to)) return false;
  const old=cleanLinks(o.links), was=old.find(l=>l.to===to), t=next(was?.updated,was?.deleted);
  o.links=[...old.filter(l=>l.to!==to),{to,updated:t,deleted:null}]; o.updated=Math.max(t,o.updated||0); return true;
}
export function removeLink(o,to){
  const l=linksOf(o).find(x=>x.to===to); if(!l) return false;
  const t=next(l.updated); o.links=cleanLinks(o.links).map(x=>x.to===to?{...x,deleted:t}:x); o.updated=Math.max(t,o.updated||0); return true;
}
/* Objetos que enlazan a `id` o a alguna de sus partes */
export const backlinks=(objs,id)=>objs.filter(o=>o && !o.deleted && o.id!==id && linksOf(o).some(l=>l.to===id || l.to.startsWith(id+'/')));
