/* Búsqueda común: recorre cualquier tipo registrado. Sin distinguir mayúsculas ni tildes. */
import { typeOf } from './types.js';
import { fold } from './text.js';

/* Devuelve [{obj, text}] en el orden recibido; `text` es un trozo alrededor de la coincidencia ('' si solo coincide el título) */
export function search(objs,query){
  const q=fold(query.trim()), out=[]; if(!q) return out;
  for(const o of objs){
    const t=typeOf(o); if(!t) continue;
    const s=t.search(o), i=fold(s).indexOf(q);
    if(i>=0) out.push({obj:o,text:(i>24?'…':'')+s.slice(Math.max(0,i-24),i+66)});
    else if(fold(t.title(o)).includes(q)) out.push({obj:o,text:''});
  }
  return out;
}
