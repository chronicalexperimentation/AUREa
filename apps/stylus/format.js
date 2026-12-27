/* Parte del editor de Stylus, sacada de main.js. Lo que se comparte con otros archivos va por `hub`. */
import { toast } from '../../ui/toast.js';
import { st } from '../../ui/theme.js';
import { S } from '../../core/state.js';
import { createSpeller } from './speller.js';

export function createFormat(hub){
const link=(k,get,set)=>Object.defineProperty(hub,k,{get,set});
link('updateFocus', ()=>updateFocus, v=>{ updateFocus=v; });
link('spell', ()=>spell);
link('placeCaret', ()=>placeCaret, v=>{ placeCaret=v; });
link('keepVisible', ()=>keepVisible, v=>{ keepVisible=v; });
link('hideCaret', ()=>hideCaret, v=>{ hideCaret=v; });
link('hideTool', ()=>hideTool, v=>{ hideTool=v; });
link('scheduleTool', ()=>scheduleTool, v=>{ scheduleTool=v; });
link('afterEdit', ()=>afterEdit, v=>{ afterEdit=v; });
link('cellEnter', ()=>cellEnter, v=>{ cellEnter=v; });
link('inkIn', ()=>inkIn, v=>{ inkIn=v; });
link('insertTable', ()=>insertTable, v=>{ insertTable=v; });
link('cellTab', ()=>cellTab, v=>{ cellTab=v; });
link('goal', ()=>goal, v=>{ goal=v; });
link('findHl', ()=>findHl);
link('findCur', ()=>findCur);
link('glide', ()=>glide, v=>{ glide=v; });
link('rest', ()=>rest, v=>{ rest=v; });
link('URL_RE', ()=>URL_RE);
link('fresh', ()=>fresh, v=>{ fresh=v; });
link('inks', ()=>inks);
link('AL_PATH', ()=>AL_PATH);
link('SC', ()=>SC);
link('toolClick', ()=>toolClick, v=>{ toolClick=v; });

/* ---------- Alineación (por línea; sirve también en celdas) ---------- */
const ALIGNS=['','center','right','justify'], AL_NAME={'':'izquierda',center:'centro',right:'derecha',justify:'justificado'};
const AL_PATH={'':'M3 5h14M3 9h9M3 13h14M3 17h9',center:'M3 5h14M6 9h8M3 13h14M6 17h8',right:'M3 5h14M8 9h9M3 13h14M8 17h9',justify:'M3 5h14M3 9h14M3 13h14M3 17h14'};
let hlLast=1; try{ hlLast=Math.min(8,Math.max(1,+localStorage.getItem('aurea.hl.v1')||1)); }catch(e){}
function paintHl(){   /* el punto del botón muestra el último color; la paleta marca cuál es */
  const dot=document.getElementById('hlDot'); if(dot) dot.style.background='var(--h'+hlLast+')';
  for(let i=1;i<=8;i++) hub.tool.querySelector('[data-cmd="hl'+i+'"]')?.setAttribute('aria-pressed',i===hlLast);
}
function alignIcon(v){
  const b=hub.tool.querySelector('[data-cmd="align"]'); b.querySelector('path').setAttribute('d',AL_PATH[v]);
  b.setAttribute('aria-label','Alineación: '+AL_NAME[v]); b.title='Alineación: '+AL_NAME[v];
}
function alignCycle(){
  const sel=hub.capture(); if(!sel) return; hub.remember('block');
  const m=hub.model(), next=ALIGNS[(ALIGNS.indexOf(m[sel.a.i].align)+1)%4];
  for(let i=sel.a.i;i<=sel.b.i;i++) m[i].align=next;
  hub.render(m); hub.restore(sel); hub.touch(); afterEdit();
}

/* ---------- Tablas ---------- */
const mkCell=()=>{ const d=document.createElement('td'); d.append(document.createElement('br')); return d; };
const mkRow=n=>{ const r=document.createElement('tr'); for(let k=0;k<n;k++) r.append(mkCell()); return r; };
function putCaret(ti,r,c){
  const t=hub.editor.children[ti], row=t?.rows[Math.min(r,t.rows.length-1)], d=row?.cells[Math.min(c,row.cells.length-1)];
  if(d) hub.setCaret(d,d.textContent.length);
}
function cellCtx(td){
  const tr=td.parentElement, tbl=tr.parentElement.parentElement, rows=[...tbl.rows];
  return {tr,tbl,rows,ti:[...hub.editor.children].indexOf(tbl),r:rows.indexOf(tr),c:[...tr.cells].indexOf(td),n:tr.cells.length};
}
function cellEnter(td){   /* Intro: baja; en la última fila crea otra; en una última fila vacía, sale */
  const x=cellCtx(td);
  if(x.r<x.rows.length-1) return putCaret(x.ti,x.r+1,x.c);
  if(x.rows.length>1 && [...x.tr.cells].every(d=>!d.textContent)){
    x.tr.remove(); hub.render(hub.model());
    const nx=hub.editor.children[x.ti].nextElementSibling;
    return hub.setCaret(nx.matches('table')?nx.querySelector('td'):nx.matches('ul,ol')?nx.firstElementChild:nx,0);
  }
  x.tr.after(mkRow(x.n)); hub.render(hub.model()); putCaret(x.ti,x.r+1,x.c);
}
function cellTab(td,back){
  const all=hub.lines(), i=all.indexOf(td), nb=all[i+(back?-1:1)];
  if(nb?.tagName==='TD' && nb.closest('table')===td.closest('table')) return hub.setCaret(nb,nb.textContent.length);
  if(back) return;
  const x=cellCtx(td); hub.remember('block'); x.tr.after(mkRow(x.n)); hub.render(hub.model()); putCaret(x.ti,x.r+1,0); hub.touch(); afterEdit();
}
function insertTable(grid){   /* grid: matriz de textos; sustituye una línea vacía o va después del bloque actual */
  const sel=hub.capture(); if(!sel) return; hub.remember('block');
  const line=hub.lines()[sel.a.i], top=line.closest('ul,ol')||line, tbl=document.createElement('table'), tb=tbl.appendChild(document.createElement('tbody'));
  const w=Math.max(...grid.map(r=>r.length));
  for(const r of grid){ const tr=tb.appendChild(document.createElement('tr')); for(let k=0;k<w;k++){ const d=tr.appendChild(document.createElement('td')); if(r[k]) d.textContent=r[k]; else d.append(document.createElement('br')); } }
  if(line.tagName==='P' && !line.textContent) top.replaceWith(tbl); else top.after(tbl);
  const ti=[...hub.editor.children].indexOf(tbl); hub.render(hub.model()); putCaret(ti,0,0);
}
function tableOp(cmd){
  const s=hub.capture(), td=s&&hub.lines()[s.a.i]; if(td?.tagName!=='TD') return;
  const x=cellCtx(td); let r=x.r, c=x.c; hub.remember('block');
  if((cmd==='rowDel'&&x.rows.length===1)||(cmd==='colDel'&&x.n===1)||cmd==='tableDel'){
    const p=document.createElement('p'); p.append(document.createElement('br')); x.tbl.replaceWith(p);
    const i=hub.lines().indexOf(p); hub.render(hub.model()); hub.setCaret(hub.lines()[i],0);
  }else{
    if(cmd==='rowAdd'){ x.tr.after(mkRow(x.n)); r++; }
    else if(cmd==='colAdd'){ x.rows.forEach(q=>q.cells[c].after(mkCell())); c++; }
    else if(cmd==='rowDel') x.tr.remove();
    else x.rows.forEach(q=>q.cells[c].remove());
    hub.render(hub.model()); putCaret(x.ti,r,c);
  }
  hub.touch(); afterEdit();
}

/* ---------- Tinta: cada letra nueva se asienta ---------- */
const hasInk = typeof Highlight==='function' && window.CSS && CSS.highlights;
const inks = hasInk ? [new Highlight(),new Highlight(),new Highlight()] : [];
inks.forEach((h,i)=>CSS.highlights.set('ink'+(i+1),h));
/* Concentración: atenúa todas las líneas menos la del cursor */
const dim = hasInk ? new Highlight() : null;
if(dim){ dim.priority=-1; CSS.highlights.set('dim',dim); }
const linkHl = hasInk ? new Highlight() : null; if(linkHl) CSS.highlights.set('link',linkHl);
const findHl = hasInk ? new Highlight() : null, findCur = hasInk ? new Highlight() : null;
if(hasInk){ findHl.priority=1; findCur.priority=2; CSS.highlights.set('find',findHl); CSS.highlights.set('findcur',findCur); }
const URL_RE=/\b(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>"'.,;:!?)\]]/g;
let lkT=0;
function updateLinks(){
  linkHl.clear();
  for(const l of hub.lines()){ const t=l.textContent; if(t.length<8) continue;
    for(const m of t.matchAll(URL_RE)){ const r=document.createRange(); r.setStart(...hub.point(l,m.index)); r.setEnd(...hub.point(l,m.index+m[0].length)); linkHl.add(r); } }
}
function updateFocus(){
  if(S.findOpen && document.activeElement!==hub.findInput) hub.findRun(true);
  if(!dim) return; clearTimeout(lkT); lkT=setTimeout(()=>{ updateLinks(); spell.run(); },250); dim.clear();
  if(!st.focus || hub.reading || !hub.inEditor()) return;
  const s=getSelection(), cur=hub.pos(s.focusNode,s.focusOffset).i;
  hub.lines().forEach((l,i)=>{ if(i!==cur && l.textContent){ const r=document.createRange(); r.selectNodeContents(l); dim.add(r); } });
}
const spell = createSpeller({ editor:hub.editor, st, hasInk, wait:hub.wait, toast, lines:hub.lines, point:hub.point, capture:hub.capture, restore:hub.restore, remember:hub.remember, insertPlain:hub.insertPlain, touch:hub.touch, afterEdit, URL_RE,
  canCheck:()=>!hub.reading && S.screen===hub.editorScreen });
let fresh=[], inking=false;
function inkIn(count){
  if(!hasInk||hub.calm.matches||!st.ink) return;
  const s=hub.capture(); if(!s||s.a.o<count) return;
  const line=hub.lines()[s.a.i], r=document.createRange();
  r.setStart(...hub.point(line,s.a.o-count)); r.setEnd(...hub.point(line,s.a.o));
  inks[0].add(r); fresh.push({r,t:performance.now(),step:0});
  if(!inking){ inking=true; requestAnimationFrame(settle); }
}
function settle(now){
  fresh=fresh.filter(f=>{
    const step=Math.max(0,Math.floor((now-f.t)/48));
    if(step!==f.step){ inks[f.step]?.delete(f.r); inks[step]?.add(f.r); f.step=step; }
    return step<3;
  });
  inking=fresh.length>0; if(inking) requestAnimationFrame(settle);
}

/* ================= Cursor y squircle ================= */
let breatheTimer=0, toolTimer=0, toolMode='dot', pointerHeld=false; S.lastPointer=matchMedia('(pointer:coarse)').matches?'touch':'mouse';
addEventListener('pointerdown', e => { S.lastPointer=e.pointerType||S.lastPointer; }, true);
hub.editor.addEventListener('pointerdown', () => pointerHeld=true);
addEventListener('pointerup', () => { if(pointerHeld){ pointerHeld=false; scheduleTool(260); } });
addEventListener('pointercancel', () => { if(pointerHeld){ pointerHeld=false; scheduleTool(S.lastPointer==='mouse'?260:450); } });   /* el móvil cancela el gesto al empezar a seleccionar */

function caretBox(){
  const s=getSelection(); if(!hub.inEditor()) return null;
  const r=document.createRange(); r.setStart(s.focusNode,s.focusOffset); r.collapse(true);
  const p=hub.pos(s.focusNode,s.focusOffset), line=hub.lines()[p.i]; if(!line) return null;
  const cs=getComputedStyle(line), size=parseFloat(cs.fontSize);
  const nl=afterBreak(line,p.o,cs);
  let rect=r.getClientRects()[0], x, mid;
  if(nl){ x=nl.x; mid=nl.mid; }
  else if(rect && rect.height){ x=rect.left; mid=rect.top+rect.height/2; }
  else{
    const lr=line.getBoundingClientRect(), lh=parseFloat(cs.lineHeight);
    x=lr.left+parseFloat(cs.paddingLeft)+parseFloat(cs.borderLeftWidth); mid=lr.top+parseFloat(cs.paddingTop)+lh/2;
    if(p.o>0){
      const q=document.createRange(); q.setStart(...hub.point(line,p.o-1)); q.setEnd(...hub.point(line,p.o));
      const last=[...q.getClientRects()].at(-1); if(last){ x=last.right; mid=last.top+last.height/2; }
    }
  }
  const base=hub.page.getBoundingClientRect(), h=size*1.3;
  return {x:x-base.left, y:mid-base.top-h/2, h, line, o:p.o};
}
function afterBreak(line,o,cs){   /* si el cursor sigue a un «\n», va al inicio de la línea visual siguiente */
  const tx=line.textContent; if(o<1||tx[o-1]!=='\n'||line.dataset.align) return null;
  let k=0; while(tx[o-1-k]==='\n') k++;
  const lr=line.getBoundingClientRect(), lh=parseFloat(cs.lineHeight), b=o-k-1;
  let mid=lr.top+parseFloat(cs.paddingTop)+lh/2;
  if(b>=0){ const q=document.createRange(); q.setStart(...hub.point(line,b)); q.setEnd(...hub.point(line,b+1)); const t=[...q.getClientRects()].at(-1); if(t) mid=t.top+t.height/2; }
  return {x:lr.left+parseFloat(cs.paddingLeft)+parseFloat(cs.borderLeftWidth), mid:mid+k*lh};
}
function hideCaret(){ hub.caret.classList.remove('on','breathe'); }
function placeCaret(jump){
  updateFocus();
  const s=getSelection();
  if(S.screen!==hub.editorScreen || document.activeElement!==hub.editor || !hub.inEditor() || !s.isCollapsed || S.caretHold || hub.editorScreen.classList.contains('flying')) return hideCaret();   /* caretHold: la hoja aún se anima (escalada) */
  const c=caretBox(); if(!c) return hideCaret();
  const appearing=!hub.caret.classList.contains('on');
  hub.caret.classList.toggle('jump', !!jump||appearing);
  hub.caret.style.height=c.h+'px';
  hub.caret.style.transform=`translate(${c.x-1}px,${c.y}px)`;
  hub.caret.classList.add('on');
}
function rest(){
  hub.caret.classList.remove('breathe'); clearTimeout(breatheTimer);
  breatheTimer=setTimeout(()=>hub.caret.classList.add('breathe'),550);
}
function keepVisible(){
  const c=caretBox(); if(!c) return;
  const top=hub.page.getBoundingClientRect().top+c.y, sr=hub.scroller.getBoundingClientRect();
  if(st.tw){ const d=top+c.h/2-(sr.top+sr.height*.42); if(Math.abs(d)>2) glide(hub.scroller.scrollTop+d); return; }
  const over=top+c.h-(sr.bottom-Math.min(96,sr.height*.22)), under=sr.top+28-top;
  if(over>0) glide(hub.scroller.scrollTop+over);
  else if(under>0) glide(hub.scroller.scrollTop-under);
}
/* Desplazamiento propio: una nueva pulsación solo cambia el destino, no lo interrumpe */
let goal=null;
function glide(to){
  to=Math.max(0,Math.min(to,hub.scroller.scrollHeight-hub.scroller.clientHeight));
  if(hub.calm.matches){ hub.scroller.scrollTop=to; return; }
  const idle=goal===null; goal=to;
  if(idle) requestAnimationFrame(glideStep);
}
function glideStep(){
  if(goal===null) return;
  const d=goal-hub.scroller.scrollTop;
  if(Math.abs(d)<1.5){ hub.scroller.scrollTop=goal; goal=null; return; }
  const before=hub.scroller.scrollTop;
  hub.scroller.scrollTop=before+Math.sign(d)*Math.max(1,Math.abs(d)*.18);
  if(hub.scroller.scrollTop===before){ goal=null; return; }
  requestAnimationFrame(glideStep);
}
['wheel','touchstart'].forEach(t=>hub.scroller.addEventListener(t,()=>goal=null,{passive:true}));
function afterEdit(typing){
  placeCaret(); rest();
  requestAnimationFrame(keepVisible);   /* después del desplazamiento propio del navegador */
  hideTool(); scheduleTool(typing?1100:350);
}
function hideTool(){ clearTimeout(toolTimer); hub.tool.classList.remove('show'); }
function scheduleTool(ms){ clearTimeout(toolTimer); toolTimer=setTimeout(()=>showTool(),ms); }
function showTool(mode){
  paintHl();
  if(hub.reading) return hideTool();
  const s=getSelection();
  if(S.screen!==hub.editorScreen || document.activeElement!==hub.editor || !hub.inEditor() || hub.composing && !s.isCollapsed || (pointerHeld && (s.isCollapsed || S.lastPointer==='mouse')) || hub.editorScreen.classList.contains('flying') || hub.app.classList.contains('panel-open') || S.cmOpen) return hideTool();
  const cs=hub.capture(), inCell=!!cs && hub.lines()[cs.a.i]?.tagName==='TD';
  toolMode = !s.isCollapsed ? (mode==='fmore'||mode==='hl'?mode:'format') : (inCell ? 'tbl' : mode==='more' ? 'more' : 'menu');
  const base=hub.page.getBoundingClientRect(), sr=hub.scroller.getBoundingClientRect();
  const pw=hub.page.clientWidth, visBottom=sr.bottom-base.top, visTop=sr.top-base.top;
  const group=hub.tool.querySelector(`[data-g="${toolMode}"]`);
  const w=toolMode==='dot'?40:group.offsetWidth+2, h=toolMode==='dot'?40:50;
  const clampX=x=>Math.max(12,Math.min(x,pw-w-12));
  let x,y;
  if(toolMode==='format'||toolMode==='fmore'||toolMode==='hl'){
    const r=s.getRangeAt(0).getBoundingClientRect(); if(!r.width&&!r.height) return hideTool();
    x=clampX(r.left-base.left+r.width/2-w/2);
    const above=r.top-base.top-h-10, below=r.bottom-base.top+(S.lastPointer==='touch'?34:10);
    y = S.lastPointer==='touch' ? (below+h<visBottom?below:above) : (above>visTop?above:below);
    alignIcon(hub.lines()[cs.a.i]?.dataset.align||'');
    ['bold','italic','underline'].forEach(c=>hub.tool.querySelector(`[data-cmd="${c}"]`).setAttribute('aria-pressed',document.queryCommandState(c)));
  }else{
    const c=caretBox(); if(!c) return hideTool();
    if(c.y+c.h<visTop || c.y>visBottom) return hideTool();
    const atEnd=c.o>=c.line.textContent.length;
    if(toolMode==='dot' && atEnd && c.x+16+w < pw-8){ x=c.x+16; y=c.y+c.h/2-h/2; }
    else{
      x=clampX(c.x-20); y=c.y+c.h+8;
      if(y+h>visBottom) y=c.y-h-8;
    }
    if(toolMode==='menu'||toolMode==='more'){
      const type=hub.typeOf(c.line);
      ['bullet','number','check','h','quote'].forEach(k=>hub.tool.querySelector(`[data-g="${toolMode}"] [data-cmd="${k}"]`)?.setAttribute('aria-pressed',k===type));
      if(toolMode==='more'){
        hub.tool.querySelector('[data-cmd="undo"]').disabled=!hub.undoStack.length;
        hub.tool.querySelector('[data-cmd="redo"]').disabled=!hub.redoStack.length;
        hub.tool.querySelector('[data-cmd="table"]').disabled=!(type==='p' && !c.line.textContent);
      }
    }
  }
  const hidden=!hub.tool.classList.contains('show');
  if(hidden) hub.tool.style.transitionProperty='none';
  hub.tool.className=toolMode; hub.tool.style.width=w+'px'; hub.tool.style.translate=`${Math.round(x)}px ${Math.round(y)}px`;
  if(hidden){ void hub.tool.offsetWidth; hub.tool.style.transitionProperty=''; }
  hub.tool.classList.add('show');
}
hub.tool.addEventListener('pointerdown', e => e.preventDefault());
hub.tool.addEventListener('mousedown', e => e.preventDefault());
const SC={number:'Ctrl+Mayús+7',bullet:'Ctrl+Mayús+8',check:'Ctrl+Mayús+9 · Ctrl+Intro marca',h:'Ctrl+Mayús+H',table:'Ctrl+Alt+T · en una línea vacía',image:'Ctrl+Alt+I'};
if(!hub.coarse.matches) hub.tool.querySelectorAll('[data-cmd]').forEach(b=>{ const k=SC[b.dataset.cmd]; if(k) b.title=b.title.replace(/ \(.*\)$/,'')+' ('+k+')'; });
function toolClick(e){
  const b=e.target.closest('button'); if(!b||b.disabled) return;
  const cmd=b.dataset.cmd;
  if(document.activeElement!==hub.editor) hub.editor.focus({preventScroll:true});
  if(/^sp(\d|Add|Ign)$/.test(cmd)) return spell.act(cmd);
  if(cmd==='open') return showTool('menu');
  if(cmd==='more') return showTool('more');
  if(cmd==='hlpal') return showTool('hl');
  if(cmd==='hlback') return showTool('fmore');
  if(cmd==='hl'||/^hl[0-8]$/.test(cmd)){
    const n=cmd==='hl'?hlLast:+cmd.slice(2); if(n>0){ hlLast=n; try{ localStorage.setItem('aurea.hl.v1',String(n)); }catch(e){} paintHl(); }
    hub.highlight(n); return setTimeout(()=>showTool(),60);
  }
  if(cmd==='less'||cmd==='selless') return showTool();
  if(cmd==='selmore') return showTool('fmore');
  if(['copy','cut','paste','expand','selAll'].includes(cmd)){ hub.selOp(cmd); return setTimeout(()=>showTool(),60); }
  if(cmd==='find') return hub.openFind();
  if(cmd==='image'){ hub.cmSel=hub.capture(); return hub.pickImage(hub.insertImg); }
  if(cmd.startsWith('img')) return hub.imgOp(cmd);
  if(cmd==='indent'||cmd==='outdent') return hub.indentLines(cmd==='indent'?1:-1);
  if(cmd==='align') return alignCycle();
  if(cmd==='table'){ insertTable([['',''],['','']]); hub.touch(); return afterEdit(); }
  if(['rowAdd','rowDel','colAdd','colDel','tableDel'].includes(cmd)) return tableOp(cmd);
  if(cmd==='undo') return hub.undo();
  if(cmd==='redo') return hub.redo();
  if(['bold','italic','underline'].includes(cmd)){ hub.inline(cmd); return showTool(); }
  hub.setType(cmd);
}
hub.tool.addEventListener('click',toolClick);

let lastSel='';
document.addEventListener('selectionchange', () => {
  if(document.activeElement!==hub.editor||!hub.inEditor()) return;
  const s=hub.capture(), key=JSON.stringify(s);
  placeCaret(); rest(); hub.imgHandle();
  if(key===lastSel) return; lastSel=key;
  hideTool();
  scheduleTool(getSelection().isCollapsed?800:(S.lastPointer==='mouse'?260:450));   /* en táctil espera a que se deje de arrastrar */
});
hub.scroller.addEventListener('click',e=>{   /* tocar el espacio vacío del cuerpo llama al teclado, con el cursor al final */
  if(hub.reading||S.screen!==hub.editorScreen||document.activeElement===hub.editor||hub.editor.contains(e.target)||e.target.closest('button,input,#tool,#findBar')) return;
  hub.editor.focus({preventScroll:true}); const l=hub.lines().at(-1); hub.setCaret(l,l.textContent.length);
});
hub.editor.addEventListener('focus', () => requestAnimationFrame(()=>{ placeCaret(true); rest(); scheduleTool(800); }));
hub.editor.addEventListener('blur', () => { hideCaret(); setTimeout(hub.imgHandle,0); setTimeout(()=>{ if(document.activeElement!==hub.editor && !hub.tool.contains(document.activeElement)) hideTool(); },80); });
new ResizeObserver(()=>{ hub.imgHandle(); placeCaret(true); if(hub.tool.classList.contains('show')) showTool(toolMode); }).observe(hub.page);

}
