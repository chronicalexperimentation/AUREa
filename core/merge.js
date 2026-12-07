/* Fusión por tarjeta de dos versiones de un tablero. Funciones puras: no tocan la página ni el almacén. */
import { cleanGone } from './sanitize.js';

export const goneEq=(a,b)=>{ a=cleanGone(a); b=cleanGone(b); const k=Object.keys(a); return k.length===Object.keys(b).length && k.every(x=>a[x]===b[x]); };
export function mergeBoardCards(mineCards,mineGone,incCards,incGone){
  const gone={...cleanGone(incGone)}; for(const [k,t] of Object.entries(cleanGone(mineGone))) gone[k]=Math.max(gone[k]||0,t);
  const inc=new Map(incCards.map(c=>[c.id,c])), mine=new Map(mineCards.map(c=>[c.id,c]));
  const live=c=>!(gone[c.id]>=(c.updated||0)), out=[]; let localOnly=false;
  for(const c of mineCards){
    const r=inc.get(c.id);
    if(!r){ if(live(c)){ out.push(c); localOnly=true; } continue; }      /* solo la tengo yo (o ya la borraron allí: lo dice la lápida) */
    const useR=(r.updated||0)>(c.updated||0);
    if(live(useR?r:c)){ out.push(useR?r:c); if(!useR && (c.updated||0)>(r.updated||0)) localOnly=true; }
  }
  for(const r of incCards) if(!mine.has(r.id) && live(r)) out.push(r);   /* nueva desde otro dispositivo */
  for(const [k,t] of Object.entries(cleanGone(mineGone))) if(!(cleanGone(incGone)[k]>=t)) localOnly=true;   /* una lápida mía que la nube no tiene */
  return {cards:out,gone:cleanGone(gone),localOnly};
}
