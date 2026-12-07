/* Corrector ortográfico de Stylus. Se crea con lo que necesita del editor (env) y devuelve su interfaz:
   setup() · run() · hit() · sug(palabra) · act(orden) · count() · cmWord (la palabra mal escrita bajo el cursor, la fija el menú). */
const wait0=ms=>new Promise(r=>setTimeout(r,ms));
export function createSpeller(env){
const { editor, st, hasInk, toast, lines, point, capture, restore, remember, insertPlain, touch, afterEdit, URL_RE, canCheck, wait=wait0 } = env;
/* ---------- Corrector ortográfico: Hunspell es-CO + es-MX con nspell; se carga aparte y, si falla, queda el del navegador ---------- */
const DKEY='aurea.dict.v1', DURL='https://cdn.jsdelivr.net/npm/dictionary-', WORD=/[\p{L}\p{M}]+/gu;
const spl={eng:null,loading:false,ok:new Map(),ign:new Set(),miss:[]}; let mine=new Set(), lastIn=0, spT=0;
try{ mine=new Set(JSON.parse(localStorage.getItem(DKEY))||[]); }catch(e){}
const spellHl = hasInk ? new Highlight() : null; if(spellHl) CSS.highlights.set('spell',spellHl);
editor.addEventListener('input',()=>{ lastIn=performance.now(); });
async function dictTxt(u){   /* con caché propia para que funcione sin conexión tras la primera carga */
  try{ const c=await caches.open('dict-aurea'); let r=await c.match(u); if(!r){ r=await fetch(u); if(!r.ok) throw 0; await c.put(u,r.clone()); } return await r.text(); }
  catch(e){ const r=await fetch(u); if(!r.ok) throw 0; return r.text(); }
}
async function spellLoad(){
  if(spl.eng||spl.loading||!spellHl) return; spl.loading=true;
  try{
    const {default:nspell}=await import('https://esm.sh/nspell@2.1.5'), eng=[];
    for(const c of ['es-co','es-mx']){ const [a,d]=await Promise.all([dictTxt(DURL+c+'@2/index.aff'),dictTxt(DURL+c+'@2/index.dic')]); eng.push(nspell(a,d)); await wait(50); }
    mine.forEach(w=>eng.forEach(x=>x.add(w)));
    spl.eng=eng; spellSetup();
  }catch(e){ spl.loading=false; }
}
function spellSetup(){
  if(st.spell && !spl.eng) setTimeout(spellLoad,3500);          /* tras la animación de arranque */
  if(spl.eng){ editor.spellcheck=!st.spell; spellRun(); }       /* con el nuestro activo, se apaga el del navegador */
  else if(!st.spell){ spellHl?.clear(); spl.miss=[]; }
}
function spellOk(w){
  let r=spl.ok.get(w); if(r!==undefined) return r;
  r=mine.has(w)||spl.ign.has(w)||(w===w.toUpperCase()&&w.length<=5)||spl.eng.some(e=>e.correct(w)); spl.ok.set(w,r); return r;
}
function spellRun(){
  if(!spellHl) return; spellHl.clear(); spl.miss=[];
  if(!spl.eng||!st.spell||!canCheck()) return;
  const cs=capture(), cw=cs&&cs.a.i===cs.b.i?cs.a:null, typing=performance.now()-lastIn<3000; let held=false;
  lines().forEach((l,i)=>{
    const t=l.textContent; if(t.length<2) return;
    const urls=[...t.matchAll(URL_RE)].map(m=>[m.index,m.index+m[0].length]);
    for(const m of t.matchAll(WORD)){
      const s=m.index, e=s+m[0].length;
      if(m[0].length<2||/\d/.test(t[s-1]||'')||/\d/.test(t[e]||'')||urls.some(u=>s>=u[0]&&s<u[1])||spellOk(m[0])) continue;
      if(typing&&cw&&cw.i===i&&cw.o>=s&&cw.o<=e){ held=true; continue; }   /* no marcar la palabra que aún escribes */
      const r=document.createRange(); r.setStart(...point(l,s)); r.setEnd(...point(l,e)); spellHl.add(r); spl.miss.push({i,s,e,w:m[0]});
    }
  });
  clearTimeout(spT); if(held) spT=setTimeout(spellRun,3100);
}
function spellHit(){
  const s=capture(); if(!s||s.a.i!==s.b.i||s.a.o!==s.b.o) return null;
  return spl.miss.find(m=>m.i===s.a.i&&s.a.o>=m.s&&s.a.o<=m.e)||null;
}
function spellSug(w){ const out=[]; for(const e of spl.eng) for(const s of e.suggest(w)) if(!out.includes(s)) out.push(s); return out.slice(0,4); }
function spellAct(c){
  const hit=api.cmWord; api.cmWord=null; if(!hit) return;
  if(c==='spAdd'){ mine.add(hit.w); spl.eng.forEach(e=>e.add(hit.w)); try{ localStorage.setItem(DKEY,JSON.stringify([...mine])); }catch(e){} spl.ok.delete(hit.w); toast('«'+hit.w+'» añadida al diccionario.'); }
  else if(c==='spIgn'){ spl.ign.add(hit.w); spl.ok.delete(hit.w); }
  else{
    const w=hit.sg[+c.slice(2)]; if(!w) return;
    restore({a:{i:hit.i,o:hit.s},b:{i:hit.i,o:hit.e}}); remember('block'); insertPlain(w); touch(); return afterEdit();
  }
  spellRun();
}
const api={ setup:spellSetup, run:spellRun, hit:spellHit, sug:spellSug, act:spellAct, count:()=>spl.miss.length, cmWord:null };
return api;
}
