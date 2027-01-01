/* Lo que Stylus declara al resto de la suite. Solo datos: Home puede cargarlo sin cargar el editor. */
import { register } from '../../core/types.js';
import { plain } from '../../core/text.js';

const title=o=>o.title||'Sin título', cardTitle=c=>c.title||plain(c.html).split(' · ')[0]||'sin título';
const own=o=>o.due?[{part:null,title:title(o),due:o.due,dueT:!!o.dueT,done:false}]:[];
const card=(o,id)=>o.cards?.find(c=>c.id===id);
const route=(o,part)=>'#/stylus/'+encodeURIComponent(o.id)+(part?'/'+encodeURIComponent(part):'');

register('note',{
  title, open:route, search:o=>plain(o.html||''), dates:own,
  preview:o=>plain(o.html||'').slice(0,90)||'Sin texto'
});
register('board',{
  title, open:route, search:o=>(o.cards||[]).map(c=>plain(c.html)).filter(Boolean).join(' · '),
  preview:o=>{ const n=(o.cards||[]).length; return `Tablero · ${n} ${n===1?'tarjeta':'tarjetas'}`; },
  dates:o=>[...own(o),...(o.cards||[]).filter(c=>c.due).map(c=>({part:c.id,title:cardTitle(c),due:c.due,dueT:!!c.dueT,done:!!c.done}))],
  done:{   /* solo las tarjetas con forma de tarea tienen casilla */
    can:(o,part)=>card(o,part)?.shape==='task',
    get:(o,part)=>!!card(o,part)?.done,
    set(o,part,v){
      const c=card(o,part); if(c?.shape!=='task') return false;
      const t=Math.max(Date.now(),(c.updated||0)+1); c.done=!!v; c.updated=t; o.updated=Math.max(t,o.updated||0); return true;
    }
  }
});
