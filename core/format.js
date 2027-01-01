/* Formato de los objetos de la suite (docs/contrato-datos.md, secciones 2 y 3).
   Un solo sitio para leer lo que llega de fuera, pasar de v1 a v2 y preparar lo que sube a la nube. */
import { clean, cleanCards, cleanGone, cleanLinks, extras } from './sanitize.js';

export const FORMAT=2;
const num=v=>Number.isFinite(v)?v:0;
const KNOWN='id type v title html created updated deleted pinned due dueT kind cards gone links purged'.split(' ');
export const stampOf=n=>Math.max(num(n?.updated),num(n?.deleted));

/* v1 (solo `kind`) → v2 (`type`, `v`, `links`). No quita nada, no toca los sellos y se puede repetir.
   `kind` se mantiene durante la transición para que una versión antigua de la app siga entendiendo los datos. */
export function upgrade(n){
  n.type=n.kind==='board'?'board':'note'; n.v=Math.max(FORMAT,num(n.v)); n.links=cleanLinks(n.links);
  return n;
}
/* Lee y sanea una nota o un tablero de cualquier versión (nube o copia importada). Devuelve null si no sirve. */
export function readNote(x){
  if(!x || typeof x.id!=='string' || !x.id || typeof x.html!=='string') return null;
  if(x.type!=null && x.type!=='note' && x.type!=='board') return null;      /* de otra app: no es de Stylus */
  const board=x.kind==='board' || x.type==='board';
  return upgrade({...extras(x,KNOWN), id:x.id.slice(0,40), title:String(x.title||'Sin título').slice(0,140), html:clean(x.html),
    created:num(x.created)||Date.now(), updated:num(x.updated)||Date.now(), deleted:num(x.deleted)||null, pinned:!!x.pinned, due:num(x.due)||null, dueT:!!x.dueT,
    kind:board?'board':undefined, cards:board?cleanCards(x.cards):undefined, gone:board?cleanGone(x.gone):undefined, v:x.v, links:x.links});
}
/* Lo que se guarda en la nube. Incluye los campos simples que esta versión no conoce. */
export function toCloud(n){
  const board=n.kind==='board';
  return {...extras(n,KNOWN), id:n.id, type:board?'board':'note', v:Math.max(FORMAT,num(n.v)), title:n.title||'Sin título', html:n.html||'',
    created:n.created||Date.now(), updated:n.updated||Date.now(), deleted:n.deleted||null, pinned:!!n.pinned, due:n.due||null, dueT:!!n.dueT,
    kind:board?'board':'note', cards:board?(n.cards||[]):[], gone:board&&n.gone?n.gone:{}, links:cleanLinks(n.links)};
}
/* Pasa a v2 todo lo guardado en el dispositivo. Antes guarda una copia intacta con `backup(json)`;
   si la copia no se puede guardar, no se migra nada (la app sigue funcionando con v1). */
export async function migrateData(data,backup){
  if(!data.notes.some(n=>n && !(n.v>=FORMAT))) return 'al día';
  try{ await backup(JSON.stringify({app:'aurea',version:1,exported:Date.now(),last:data.last,notes:data.notes})); }catch(e){ return 'sin copia'; }
  for(const n of data.notes) if(n) upgrade(n);
  return 'migrado';
}
