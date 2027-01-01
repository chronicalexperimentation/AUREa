/* Saneado de datos: todo lo que llega de fuera (nube, importar) pasa por aquí antes de usarse. */
export const COLORS=['papel','arena','terracota','rosa','salvia','menta','cielo','lavanda'], SHAPES=['plain','task','tab'];
export const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

const ALLOWED={BLOCKQUOTE:'blockquote',TABLE:'table',TBODY:'tbody',THEAD:'tbody',TR:'tr',TD:'td',TH:'td',P:'p',H2:'h2',UL:'ul',OL:'ol',LI:'li',B:'b',STRONG:'b',I:'i',EM:'i',U:'u',BR:'br',IMG:'img',MARK:'mark'};
export function clean(html){
  const src=new DOMParser().parseFromString(String(html||''),'text/html').body;
  const walk=(from,to)=>{
    for(const n of from.childNodes){
      if(n.nodeType===3) to.append(n.data);
      else if(n.nodeType===1){
        const tag=ALLOWED[n.tagName];
        if(!tag || (tag==='mark' && !/^[1-8]$/.test(n.dataset.h||''))){ walk(n,to); continue; }
        if(tag==='mark'){ const m=document.createElement('mark'); m.dataset.h=n.dataset.h; walk(n,m); to.append(m); continue; }
        const el=document.createElement(tag);
        if(tag==='ul' && n.dataset.type==='check') el.dataset.type='check';
        if(tag==='li' && n.dataset.done==='true') el.dataset.done='true';
        if(/^(p|h2|li|td|blockquote)$/.test(tag) && /^(center|right|justify)$/.test(n.dataset.align||'')) el.dataset.align=n.dataset.align;
        if(tag==='li' && /^[12]$/.test(n.dataset.lv||'')) el.dataset.lv=n.dataset.lv;
        if(tag==='li' && /^(square|diamond|triangle|star)$/.test(n.dataset.bs||'')) el.dataset.bs=n.dataset.bs;
        if(tag==='p' && /^(s|m|[1-9][05])$/.test(n.dataset.w||'')) el.dataset.w=n.dataset.w;
        if(tag==='img'){ const u=n.getAttribute('src')||''; if(!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(u)) continue; el.src=u; el.alt=''; }
        walk(n,el); to.append(el);
      }
    }
  };
  const out=document.createElement('div'); walk(src,out); return out.innerHTML;
}

/* Conserva los campos simples que esta versión no conoce (ver docs/contrato-datos.md) */
export function extras(o,known){
  const out={};
  for(const [k,v] of Object.entries(o||{}).slice(0,60)){
    if(known.includes(k) || !/^[a-zA-Z]\w{0,30}$/.test(k) || k==='constructor' || k==='prototype') continue;
    if(typeof v==='boolean' || Number.isFinite(v) || (typeof v==='string' && v.length<=500)) out[k]=v;
  }
  return out;
}
const CARD_KEYS='id kind title html updated deleted x y w h c shape fold done due dueT img imgFit imgX imgY iar'.split(' ');

export function cleanCards(a){
  return (Array.isArray(a)?a:[]).slice(0,500).map(c=>({
    ...extras(c,CARD_KEYS),
    id:String(c?.id||uid()).slice(0,40), kind:'card', title:'', html:clean(String(c?.html||'<p><br></p>')), updated:+c?.updated||Date.now(), deleted:null,
    x:Math.max(0,+c?.x||0), y:Math.max(0,+c?.y||0), w:Math.max(150,+c?.w||260), h:Math.max(90,+c?.h||200),
    c:COLORS.includes(c?.c)?c.c:'papel', shape:c?.shape==='fold'?'task':(SHAPES.includes(c?.shape)?c.shape:'plain'), fold:!!c?.fold, done:!!c?.done, due:+c?.due||null, dueT:!!c?.dueT,
    img:typeof c?.img==='string'&&c.img.startsWith('data:image/')?c.img:null,
    imgFit:c?.imgFit==='contain'?'contain':'cover', imgX:Math.max(0,Math.min(100,+c?.imgX>=0?+c.imgX:50)), imgY:Math.max(0,Math.min(100,+c?.imgY>=0?+c.imgY:50)), iar:+c?.iar>.05&&+c.iar<20?+c.iar:null}));
}

export const GONE_TTL=60*864e5, GONE_MAX=300;
export function cleanGone(g){
  const out={}, lim=Date.now()-GONE_TTL; if(!g||typeof g!=='object') return out;
  for(const k of Object.keys(g).slice(0,GONE_MAX*3)){ const t=+g[k]; if(Number.isFinite(t)&&t>lim) out[String(k).slice(0,40)]=t; }
  const ks=Object.keys(out); if(ks.length>GONE_MAX) for(const k of ks.sort((x,y)=>out[x]-out[y]).slice(0,ks.length-GONE_MAX)) delete out[k];
  return out;
}

/* Vínculos a otros objetos: {to, updated, deleted|null}. Uno por destino; los borrados caducan como las lápidas */
export const LINKS_MAX=200;
export function cleanLinks(a){
  const out=new Map(), lim=Date.now()-GONE_TTL, at=l=>Math.max(l.updated,l.deleted||0);
  for(const l of (Array.isArray(a)?a:[]).slice(0,LINKS_MAX*3)){
    if(!l || typeof l.to!=='string' || !l.to) continue;
    const k={to:l.to.slice(0,90), updated:Number.isFinite(l.updated)?l.updated:0, deleted:Number.isFinite(l.deleted)&&l.deleted>0?l.deleted:null};
    if(k.deleted && k.deleted<=lim) continue;
    const o=out.get(k.to); if(!o || at(k)>at(o)) out.set(k.to,k);
  }
  return [...out.values()].slice(0,LINKS_MAX);
}
