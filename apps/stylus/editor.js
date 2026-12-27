/* Parte del editor de Stylus, sacada de main.js. Lo que se comparte con otros archivos va por `hub`. */
import { clean } from '../../core/sanitize.js';
import { S } from '../../core/state.js';
import { el } from './text.js';

export function createEditor(hub){
const link=(k,get,set)=>Object.defineProperty(hub,k,{get,set});
link('focusEnd', ()=>focusEnd, v=>{ focusEnd=v; });
link('setCaret', ()=>setCaret, v=>{ setCaret=v; });
link('lines', ()=>lines);
link('capture', ()=>capture, v=>{ capture=v; });
link('inEditor', ()=>inEditor, v=>{ inEditor=v; });
link('pos', ()=>pos, v=>{ pos=v; });
link('restore', ()=>restore, v=>{ restore=v; });
link('point', ()=>point, v=>{ point=v; });
link('model', ()=>model, v=>{ model=v; });
link('remember', ()=>remember, v=>{ remember=v; });
link('render', ()=>render, v=>{ render=v; });
link('insertPlain', ()=>insertPlain, v=>{ insertPlain=v; });
link('composing', ()=>composing, v=>{ composing=v; });
link('typeOf', ()=>typeOf);
link('undoStack', ()=>undoStack, v=>{ undoStack=v; });
link('redoStack', ()=>redoStack, v=>{ redoStack=v; });
link('undo', ()=>undo);
link('redo', ()=>redo);
link('inline', ()=>inline, v=>{ inline=v; });
link('setType', ()=>setType, v=>{ setType=v; });
link('lastKind', ()=>lastKind, v=>{ lastKind=v; });
link('ensureBr', ()=>ensureBr, v=>{ ensureBr=v; });

/* ================= Modelo del editor ================= */
const LINE='P,H2,LI,TD,BLOCKQUOTE';
const lines = () => [...hub.editor.querySelectorAll(':scope>p,:scope>h2,:scope>ul>li,:scope>ol>li,:scope>table>tbody>tr>td,:scope>blockquote')];
const typeOf = l => l.tagName==='TD' ? 'cell' : l.tagName==='BLOCKQUOTE' ? 'quote' : l.tagName==='P' ? 'p' : l.tagName==='H2' ? 'h' : l.parentElement.tagName==='OL' ? 'number' : l.parentElement.dataset.type==='check' ? 'check' : 'bullet';
function ensureBr(el){
  if(el.textContent==='' && !el.querySelector('img')){ if(!el.querySelector('br')) el.append(document.createElement('br')); }
  else if(el.textContent.endsWith('\n') && el.lastChild?.nodeName!=='BR') el.append(document.createElement('br'));   /* un «\n» final solo se ve con un <br> detrás */
}
function model(){ return lines().map(l=>{
  const o={type:typeOf(l), html:l.innerHTML, done:l.dataset.done==='true', align:l.dataset.align||'', lv:l.dataset.lv||'', bs:l.dataset.bs||'', w:l.dataset.w||''};
  if(l.tagName==='TD'){ const tr=l.parentElement; o.cell=[[...hub.editor.children].indexOf(tr.parentElement.parentElement),[...tr.parentElement.children].indexOf(tr),[...tr.children].indexOf(l)]; }
  return o; }); }
function render(m){
  const frag=document.createDocumentFragment(); let box=null, boxType='', tbl=null, tbId=null, rows=[];
  for(const b of m){
    let el;
    if(b.type==='cell'){ box=null;
      if(!tbl||tbId!==b.cell[0]){ tbl=document.createElement('table'); tbl.append(document.createElement('tbody')); frag.append(tbl); tbId=b.cell[0]; rows=[]; }
      const tr=rows[b.cell[1]]||(rows[b.cell[1]]=tbl.firstChild.appendChild(document.createElement('tr'))); el=tr.appendChild(document.createElement('td')); }
    else if(/^(p|h|quote)$/.test(b.type)){ box=null; tbl=null; el=document.createElement({p:'p',h:'h2',quote:'blockquote'}[b.type]); frag.append(el); }
    else{ tbl=null;
      if(!box||boxType!==b.type){
        box=document.createElement(b.type==='number'?'ol':'ul'); boxType=b.type;
        if(b.type==='check') box.dataset.type='check';
        frag.append(box);
      }
      el=document.createElement('li'); if(b.type==='check'&&b.done) el.dataset.done='true'; box.append(el);
    }
    if(b.align) el.dataset.align=b.align;
    if(b.w && b.type==='p') el.dataset.w=b.w;
    if(b.lv && /^(bullet|number|check)$/.test(b.type)) el.dataset.lv=b.lv;
    if(b.bs && b.type==='bullet') el.dataset.bs=b.bs;
    el.innerHTML=b.html; ensureBr(el);
  }
  if(frag.lastChild?.tagName==='TABLE'){ const p=document.createElement('p'); p.append(document.createElement('br')); frag.append(p); }
  if(!frag.childNodes.length){ const p=document.createElement('p'); p.append(document.createElement('br')); frag.append(p); }
  hub.editor.replaceChildren(frag);
}

/* Posiciones como (línea, carácter): sobreviven a cualquier cambio de formato */
function pos(node,offset){
  const all=lines();
  let el=node.nodeType===1?node:node.parentElement;
  let line=el.closest(LINE);
  if(!line||!hub.editor.contains(line)){
    const child=node.childNodes[offset] || null;
    if(child){ const i=all.findIndex(l=>child===l||child.contains(l)); if(i>=0) return {i,o:0}; }
    const i=all.length-1; return {i, o:all[i]?all[i].textContent.length:0};
  }
  const r=document.createRange(); r.setStart(line,0); r.setEnd(node,offset);
  return {i:all.indexOf(line), o:r.toString().length};
}
function point(line,o){
  const w=document.createTreeWalker(line,NodeFilter.SHOW_TEXT); let n,last=null;
  while((n=w.nextNode())){ if(o<=n.length) return [n,o]; o-=n.length; last=n; }
  return last?[last,last.length]:[line,0];
}
function inEditor(){
  const s=getSelection();
  return s.rangeCount>0 && hub.editor.contains(s.anchorNode) && hub.editor.contains(s.focusNode);
}
function capture(){
  if(!inEditor()) return null;
  const r=getSelection().getRangeAt(0);
  return {a:pos(r.startContainer,r.startOffset), b:pos(r.endContainer,r.endOffset)};
}
function restore(sel){
  const all=lines(); if(!all.length) return;
  const at=p=>point(all[Math.max(0,Math.min(p.i,all.length-1))],p.o);
  if(!sel) sel={a:{i:all.length-1,o:1e9}, b:{i:all.length-1,o:1e9}};
  const [an,ao]=at(sel.a), [bn,bo]=at(sel.b);
  getSelection().setBaseAndExtent(an,ao,bn,bo);
}
function setCaret(line,o){ const [n,k]=point(line,o); getSelection().collapse(n,k); }
function focusEnd(){
  if(S.lastPointer!=='touch') hub.editor.focus({preventScroll:true});   /* en táctil no se abre el teclado solo */
  const l=lines().at(-1); setCaret(l,l.textContent.length);
}

/* ---------- Historial ---------- */
let undoStack=[], redoStack=[], lastEdit=0, lastKind='';
const snap = () => ({html:hub.editor.innerHTML, sel:capture()});
function remember(kind){
  const now=Date.now();
  if(kind!=='type' && kind!=='erase' || kind!==lastKind || now-lastEdit>700){
    const s=snap();
    if(undoStack.at(-1)?.html!==s.html){ undoStack.push(s); if(undoStack.length>200) undoStack.shift(); }
  }
  redoStack=[]; lastEdit=now; lastKind=kind;
}
function travel(from,to){
  const s=from.pop(); if(!s) return;
  to.push(snap()); hub.editor.innerHTML=s.html; hub.editor.focus({preventScroll:true}); restore(s.sel);
  lastKind=''; hub.touch(); hub.afterEdit();
}
const undo=()=>travel(undoStack,redoStack), redo=()=>travel(redoStack,undoStack);

/* ---------- Operaciones de bloque ---------- */
function deleteSelection(){
  const sel=capture(); if(!sel) return;
  if(sel.a.i===sel.b.i && sel.a.o===sel.b.o) return;
  const all=lines(), first=all[sel.a.i], last=all[sel.b.i];
  if(first!==last && all.slice(sel.a.i,sel.b.i+1).some(l=>l.tagName==='TD')){   /* en tablas solo se vacían las celdas */
    all.slice(sel.a.i,sel.b.i+1).forEach(l=>{ if(l.tagName==='TD'){ l.replaceChildren(); ensureBr(l); } });
    render(model()); return restore({a:{i:sel.a.i,o:0},b:{i:sel.a.i,o:0}});
  }
  const r=document.createRange(); r.setStart(...point(first,sel.a.o)); r.setEnd(...point(last,sel.b.o));
  r.deleteContents();
  if(first!==last){
    all.slice(sel.a.i+1,sel.b.i).forEach(l=>l.remove());
    first.querySelectorAll(':scope>br').forEach(b=>b.remove());
    while(last.firstChild) first.append(last.firstChild);
    last.remove();
  }
  ensureBr(first); render(model()); restore({a:sel.a,b:sel.a});
}
function splitLine(){
  deleteSelection();
  const sel=capture(); if(!sel) return;
  if(lines()[sel.a.i].tagName==='TD') return hub.cellEnter(lines()[sel.a.i]);
  const m=model(), line=lines()[sel.a.i], type=typeOf(line);
  if(line.textContent==='' && type!=='p'){ m[sel.a.i].type='p'; render(m); restore(sel); return; }
  const r=document.createRange(); r.setStart(...point(line,sel.a.o)); r.setEnd(line,line.childNodes.length);
  const tail=document.createElement('div'); tail.append(r.extractContents());
  const head=line.innerHTML;
  const nextType = type==='h' ? (sel.a.o===0?'h':'p') : type;
  const trim=h=>{ const d=document.createElement('div'); d.innerHTML=h; if(!d.textContent && !d.querySelector('img')) return '<br>'; return h; };
  m.splice(sel.a.i,1,{type: type==='h'&&sel.a.o===0?'p':type, html:trim(head), done:m[sel.a.i].done, align:m[sel.a.i].align, lv:m[sel.a.i].lv,bs:m[sel.a.i].bs},{type:nextType, html:trim(tail.innerHTML), done:false, align:m[sel.a.i].align, lv:m[sel.a.i].lv,bs:m[sel.a.i].bs});
  render(m); setCaret(lines()[sel.a.i+1],0);
}
function softBreak(){   /* Mayús+Intro: salto de línea sin crear otro bloque */
  deleteSelection();
  const s=capture(); if(!s) return;
  const line=lines()[s.a.i], r=document.createRange(); r.setStart(...point(line,s.a.o)); r.collapse(true);
  r.insertNode(document.createTextNode('\n')); line.normalize(); ensureBr(line); setCaret(line,s.a.o+1);
}
function mergeLines(i){ /* une la línea i con la anterior */
  const all=lines(), a=all[i-1], b=all[i]; if(!a||!b) return;
  if(a.tagName==='TD'||b.tagName==='TD'){
    if(b.tagName!=='TD' && !b.textContent){ b.remove(); render(model()); }
    const t=lines()[i-1]; setCaret(t,t.textContent.length); return;
  }
  const o=a.textContent.length;
  if(o===0 && !a.querySelector('img')) a.replaceChildren(); else a.querySelectorAll(':scope>br').forEach(x=>x.remove());
  if(b.textContent) while(b.firstChild) a.append(b.firstChild);
  b.remove(); ensureBr(a); render(model()); setCaret(lines()[i-1],o);
}
function insertPlain(text){
  deleteSelection();
  text.replace(/\r\n?/g,'\n').split('\n').forEach((part,k)=>{
    if(k) splitLineKeep();
    if(!part) return;
    const sel=capture(); const line=lines()[sel.a.i];
    if(line.textContent==='' && !line.querySelector('img')) line.replaceChildren();
    const r=document.createRange(); r.setStart(...point(line,sel.a.o)); r.collapse(true);
    r.insertNode(document.createTextNode(part)); line.normalize();
    setCaret(line,sel.a.o+part.length);
  });
}
function splitLineKeep(){ /* como Intro, pero sin salir de la lista en líneas vacías al pegar */
  const sel=capture(), line=lines()[sel.a.i];
  if(line.textContent===''){
    const m=model(); m.splice(sel.a.i+1,0,{type:m[sel.a.i].type,html:'<br>',done:false,align:m[sel.a.i].align,lv:m[sel.a.i].lv,bs:m[sel.a.i].bs}); render(m); setCaret(lines()[sel.a.i+1],0);
  } else splitLine();
}
function setType(type){
  const sel=capture(); if(!sel) return;
  remember('block');
  const m=model(), part=m.slice(sel.a.i,sel.b.i+1);
  if(part.some(b=>b.type==='cell')) return;
  const target=part.every(b=>b.type===type)?'p':type;
  part.forEach(b=>{ b.type=target; b.done=false; });
  render(m); restore(sel); hub.touch();
  if(!hub.calm.matches) lines().slice(sel.a.i,sel.b.i+1).forEach(l=>l.animate([{opacity:.25,transform:'translateX(-7px)'},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.32,.72,0,1)'}));
  hub.afterEdit();
}
/* Resaltar: n = 1..8 pone o cambia el color, 0 lo quita; repetir el mismo color sobre todo lo seleccionado lo quita */
function highlight(n){
  if(!inEditor()) return; const g=getSelection(); if(!g.rangeCount||g.isCollapsed) return;
  const r=g.getRangeAt(0), root=r.commonAncestorContainer.nodeType===3?r.commonAncestorContainer.parentNode:r.commonAncestorContainer;
  const tw=document.createTreeWalker(root,NodeFilter.SHOW_TEXT), found=[];
  for(let t;(t=tw.nextNode());) if(t.data.length && r.intersectsNode(t) && hub.editor.contains(t)) found.push(t);
  const sc=r.startContainer, so=r.startOffset, ec=r.endContainer, eo=r.endOffset, mids=[];
  for(let k=found.length-1;k>=0;k--){   /* de atrás hacia delante, para que los cortes no muevan los siguientes */
    let t=found[k], a=t===sc?so:0, b=t===ec?eo:t.length; if(b<=a) continue;
    if(b<t.length) t.splitText(b); if(a>0) t=t.splitText(a); mids.unshift(t);
  }
  if(!mids.length) return; remember('block');
  const cur=t=>t.parentElement.closest('mark[data-h]');
  if(n>0 && mids.every(t=>cur(t)?.dataset.h===String(n))) n=0;
  const part=(m,frag)=>{ if(!frag.textContent) return null; const k=m.cloneNode(false); k.append(frag); return k; };
  for(const t of mids){
    const m=cur(t);
    if(m){
      const tail=document.createRange(); tail.setStartAfter(t); tail.setEnd(m,m.childNodes.length); const fa=part(m,tail.extractContents());
      const head=document.createRange(); head.setStart(m,0); head.setEndBefore(t); const fb=part(m,head.extractContents());
      if(fb) m.before(fb); if(fa) m.after(fa);
      if(n>0) m.dataset.h=n; else m.replaceWith(...m.childNodes);
    } else if(n>0){ const k=document.createElement('mark'); k.dataset.h=n; t.before(k); k.append(t); }
  }
  for(const m of [...hub.editor.querySelectorAll('mark[data-h]')]){   /* junta marcas vecinas del mismo color */
    if(!m.isConnected) continue; let x;
    while((x=m.nextSibling) && x.nodeName==='MARK' && x.dataset.h===m.dataset.h){ m.append(...x.childNodes); x.remove(); }
  }
  const f=mids[0], l=mids[mids.length-1], len=(n,o)=>{ const q=document.createRange(); q.setStart(hub.editor,0); q.setEnd(n,o); return q.toString().length; };
  const from=len(f,0), to=len(l,l.length);   /* posiciones en el texto: sobreviven a que normalize() una nodos vecinos */
  hub.editor.normalize();
  const at=i=>{ const w=document.createTreeWalker(hub.editor,NodeFilter.SHOW_TEXT); let acc=0; for(let t;(t=w.nextNode());){ if(i<=acc+t.length) return [t,i-acc]; acc+=t.length; } };
  const A=at(from), B=at(to); if(A&&B){ const nr=document.createRange(); nr.setStart(...A); nr.setEnd(...B); g.removeAllRanges(); g.addRange(nr); }
  hub.touch(); hub.afterEdit();
}
hub.highlight=highlight;
function inline(cmd){
  if(!inEditor()) return;
  remember('block');
  document.execCommand('styleWithCSS',false,false);
  document.execCommand(cmd);
  hub.touch(); hub.afterEdit();
}
function toggleCheck(li){
  remember('block');
  if(li.dataset.done==='true') delete li.dataset.done; else li.dataset.done='true';
  hub.touch();
}
function repair(){
  const ok=[...hub.editor.childNodes].every(n=>n.nodeType===1 && (/^(P|H2|TABLE|BLOCKQUOTE)$/.test(n.tagName) || (/^(UL|OL)$/.test(n.tagName) && n.children.length && [...n.children].every(c=>c.tagName==='LI'))));
  if(ok && hub.editor.childNodes.length && !hub.editor.querySelector('span,font,div,[style]')){ lines().forEach(ensureBr); return; }
  const sel=capture();
  [...hub.editor.childNodes].forEach(n=>{
    if(n.nodeType===3 || (n.nodeType===1 && !/^(P|H2|UL|OL|TABLE|BLOCKQUOTE)$/.test(n.tagName))){
      const p=document.createElement('p'); n.replaceWith(p); p.append(n);
    }
  });
  hub.editor.innerHTML=clean(hub.editor.innerHTML); render(model()); restore(sel);
}

/* ---------- Entrada ---------- */
let composing=false, beforeLen=0, softKey=false;
hub.editor.addEventListener('keydown',e=>{ if(e.key==='Enter') softKey=e.shiftKey&&!e.ctrlKey&&!e.metaKey; });
hub.editor.addEventListener('compositionstart', () => {
  const s=capture(); remember('type');
  if(s && s.a.i!==s.b.i) deleteSelection();
  composing=true;
});
hub.editor.addEventListener('compositionend', () => { composing=false; repair(); hub.touch(); hub.afterEdit(); });

hub.editor.addEventListener('beforeinput', e => {
  const t=e.inputType;
  beforeLen=hub.editor.textContent.length;
  if(t==='historyUndo'){ e.preventDefault(); return undo(); }
  if(t==='historyRedo'){ e.preventDefault(); return redo(); }
  if(t==='insertCompositionText') return;
  const sel=capture(); if(!sel) return;
  if(!e.cancelable){ remember('erase'); return; }
  const collapsed=sel.a.i===sel.b.i && sel.a.o===sel.b.o, multi=sel.a.i!==sel.b.i;
  const done=()=>{ e.preventDefault(); hub.touch(); hub.afterEdit(true); };

  if(t==='insertText' && e.data===' ' && collapsed){   /* atajos: «# », «- », «1. », «[] », «> » */
    const ln=lines()[sel.a.i], mp=hub.MD.get(ln.textContent);
    if(mp && typeOf(ln)==='p' && sel.a.o===ln.textContent.length){ remember('block'); const m=model(); m[sel.a.i]={...m[sel.a.i],type:mp,html:'<br>'}; render(m); setCaret(lines()[sel.a.i],0); return done(); }
  }
  if(t==='insertLineBreak' && softKey){ softKey=false; remember('block'); softBreak(); return done(); }
  if(t==='insertParagraph'||t==='insertLineBreak'){ softKey=false; remember('block'); splitLine(); return done(); }
  if(t.startsWith('format')){ e.preventDefault(); const c={formatBold:'bold',formatItalic:'italic',formatUnderline:'underline'}[t]; if(c) inline(c); return; }
  if(t==='insertFromPaste'||t==='insertFromDrop'){ e.preventDefault(); return; }
  if(t.startsWith('delete')){
    const line=lines()[sel.a.i];
    if(multi){ remember('block'); deleteSelection(); return done(); }
    if(collapsed && /Backward/.test(t) && sel.a.o===0){
      e.preventDefault();
      if(line.tagName==='TD') return;
      if(line.querySelector('img') && !line.textContent){ remember('block'); line.querySelector('img').remove(); ensureBr(line); return done(); }
      if(line.dataset.lv){ hub.indentLines(-1); return done(); }
      if(typeOf(line)!=='p'){ const m=model(); remember('block'); m[sel.a.i].type='p'; render(m); restore(sel); return done(); }
      if(sel.a.i>0){ remember('block'); mergeLines(sel.a.i); return done(); }
      return;
    }
    if(collapsed && /Forward/.test(t) && sel.a.o>=line.textContent.length){
      e.preventDefault();
      if(line.tagName==='TD') return;
      if(lines()[sel.a.i+1]){ remember('block'); mergeLines(sel.a.i+1); return done(); }
      return;
    }
    remember('erase'); return;
  }
  remember('type');
  if(multi && e.data!=null){ deleteSelection(); insertPlain(e.data); return done(); }
});
hub.editor.addEventListener('input', e => {
  const added=hub.editor.textContent.length-beforeLen;
  if(!composing) repair();
  hub.touch();
  if(e.inputType?.startsWith('insert') && added>0 && added<=3) hub.inkIn(added);
  hub.afterEdit(true);
});
hub.editor.addEventListener('paste', e => {
  e.preventDefault();
  let text=e.clipboardData?.getData('text/plain');
  if(!text){ const pf=hub.imgFileOf(e.clipboardData); if(pf&&!hub.reading){ hub.cmSel=null; hub.noteImgFile(pf); } return; }   /* captura o imagen copiada */
  const sel=capture(); if(!sel) return;
  const inCell=lines()[sel.a.i]?.tagName==='TD';
  const grid=text.replace(/\r\n?/g,'\n').replace(/\n+$/,'').split('\n').map(r=>r.split('\t'));
  if(!inCell && grid.some(r=>r.length>1)){ deleteSelection(); hub.insertTable(grid); hub.touch(); return hub.afterEdit(true); }   /* Excel / Sheets */
  if(inCell) text=text.replace(/\s*\n\s*/g,' ').replace(/\t/g,' ');
  remember('block'); insertPlain(text); hub.touch(); hub.afterEdit(true);
});
hub.editor.addEventListener('cut', e => {
  const s=getSelection(); if(!inEditor()||s.isCollapsed) return;
  e.preventDefault(); e.clipboardData.setData('text/plain',s.toString());
  remember('block'); deleteSelection(); hub.touch(); hub.afterEdit();
});
hub.editor.addEventListener('dragover',e=>{ if(e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
hub.editor.addEventListener('drop',e=>{ e.preventDefault(); const f=hub.imgFileOf(e.dataTransfer); if(!f||hub.reading) return; hub.caretAt(e.clientX,e.clientY); hub.cmSel=null; hub.noteImgFile(f); });
hub.editor.addEventListener('keydown', e => {
  const mod=(e.ctrlKey||e.metaKey) && !e.altKey, k=e.key.toLowerCase();
  if(e.key==='Tab' && !mod && !e.altKey){ const s=capture(), l=s&&lines()[s.a.i]; if(l?.tagName==='TD'){ e.preventDefault(); hub.cellTab(l,e.shiftKey); } else if(l?.tagName==='LI'){ e.preventDefault(); hub.indentLines(e.shiftKey?-1:1); } return; }
  const cx=e.ctrlKey||e.metaKey, SK=cx&&e.shiftKey&&!e.altKey?{Digit7:'number',Digit8:'bullet',Digit9:'check',KeyH:'h'}[e.code]:cx&&e.altKey&&!e.shiftKey?{KeyT:'table',KeyI:'image'}[e.code]:null;
  if(SK){ e.preventDefault(); hub.tool.querySelector(`[data-cmd="${SK}"]`)?.click(); return; }
  if(!mod) return;
  if(k==='z'){ e.preventDefault(); e.shiftKey?redo():undo(); }
  else if(k==='y'){ e.preventDefault(); redo(); }
  else if(k==='b'||k==='i'||k==='u'){ e.preventDefault(); inline({b:'bold',i:'italic',u:'underline'}[k]); }
  else if(k==='enter'){
    e.preventDefault(); const s=capture(); const l=s&&lines()[s.a.i];
    if(l && typeOf(l)==='check') toggleCheck(l);
  }
});
hub.editor.addEventListener('pointerdown', e => {
  const li=e.target.closest?.('ul[data-type="check"]>li');
  if(li && e.clientX < li.getBoundingClientRect().left){ e.preventDefault(); toggleCheck(li); }
});

}
