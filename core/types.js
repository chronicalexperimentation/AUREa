/* Registro de tipos (docs/contrato-datos.md, sección 5). Cada tipo declara, solo con datos y sin interfaz:
   title(o), preview(o), open(o,parte) → ruta con #, search(o) → texto buscable,
   dates(o) → [{part, title, due, dueT, done}] y, si procede, done:{can(o,parte), get(o,parte), set(o,parte,valor)}.
   `part` identifica una parte del objeto (una tarjeta, una casilla); null = el objeto entero. */
const types=new Map();
export const register=(type,def)=>{ types.set(type,def); };
export const typeOf=o=>types.get(o?.type || (o?.kind==='board'?'board':'note')) || null;
/* Todas las fechas de una lista de objetos, de la más cercana a la más lejana */
export function allDates(objs){
  const out=[];
  for(const o of objs){ if(!o || o.deleted) continue; for(const d of typeOf(o)?.dates?.(o)||[]) out.push({...d,obj:o}); }
  return out.sort((a,b)=>a.due-b.due);
}
