/* Parte del editor de Stylus, sacada de main.js. Lo que se comparte con otros archivos va por `hub`. */
import { toast } from '../../ui/toast.js';
import { buzz } from '../../ui/haptics.js';
import { st } from '../../ui/theme.js';
import { S } from '../../core/state.js';
import { el } from './text.js';
import { ICON_TRASH } from './icons.js';

export function createContext(hub){
const link=(k,get,set)=>Object.defineProperty(hub,k,{get,set});
link('cmSel', ()=>cmSel, v=>{ cmSel=v; });
link('noteImgFile', ()=>noteImgFile, v=>{ noteImgFile=v; });
link('caretAt', ()=>caretAt, v=>{ caretAt=v; });
link('fileToURL', ()=>fileToURL, v=>{ fileToURL=v; });
link('pickImage', ()=>pickImage);
link('insertImg', ()=>insertImg, v=>{ insertImg=v; });
link('imgOp', ()=>imgOp, v=>{ imgOp=v; });
link('imgHandle', ()=>imgHandle, v=>{ imgHandle=v; });
link('closeCm', ()=>closeCm, v=>{ closeCm=v; });

/* ---------- Menú contextual (clic derecho / pulsación larga) e imágenes ---------- */
const fakeAt=(x,y)=>({getBoundingClientRect:()=>({left:x,right:x,top:y,bottom:y})});
const cm=el('div'); cm.id='cm'; cm.setAttribute('role','toolbar'); cm.setAttribute('aria-label','Menú'); hub.app.append(cm);
const BS=[['','Círculo','●'],['square','Cuadrado','■'],['diamond','Diamante','◆'],['triangle','Triángulo','▸'],['star','Estrella','✦']];
let cmImg=-1, cmSel=null, pressT=0, press=null, nCb=null; S.cmOpen=false;
const CMI={imgS:'<rect x="7" y="7" width="6" height="6" rx="1.500"/>',imgM:'<rect x="5" y="5" width="10" height="10" rx="2"/>',imgF:'<rect x="3" y="3" width="14" height="14" rx="2.500"/>',imgRep:'<path d="M4 8h10l-2.500-2.500M16 12H6l2.500 2.500"/>',copy:'<rect x="7" y="7" width="9.500" height="9.500" rx="2"/><path d="M13 7V5.500A1.500 1.500 0 0011.500 4h-6A1.500 1.500 0 004 5.500v6A1.500 1.500 0 005.500 13H7"/>',cut:'<circle cx="6" cy="14.500" r="2"/><circle cx="14" cy="14.500" r="2"/><path d="M7.200 12.800L14 4M12.800 12.800L6 4"/>',paste:'<rect x="4" y="5" width="12" height="12" rx="2"/><path d="M8 5V4a2 2 0 014 0v1M7.500 10h5M7.500 13h3"/>',expand:'<path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4"/>',selWord:'<path d="M3 10h14M6 7v6M14 7v6"/>',selAll:'<rect x="3.500" y="3.500" width="13" height="13" rx="2" stroke-dasharray="2.500 2"/>'};
const CML={tableDel:'Eliminar tabla',imgL:'Izquierda',imgC:'Centro',imgR:'Derecha',imgS:'Pequeña',imgM:'Mediana',imgF:'Ancho completo',imgRep:'Reemplazar imagen',imgDel:'Quitar imagen',selWord:'Seleccionar',selAll:'Seleccionar todo',copy:'Copiar',cut:'Cortar',paste:'Pegar',expand:'Ampliar selección'};
const IA={imgL:'',imgC:'center',imgR:'right'}, IW={imgS:'s',imgM:'m',imgF:''};
function cmBtn(c){
  const src=hub.tool.querySelector(`[data-cmd="${c}"]`);
  if(src){ const b=src.cloneNode(true); b.disabled=false; b.removeAttribute('aria-pressed'); return b; }
  const b=el('button'); b.dataset.cmd=c; b.setAttribute('aria-label',CML[c]); b.title=CML[c];
  b.innerHTML=/Del$/.test(c)?ICON_TRASH:c in IA?`<svg viewBox="0 0 20 20"><path d="${hub.AL_PATH[IA[c]]}"/></svg>`:`<svg viewBox="0 0 20 20">${CMI[c]}</svg>`;
  return b;
}
Object.assign(hub.SC,{selAll:'Ctrl+A'});
const SEL=()=>getSelection().isCollapsed?['paste','selWord','selAll']:['copy','cut','expand','selAll'];
/* Selecciona la palabra donde está el cursor (letras, números y apóstrofos) */
function selectWord(){
  const g=getSelection(), n=g.anchorNode; if(!n||n.nodeType!==3||!hub.editor.contains(n)) return;
  const t=n.data, W=/[\p{L}\p{N}_'’]/u; let a=g.anchorOffset, b=a;
  while(a>0&&W.test(t[a-1])) a--; while(b<t.length&&W.test(t[b])) b++;
  if(a===b) return; const r=document.createRange(); r.setStart(n,a); r.setEnd(n,b); g.removeAllRanges(); g.addRange(r);
}
const WORD=/[\p{L}\p{N}_'’]/u;
function wordAt(x,y){   /* ¿hay una palabra bajo el dedo? (solo lee, no mueve el cursor) */
  let n,o; if(document.caretPositionFromPoint){ const p=document.caretPositionFromPoint(x,y); n=p?.offsetNode; o=p?.offset; }
  else { const r=document.caretRangeFromPoint?.(x,y); n=r?.startContainer; o=r?.startOffset; }
  return !!n && n.nodeType===3 && hub.editor.contains(n) && (WORD.test(n.data[o]||'')||WORD.test(n.data[o-1]||''));
}
/* Ampliar: palabra → frase → párrafo → toda la nota */
function expand(){
  const g=getSelection(); if(!g.rangeCount) return; const r=g.getRangeAt(0);
  const blk=[...hub.editor.children].find(c=>c.contains(r.startContainer)); if(!blk) return selectAll();
  const tw=document.createTreeWalker(blk,NodeFilter.SHOW_TEXT), nodes=[]; let txt='';
  for(let n;(n=tw.nextNode());){ nodes.push([n,txt.length]); txt+=n.data; }
  const off=(n,o)=>{ const e=nodes.find(x=>x[0]===n); return e?e[1]+o:-1; };
  const a=off(r.startContainer,r.startOffset), b=off(r.endContainer,r.endOffset); if(a<0||b<0) return selectAll();
  const L=txt.length; let wa=a, wb=b; while(wa>0&&WORD.test(txt[wa-1])) wa--; while(wb<L&&WORD.test(txt[wb])) wb++;
  let sa=a; while(sa>0&&!/[.!?…]/.test(txt[sa-1])) sa--; while(sa<a&&/\s/.test(txt[sa])) sa++;
  let sb=b; while(sb<L){ const c=txt[sb++]; if(/[.!?…]/.test(c)) break; }
  const grows=([s,e])=>s<=a&&e>=b&&(s<a||e>b);
  const next=[[wa,wb],[sa,sb],[0,L]].find(grows); if(!next) return selectAll();
  const pos=i=>{ for(let k=nodes.length-1;k>=0;k--) if(i>=nodes[k][1]||k===0) return [nodes[k][0],Math.min(i-nodes[k][1],nodes[k][0].length)]; };
  const r2=document.createRange(); r2.setStart(...pos(next[0])); r2.setEnd(...pos(next[1])); g.removeAllRanges(); g.addRange(r2);
}
async function paste(){
  let text=''; try{ text=await navigator.clipboard.readText(); }catch(e){ return toast('No se pudo leer el portapapeles.'); }
  if(!text) return toast('El portapapeles no tiene texto.');
  const dt=new DataTransfer(); dt.setData('text/plain',text);
  hub.editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
}
/* Todas las acciones de selección, para la barra y para el menú contextual */
hub.selOp=async cmd=>{
  if(document.activeElement!==hub.editor) hub.editor.focus({preventScroll:true});
  if(cmd==='selAll') return selectAll();
  if(cmd==='selWord') return selectWord();
  if(cmd==='expand') return expand();
  if(cmd==='paste') return paste();
  const txt=getSelection().toString(); if(!txt) return;
  if(cmd==='copy'){ let ok=false; try{ ok=document.execCommand('copy'); }catch(e){} if(!ok){ try{ await navigator.clipboard.writeText(txt); ok=true; }catch(e){} } buzz(); return toast(ok?'Copiado.':'No se pudo copiar.'); }
  if(cmd==='cut'){ document.execCommand('cut'); buzz(); }
};
function selectAll(){ const r=document.createRange(); r.selectNodeContents(hub.editor); const g=getSelection(); g.removeAllRanges(); g.addRange(r); }
function openCm(x,y,tgt){
  hub.hideTool(); const img=tgt?.closest?.('img'); let rows, ln=null; cmImg=-1;
  if(img && hub.editor.contains(img)){ ln=img.closest('p,td'); cmImg=hub.lines().indexOf(ln); rows=ln?.tagName==='TD'?[['imgRep','imgDel']]:[['imgL','imgC','imgR'],['imgS','imgM','imgF'],['imgRep','imgDel']]; }
  else{ const s=hub.capture(), l=s&&hub.lines()[s.a.i];
    rows=[['bold','italic','underline','align'],l?.tagName==='TD'?[...SEL(),'rowAdd','rowDel','colAdd','colDel','tableDel','undo','redo']:[...SEL(),'bullet','number','check','h','quote','table','image','undo','redo','find']]; }
  cm.replaceChildren(...rows.map((r,i)=>{ const v=!ln&&i>0, d=el('div','cmr'+(v?' v':'')); d.append(...r.map(cmBtn)); if(v) d.querySelectorAll('button').forEach(b=>{ b.append(el('span','',b.getAttribute('aria-label'))); const k=(hub.SC[b.dataset.cmd]||'').split(' · ')[0]; if(k) b.append(el('span','sc',k)); }); return d; }));   /* fila 1: solo iconos; resto: icono + título */
  const bb=cm.querySelector('[data-cmd="bullet"]');   /* «Viñetas» abre su propio submenú; «Estilo de viñeta» es solo su encabezado */
  if(bb){ const s=hub.capture(), l=s&&hub.lines()[s.a.i], cur=l&&hub.typeOf(l)==='bullet'?(l.dataset.bs||''):null, h=el('div','cmh'), d=el('div','cmsub');
    d.append(el('div','cmt','Estilo de viñeta'));
    BS.forEach(([k,n,g])=>{ const b=el('button'); b.dataset.bs=k; b.append(el('span','',g),el('span','',n)); if(cur===k) b.setAttribute('aria-pressed','true'); d.append(b); });
    bb.replaceWith(h); bb.append(el('span','chv','›')); h.append(bb,d);
    if(matchMedia('(hover:hover)').matches){ let ht=0;   /* ratón: se abre al pasar y se cierra con un pequeño margen, para poder cruzar en diagonal */
      h.addEventListener('mouseenter',()=>{ clearTimeout(ht); h.classList.add('open'); });
      h.addEventListener('mouseleave',()=>{ clearTimeout(ht); ht=setTimeout(()=>h.classList.remove('open'),320); }); } }
  hub.spell.cmWord=!ln&&hub.spell.hit();   /* palabra mal escrita bajo el cursor: sugerencias arriba */
  if(hub.spell.cmWord){ const d=el('div','cmr v'); hub.spell.cmWord.sg=hub.spell.sug(hub.spell.cmWord.w);
    [...hub.spell.cmWord.sg.map((w,k)=>['sp'+k,w]),['spAdd','Añadir al diccionario'],['spIgn','Ignorar']].forEach(([c,t])=>{ const b=el('button','',t); b.dataset.cmd=c; if(/^sp\d$/.test(c)) b.style.fontWeight=600; d.append(b); });
    cm.prepend(d); }
  const pr=(c,on)=>cm.querySelector(`[data-cmd="${c}"]`)?.setAttribute('aria-pressed',on);
  if(ln){ const a=ln.dataset.align||'', w=ln.dataset.w||''; pr('imgL',!a); pr('imgC',a==='center'); pr('imgR',a==='right'); pr('imgS',w==='s'); pr('imgM',w==='m'); pr('imgF',!w); }
  else{ const s=hub.capture(), l=s&&hub.lines()[s.a.i];
    ['bold','italic','underline'].forEach(c=>pr(c,document.queryCommandState(c))); if(l) pr(hub.typeOf(l),true);
    cm.querySelector('[data-cmd="align"] path')?.setAttribute('d',hub.AL_PATH[l?.dataset.align||'']);
    const u=cm.querySelector('[data-cmd="undo"]'), r=cm.querySelector('[data-cmd="redo"]'); if(u) u.disabled=!hub.undoStack.length; if(r) r.disabled=!hub.redoStack.length; }
  const a=hub.app.getBoundingClientRect(), w=cm.offsetWidth||200, h=cm.offsetHeight||150;
  let px=Math.max(8,Math.min(x-a.left,a.width-w-8)), py=y-a.top; if(py+h>a.height-8) py=Math.max(8,py-h);
  cm.style.left=px+'px'; cm.style.top=py+'px'; placeSub(px,py,w,a); cm.classList.add('show'); S.cmOpen=true;
  setTimeout(()=>document.addEventListener('pointerdown',cmOut,true));
}
function placeSub(px,py,w,a){   /* el submenú se abre a la derecha; si no cabe, a la izquierda, y se ajusta en vertical */
  const h=cm.querySelector('.cmh'); if(!h) return; const d=h.querySelector('.cmsub'), sw=d.offsetWidth||180, sh=d.offsetHeight||240;
  h.classList.toggle('flip',px+w+sw+10>a.width-4&&px-sw-10>=4);
  const top=py+h.offsetTop-6; let dy=-6;
  if(top+sh>a.height-8) dy-=top+sh-(a.height-8);
  if(top+(dy+6)<8) dy=8-(py+h.offsetTop);
  d.style.top=dy+'px';
}
function cmOut(e){ if(!cm.contains(e.target)) closeCm(); }
function closeCm(){ if(!S.cmOpen) return; S.cmOpen=false; cm.classList.remove('show'); document.removeEventListener('pointerdown',cmOut,true); }
cm.addEventListener('pointerdown',e=>e.preventDefault());
cm.addEventListener('click',e=>{ const b=e.target.closest('button:not(:disabled)'); if(!b) return;
  if(e.target.closest('.chv')){ b.closest('.cmh').classList.toggle('open'); return; }   /* en táctil: la flechita abre el submenú */
  closeCm(); const k=b.dataset.cmd; if(['selWord','selAll','copy','cut','paste','expand'].includes(k)) return hub.selOp(k);
  if(b.dataset.bs!==undefined) setBulletStyle(b.dataset.bs); else hub.toolClick(e); });
function setBulletStyle(st){
  const sel=hub.capture(); if(!sel) return; const m=hub.model(); let a=sel.a.i, z=sel.b.i;
  if(m.slice(a,z+1).some(b=>b.type==='cell')) return;
  hub.remember('block'); m.slice(a,z+1).forEach(b=>{ if(b.type!=='bullet'){ b.type='bullet'; b.done=false; } });
  while(a>0&&m[a-1].type==='bullet') a--; while(z<m.length-1&&m[z+1].type==='bullet') z++;
  for(let i=a;i<=z;i++) m[i].bs=st;
  hub.render(m); hub.restore(sel); hub.touch(); hub.afterEdit();
}
hub.scroller.addEventListener('scroll',closeCm,{passive:true});
function caretAt(x,y){
  let n,o;
  if(document.caretPositionFromPoint){ const p=document.caretPositionFromPoint(x,y); if(p){ n=p.offsetNode; o=p.offset; } }
  else if(document.caretRangeFromPoint){ const r=document.caretRangeFromPoint(x,y); if(r){ n=r.startContainer; o=r.startOffset; } }
  if(n && hub.editor.contains(n)) getSelection().collapse(n,o);
}
hub.editor.addEventListener('contextmenu',e=>{
  if(e.shiftKey || hub.reading) return;   /* Mayús + clic derecho: menú del navegador (ortografía) */
  e.preventDefault(); if(S.lastPointer!=='mouse') return;   /* en táctil la pulsación larga la decide el temporizador de abajo */
  if(document.activeElement!==hub.editor) hub.editor.focus({preventScroll:true});
  if((S.lastPointer==='touch'||hub.spell.count()) && getSelection().isCollapsed && !e.target.closest?.('img')) caretAt(e.clientX,e.clientY);
  openCm(e.clientX,e.clientY,e.target);
});
hub.editor.addEventListener('pointerdown',e=>{   /* pulsación larga en pantallas táctiles */
  if(e.pointerType==='mouse' || !e.isPrimary || hub.reading) return;
  clearTimeout(pressT); const x=e.clientX, y=e.clientY, t=e.target; press={x,y};
  pressT=setTimeout(()=>{ if(!press) return; press=null;
    const im=t.closest?.('img'); if(!im && !getSelection().isCollapsed) return;
    if(!im && wordAt(x,y)) return;   /* sobre una palabra, el sistema la selecciona y sale la barra: aquí no se abre menú */
    if(document.activeElement!==hub.editor) hub.editor.focus({preventScroll:true});
    if(!im) caretAt(x,y); openCm(x,y,t); },520);
});
hub.editor.addEventListener('pointermove',e=>{ if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>9){ clearTimeout(pressT); press=null; } });
['pointerup','pointercancel'].forEach(t=>addEventListener(t,()=>{ clearTimeout(pressT); press=null; }));
/* Menús propios también en tarjetas, lienzo y lista de notas */
hub.bCanvas.addEventListener('contextmenu',e=>{
  if(e.shiftKey || hub.reading || e.target.closest('#bMag')) return; e.preventDefault();
  const ce=e.target.closest('.card'), a=fakeAt(e.clientX,e.clientY);
  if(ce){ const c=hub.cardOf(ce); if(c){ hub.select(c); hub.openCardMenu(c,a); } }
  else{ const r=hub.bCanvas.getBoundingClientRect(), x=(e.clientX-r.left)/hub.zoom()-130, y=(e.clientY-r.top)/hub.zoom()-20; hub.popMenu([['Nueva tarjeta aquí',()=>hub.addCard(x,y)],['Nueva tarjeta con imagen aquí',()=>hub.addImgCard(x,y)]],a,hub.boardScreen); }
});
hub.list.addEventListener('contextmenu',e=>{
  const r=e.target.closest('.row'); if(!r || e.shiftKey || S.inTrash || S.inSet || S.hist) return;
  const n=S.data.notes.find(x=>x.id===r.dataset.id); if(!n) return; e.preventDefault();
  hub.openNmenu(n,fakeAt(Math.max(e.clientX,hub.panel.getBoundingClientRect().left+224),e.clientY));
});
/* Imágenes en las notas: un párrafo con <img>, comprimida y guardada dentro de la nota */
const nIn=document.createElement('input'); nIn.type='file'; nIn.accept='image/*'; nIn.hidden=true; hub.app.append(nIn);
nIn.addEventListener('change',async()=>{
  const f=nIn.files[0], cb=nCb; nCb=null; nIn.value=''; if(!f||!cb) return;
  try{ cb(await fileToURL(f)); }catch(_){ hub.imgErr(f); }
});
const pickImage=cb=>{ nCb=cb; nIn.click(); };
async function noteImgFile(f){ try{ insertImg(await fileToURL(f)); }catch(_){ hub.imgErr(f); } }
async function fileToURL(f,steps=[[1000,.8],[760,.68],[560,.55]],lim=260000){
  let im; if(window.createImageBitmap){ try{ im=await createImageBitmap(f,{imageOrientation:'from-image'}); }catch(_){} }
  if(!im) im=await new Promise((ok,no)=>{ const r=new FileReader(); r.onerror=no; r.onload=()=>{ const i=new Image(); i.onload=()=>ok(i); i.onerror=no; i.src=r.result; }; r.readAsDataURL(f); });
  for(const [mx,q] of steps){
    const k=Math.min(1,mx/Math.max(im.width,im.height)), cv=document.createElement('canvas'); cv.width=Math.round(im.width*k); cv.height=Math.round(im.height*k);
    const g=cv.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.drawImage(im,0,0,cv.width,cv.height);
    const u=cv.toDataURL('image/jpeg',q); if(u.length<lim||mx===steps.at(-1)[0]) return u;
  }
}
function insertImg(url){
  hub.editor.focus({preventScroll:true}); if(cmSel) hub.restore(cmSel);
  const s=hub.capture(); if(!s) return; const m=hub.model(), i=s.a.i, l=hub.lines()[i], img=`<img src="${url}" alt="">`; let j=i;
  if(m[i].type==='cell'){   /* en una celda la imagen se añade al final del contenido, al ancho de la celda */
    hub.remember('block'); const e0=!l.textContent&&!l.querySelector('img'); m[i].html=e0?img:m[i].html.replace(/<br>$/,'')+'<br>'+img;
    hub.render(m); const L=hub.lines()[i]; hub.setCaret(L,L.textContent.length); hub.touch(); hub.afterEdit(); return;
  }
  hub.remember('block');
  if(m[i].type==='p' && !l.textContent && !l.querySelector('img')) m[i].html=img; else{ j=i+1; m.splice(j,0,{type:'p',html:img,done:false,align:'',lv:''}); }
  if(!m[j+1]) m.push({type:'p',html:'<br>',done:false,align:'',lv:''});
  hub.render(m); hub.setCaret(hub.lines()[j+1],0); hub.touch(); hub.afterEdit();
  if(hub.editor.innerHTML.length>850000) toast('Esta nota es muy grande y no se sincronizará con Google.');
}
/* Tirador de ancho: aparece en la esquina de la imagen donde está el cursor; el ancho se ajusta en pasos de 5 % */
const imgH=document.createElement('button'); imgH.id='imgH'; imgH.type='button'; imgH.setAttribute('aria-label','Cambiar el ancho de la imagen');
imgH.innerHTML='<svg viewBox="0 0 20 20"><path d="M7 13l6-6M9 13h4V9"/></svg>'; hub.page.append(imgH);
let imgLine=null, imgDrag=null;
function imgHandle(){
  let l=null;
  if(imgDrag) l=imgDrag.l;
  else if(!hub.reading&&S.screen===hub.editorScreen&&document.activeElement===hub.editor){ const s=hub.capture(), x=s&&s.a.i===s.b.i&&hub.lines()[s.a.i]; if(x&&x.tagName==='P'&&x.querySelector('img')) l=x; }
  imgLine=l; if(!l){ imgH.classList.remove('on'); return; }
  const r=l.querySelector('img').getBoundingClientRect(), pr=hub.page.getBoundingClientRect(), left=l.dataset.align==='right';
  const sr=hub.scroller.getBoundingClientRect(), y=Math.max(r.top+8,Math.min(r.bottom-22,sr.bottom-44));   /* siempre dentro de la zona visible */
  imgH.style.transform=`translate(${(left?r.left:r.right)-pr.left-(left?4:22)}px,${y-pr.top}px)`; imgH.classList.toggle('left',left); imgH.classList.add('on');
}
imgH.addEventListener('mousedown',e=>e.preventDefault());
imgH.addEventListener('pointerdown',e=>{
  const l=imgLine; if(!l) return; e.preventDefault(); imgH.setPointerCapture(e.pointerId);
  const im=l.querySelector('img'), cs=getComputedStyle(l), al=l.dataset.align;
  imgDrag={id:e.pointerId,x0:e.clientX,w0:im.getBoundingClientRect().width,pw:l.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),k:al==='center'?2:al==='right'?-1:1,im,l,w:null,rem:false};
});
imgH.addEventListener('pointermove',e=>{
  const d=imgDrag; if(!d||e.pointerId!==d.id) return;
  if(!d.rem){ hub.remember('block'); d.rem=true; }
  d.w=Math.max(d.pw*.1,Math.min(d.pw,d.w0+(e.clientX-d.x0)*d.k)); d.im.style.width=d.w+'px'; imgHandle();
});
const imgEnd=e=>{
  const d=imgDrag; if(!d||e.pointerId!==d.id) return; imgDrag=null; d.im.style.width=''; if(d.w==null) return;
  const pct=Math.round(d.w/d.pw*20)*5; if(pct>=98) delete d.l.dataset.w; else d.l.dataset.w=String(Math.max(10,pct));
  buzz(5); hub.touch(); hub.afterEdit(); imgHandle();
};
imgH.addEventListener('pointerup',imgEnd); imgH.addEventListener('pointercancel',imgEnd);
function imgOp(cmd){
  const i=cmImg, l=hub.lines()[i]; if(!l) return;
  if(cmd==='imgRep') return pickImage(u=>{ const g=hub.lines()[i]?.querySelector('img'); if(!g) return; hub.remember('block'); g.src=u; hub.touch(); hub.afterEdit(); });
  hub.remember('block');
  if(cmd==='imgDel'){ l.querySelector('img')?.remove(); hub.ensureBr(l); hub.render(hub.model()); }
  else{ const m=hub.model(); if(cmd in IA) m[i].align=IA[cmd]; else m[i].w=IW[cmd]; hub.render(m); }
  hub.setCaret(hub.lines()[i],0); hub.touch(); hub.afterEdit();
}

}
