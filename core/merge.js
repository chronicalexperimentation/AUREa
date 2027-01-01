/* Fusión por partes de dos versiones de un mismo objeto (docs/contrato-datos.md, regla 1).
   Sirve para tarjetas, casillas y vínculos. Funciones puras: no tocan la página ni el almacén. */
import { cleanGone, cleanLinks } from './sanitize.js';

export const goneEq=(a,b)=>{ a=cleanGone(a); b=cleanGone(b); const k=Object.keys(a); return k.length===Object.keys(b).length && k.every(x=>a[x]===b[x]); };
/* Cada parte lleva su identificador (`key`) y su sello (`updated`); las borradas dejan una lápida en `gone` ({id: instante}).
   Gana la más reciente. Con el mismo sello se queda la mía: puede tener cambios a medio escribir que aún no se han sellado.
   `localOnly` = tengo algo que la otra versión no tiene, así que hay que volver a subir. */
export function mergeParts(mineParts,mineGone,incParts,incGone,key='id'){
  const mg=cleanGone(mineGone), ig=cleanGone(incGone), gone={...ig};
  for(const [k,t] of Object.entries(mg)) gone[k]=Math.max(gone[k]||0,t);
  const inc=new Map(incParts.map(p=>[p[key],p])), mine=new Set(mineParts.map(p=>p[key]));
  const live=p=>!(gone[p[key]]>=(p.updated||0)), out=[]; let localOnly=false;
  for(const p of mineParts){
    const r=inc.get(p[key]);
    if(!r){ if(live(p)){ out.push(p); localOnly=true; } continue; }      /* solo la tengo yo (o ya la borraron allí: lo dice la lápida) */
    const a=p.updated||0, b=r.updated||0, win=b>a?r:p;
    if(live(win)){ out.push(win); if(a>b) localOnly=true; }
  }
  for(const r of incParts) if(!mine.has(r[key]) && live(r)) out.push(r);   /* nueva desde otro dispositivo */
  for(const [k,t] of Object.entries(mg)) if(!(ig[k]>=t)) localOnly=true;   /* una lápida mía que la otra versión no tiene */
  return {parts:out,gone:cleanGone(gone),localOnly};
}
/* Tableros: las partes son las tarjetas */
export function mergeBoardCards(mineCards,mineGone,incCards,incGone){
  const {parts,...r}=mergeParts(mineCards,mineGone,incCards,incGone); return {cards:parts,...r};
}
/* Vínculos: la lápida va en el propio vínculo (`deleted`). `changed` = la otra versión me aporta algo */
export function mergeLinks(mine,inc){
  const at=l=>Math.max(l.updated||0,l.deleted||0), a=cleanLinks(mine), b=new Map(cleanLinks(inc).map(l=>[l.to,l]));
  let changed=false, localOnly=false;
  const links=a.map(l=>{
    const r=b.get(l.to); b.delete(l.to);
    if(!r || at(l)>at(r)){ localOnly=true; return l; }
    if(at(r)>at(l)){ changed=true; return r; }
    return l;
  });
  if(b.size){ changed=true; links.push(...b.values()); }
  return {links,changed,localOnly};
}
