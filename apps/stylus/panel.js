import { cloud } from '../../core/cloud.js';
/* Panel lateral de Stylus: lista de notas y tableros, papelera, ajustes, menú de cada nota y el gesto que lo abre y cierra. */
import { S } from '../../core/state.js';
import { toast } from '../../ui/toast.js';
import { buzz } from '../../ui/haptics.js';
import { st, saveSt } from '../../ui/theme.js';
import { el, fold, plain } from './text.js';
import { GEAR_SVG, ICON_TRASH, ICON_PIN, ICON_DOTS } from './icons.js';
export function createPanel(env){
const { $, app, welcome, titleScreen, editorScreen, editor, menuBtn, panel, list, homeBtn, readBtn, readFind, calm, markPurged, persist, applySt, alive, trashed, show, closeLayer, newDraft, showMenu, inEditor, capture, restore, swap, exitRow, closeNmenu, openNmenu, vers, saveVers, snapshot, drawHistory, closeFind, boardScreen, boardBack, ICON_BOARD, popMenu, newBoard, openBoard, hideCaret, hideTool, openNote, backup, dueOf } = env;
/* ================= Panel ================= */
let ptab='note', quietOpen=false, drawerPrepped=false, query=''; S.panelLayer=null; S.inTrash=false; S.inSet=false; S.hist=null; S.nmenu=null; S.returnTo=null;
function prepList(){ S.inTrash=false; S.inSet=false; S.hist=null; query=''; $('search').value=''; ptab=(S.screen===boardScreen||S.current?.kind==='card')?'board':'note'; drawList(); drawerPrepped=true; }
function openPanel(fromDrag){
  const drag = fromDrag===true; if(drag) buzz(4);   /* abierto con el gesto: la lista ya se dibujó y lo pesado espera a que termine la animación */
  closeFind();
  const a=document.activeElement;
  S.returnTo = a===editor ? {el:editor, sel:capture()} : null;
  a?.blur?.(); hideTool(); hideCaret();
  const save=()=>{ if(S.current && S.screen===editorScreen) snapshot(S.current,true); persist(); };
  if(drag){ setTimeout(save,80); if(!drawerPrepped) prepList(); } else { save(); prepList(); }
  drawerPrepped=false;
  app.classList.add('panel-open'); panel.inert=false; menuBtn.setAttribute('aria-expanded','true');
  [titleScreen,editorScreen,boardScreen,menuBtn,homeBtn,readBtn,readFind,boardBack].forEach(x=>x.inert=true);
  S.panelLayer=closeLayer(()=>closePanel(true));
  if(S.lastPointer!=='touch') $('closeBtn').focus({preventScroll:true});
  if(!calm.matches && !quietOpen && !drag) [...list.children].slice(0,10).forEach((r,i)=>r.animate([{opacity:0,transform:'translateX(-14px)'},{opacity:1,transform:'none'}],{duration:520,delay:90+i*35,easing:'cubic-bezier(.32,.72,0,1)',fill:'backwards'}));
}
function closePanel(giveBack){
  if(!app.classList.contains('panel-open')) return;
  closeNmenu(); S.panelLayer?.destroy(); S.panelLayer=null;
  app.classList.remove('panel-open'); panel.inert=true; menuBtn.setAttribute('aria-expanded','false');
  menuBtn.inert=false; boardBack.inert=false; homeBtn.inert=false; readBtn.inert=false; readFind.inert=false; S.screen.inert=false; panel.style.transform='';
  if(giveBack && S.returnTo && S.screen===editorScreen){ if(S.lastPointer!=='touch') editor.focus({preventScroll:true}); restore(S.returnTo.sel); }   /* en táctil el teclado vuelve al tocar el cuerpo */
  S.returnTo=null;
}
const fmtHour=new Intl.DateTimeFormat('es-CO',{hour:'numeric',minute:'2-digit'}), fmtDay=new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short'});
const when = t => {
  const d=new Date(t), today=new Date(); const day=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((day(today)-day(d))/864e5);
  if(diff===0) return fmtHour.format(d);
  if(diff===1) return 'Ayer';
  return fmtDay.format(d);
};
function preview(html){ return plain(html).slice(0,90) || 'Sin texto'; }
/* Al abrir Ajustes el engranaje da una vuelta que se va frenando hasta asentarse junto al título */
function gearTurn(){
  const g=$('panelName').querySelector('.gear'); if(!g||calm.matches) return;
  g.animate([{transform:'rotate(-360deg) scale(.55)',opacity:0},{transform:'rotate(0deg) scale(1)',opacity:1}],{duration:1100,easing:'cubic-bezier(.22,1,.36,1)'});
}
function snip(n,q){
  const t=plain(n.html), i=fold(t).indexOf(q);
  if(i<0) return preview(n.html);
  return (i>24?'…':'')+t.slice(Math.max(0,i-24),i+66);
}
function drawList(){
  const sub=S.inTrash||S.inSet||!!S.hist, q=sub?'':fold(query.trim());
  const hasB=alive().some(n=>n.kind==='board'), hasN=alive().some(n=>n.kind!=='board'), both=hasB&&hasN&&!sub;
  $('tabs').hidden=!both; if(both) $('tabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.t===ptab));
  const notes=S.inTrash?trashed():alive().filter(n=>q?fold(n.title+' '+plain(n.html)).includes(q):(!both||(n.kind==='board')===(ptab==='board'))).sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0));
  { const pn=$('panelName'); pn.textContent=S.inSet?'Ajustes':S.hist?'Historial':S.inTrash?'Papelera':(both&&!q&&ptab==='board')?'Tableros':'Notas';
    if(S.inSet){ const g=el('i','gear'); g.setAttribute('aria-hidden','true'); g.innerHTML=GEAR_SVG; pn.prepend(g); } }
  $('newBtn').hidden=sub; $('todayBtn').hidden=sub; $('searchBox').hidden=sub; $('trashBack').hidden=!sub; $('panelFoot').hidden=sub;
  $('trashLabel').textContent=trashed().length?`Papelera (${trashed().length})`:'Papelera';
  closeNmenu(); list.replaceChildren();
  if(S.inSet) return drawSettings();
  if(S.hist) return drawHistory();
  if(!notes.length){ list.append(el('p','empty',S.inTrash?'La papelera está vacía.':q?'Sin resultados.':'Aquí aparecerán tus notas.')); return; }
  if(S.inTrash) list.append(el('p','note-local','Se vacía sola a los 30 días.'));
  for(const n of notes){
    const row=el('div','row'+(!S.inTrash&&S.screen===editorScreen&&n===S.current?' current':''));
    const open=el(S.inTrash?'div':'button','open'); row.dataset.id=n.id;
    const tt=el('b'); if(n.pinned&&!S.inTrash){ const pi=el('i','pin'); pi.innerHTML=ICON_PIN; tt.append(pi); } if(n.kind==='board'){ const bi=el('i','pin'); bi.innerHTML=ICON_BOARD; tt.append(bi); } tt.append(n.title||'Sin título');
    open.append(tt, el('small','',`${when(n.updated)}   ${q?snip(n,q):n.kind==='board'?`Tablero · ${n.cards.length} ${n.cards.length===1?'tarjeta':'tarjetas'}`:preview(n.html)}`));
    row.append(open);
    if(S.inTrash){
      const back=el('button','icon-btn restore','Restaurar');
      back.onclick=()=>exitRow(n.id,()=>{ n.deleted=null; n.updated=Date.now(); persist(n); drawList(); });
      const kill=el('button','icon-btn'); kill.innerHTML=ICON_TRASH; kill.setAttribute('aria-label',`Eliminar «${n.title}» para siempre`);
      let armed=0;
      kill.onclick=()=>{
        if(!armed){ kill.className='icon-btn confirm'; kill.textContent='¿Eliminar?'; armed=setTimeout(()=>drawList(),3000); return; }
        clearTimeout(armed); exitRow(n.id,()=>{ S.data.notes=S.data.notes.filter(x=>x!==n); delete vers[n.id]; saveVers(); markPurged(n.id); persist(); drawList(); });
      };
      row.append(back,kill);
    }else{
      open.onclick=()=>{
        if(n.kind==='board'){ S.draftLayer?.destroy(); S.draftLayer=null; S.returnTo=null; closePanel(false); openBoard(n); return; }
        const same=n===S.current && S.screen===editorScreen;
        if(!same){ S.draftLayer?.destroy(); S.draftLayer=null; S.returnTo=null; openNote(n); }
        closePanel(same); if(!same){ show(editorScreen); showMenu(); }
      };
      if(n.kind==='board'){ if(n.cards.some(c=>c.due&&!c.done)) row.append(dueOf().boardBadge()); } else if(n.due) row.append(dueOf().dueBadge(n));
      const more=el('button','icon-btn del'); more.innerHTML=ICON_DOTS; more.setAttribute('aria-label',`Más acciones de «${n.title}»`);
      more.onclick=()=>openNmenu(n,more);
      row.append(more);
    }
    list.append(row);
  }
}
function remove(n){ if(app.classList.contains('panel-open')) return exitRow(n.id,()=>doRemove(n)); doRemove(n); }
function doRemove(n){
  const was=n===S.current, onBoard=n===S.board&&S.screen===boardScreen;
  n.deleted=Date.now();
  if(onBoard){
    S.returnTo=null; S.board=null; const o=alive()[0]; closePanel(false);
    if(!o){ S.data.last=null; newDraft(); } else if(o.kind==='board') openBoard(o); else { openNote(o); show(editorScreen); showMenu(); }
  }else if(was){
    S.returnTo=null;
    const other=alive().find(x=>x.kind!=='board');
    if(other){ if(S.screen===editorScreen) openNote(other); else S.current=null; }
    else { S.current=null; S.data.last=null; closePanel(false); newDraft(); }
  }
  persist(n); if(app.classList.contains('panel-open')) drawList();
  toast('Nota movida a la papelera', ()=>{
    n.deleted=null; n.updated=Date.now(); persist(n);
    if(onBoard){ S.draftLayer?.destroy(); S.draftLayer=null; closePanel(false); openBoard(n); }
    else if(was){ S.draftLayer?.destroy(); S.draftLayer=null; openNote(n); show(editorScreen); showMenu(); app.classList.contains('panel-open') && (editorScreen.inert=true); }
    if(app.classList.contains('panel-open')) drawList();
  });
}
menuBtn.addEventListener('click', openPanel);
$('closeBtn').addEventListener('click', ()=>closePanel(true));
$('scrim').addEventListener('click', ()=>closePanel(true));
$('newBtn').addEventListener('click', e=>popMenu([['Nota',()=>{ S.returnTo=null; closePanel(false); newDraft(); }],['Tablero',newBoard]],e.currentTarget,panel));
$('trashToggle').addEventListener('click', ()=>swap(()=>{ S.inTrash=true; drawList(); }));
$('trashBack').addEventListener('click', ()=>swap(()=>{ S.inTrash=false; S.inSet=false; S.hist=null; drawList(); },-1));
$('setToggle').addEventListener('click', ()=>{
  const ic=$('setToggle').querySelector('svg');   /* el del pie arranca el giro y el del título lo recoge */
  if(!calm.matches) ic.animate([{transform:'rotate(0deg)'},{transform:'rotate(110deg)'}],{duration:180,easing:'ease-in'});
  swap(()=>{ S.inSet=true; drawList(); gearTurn(); });
});
$('tabs').addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b||b.dataset.t===ptab) return; const t=b.dataset.t; swap(()=>{ ptab=t; drawList(); }, t==='board'?1:-1); });
$('search').addEventListener('input', e=>{ query=e.target.value; drawList(); });
$('search').addEventListener('keydown', e=>{ if(e.key==='Escape' && e.target.value){ e.stopPropagation(); e.target.value=''; query=''; drawList(); } });

/* ---------- Ajustes (vista del panel) ---------- */
function drawSettings(){
  const box=el('div','set');
  const seg=(title,key,opts)=>{
    const w=el('div'), g=el('div','seg'); w.append(el('h3','',title)); g.setAttribute('role','group'); g.setAttribute('aria-label',title);
    for(const [v,label,css,name] of opts){
      const b=el('button','',label); if(css) b.style.cssText=css; if(name) b.setAttribute('aria-label',name);
      b.setAttribute('aria-pressed',st[key]===v);
      b.onclick=()=>{ st[key]=v; saveSt(); applySt(); [...g.children].forEach((c,i)=>c.setAttribute('aria-pressed',opts[i][0]===v)); };
      g.append(b);
    }
    w.append(g); return w;
  };
  const sw=(label,hint,key)=>{
    const b=el('button','sw'), t=el('span'); t.append(label,el('small','',hint)); b.append(t,el('i'));
    b.setAttribute('role','switch'); b.setAttribute('aria-checked',st[key]);
    b.onclick=()=>{ st[key]=!st[key]; b.setAttribute('aria-checked',st[key]); saveSt(); applySt(); };
    return b;
  };
    const act=(label,hint,fn)=>{ const b=el('button','sw'), t=el('span'); t.append(label,el('small','',hint)); b.append(t); b.onclick=fn; return b; };
  /* ---- 3.2 · Botones de Google ---- */
  const cloudBtn = el('button', 'cloud-btn'); cloudBtn.innerHTML='<svg viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>'; cloudBtn.append(el('span','',cloud?.user ? (cloud.user.email||'Google') : 'Conectar con Google'));
  cloudBtn.title = cloud?.user ? 'Sincronizar ahora' : 'Conectar con Google';
  cloudBtn.onclick = async () => {
    if (!cloud) return;
    if (cloud.user) { if (!cloud.ready) { toast('Esperando conexión con la nube…'); return; } await cloud.flush(S.data.notes); toast(cloud.status); }
    else {
      try { await cloud.login(); toast('Cuenta de Google conectada.'); }
      catch (err) { toast('Error al iniciar sesión: ' + (err?.code || 'revisa el dominio')); }
    }
  };
  const logoutBtn = cloud?.user ? el('button', 'cloud-link', 'Cerrar sesión') : null;
  if (logoutBtn) logoutBtn.onclick = async () => { await cloud.logout(); toast('Sesión cerrada.'); if (S.inSet) drawList(); };
  /* ---- Fin 3.2 ---- */
  box.append(
    cloudBtn, ...(cloud?.user?[el('small','cloud-st',cloud.status)]:[]), ...(logoutBtn?[logoutBtn]:[]),
    seg('Iluminación','theme',[['auto','Auto','','Automática'],['light','Clara'],['dark','Oscura'],['vela','Vela']]),
    seg('Lectura','font',[['aurea','Clásica','font-family:var(--brand)'],['sans','Sans','font-family:Arial,Helvetica,sans-serif'],['humanist','Humanista','font-family:"EB Garamond",Garamond,serif;font-size:15.5px']]),
    seg('Tamaño de letra','size',[[0,'A','font-size:12px','Pequeño'],[1,'A','font-size:15px','Mediano'],[2,'A','font-size:18px','Grande'],[3,'A','font-size:21px','Muy grande']]),
    el('h3','','Escritura'),
    sw('Modo enfoque','Atenúa todo salvo lo que estás escribiendo','focus'),
    sw('Máquina de escribir','Mantiene la línea activa a media altura','tw'),
    sw('Tinta que se desvanece','Las palabras nuevas aparecen con suavidad','ink'),
    sw('Contador de palabras','Muestra cuántas palabras tiene la nota','count'),
    sw('Corrector ortográfico','Subraya errores (español de Colombia y México)','spell'),
    seg('Al abrir','start',[['last','Última nota'],['new','Nota nueva']]),
    el('h3','','Copias'),
    act('Exportar todas las notas', st.lastBackup?`Última copia: ${when(st.lastBackup)}`:'Descarga un archivo .json con todo', backup.exportAll),
    act('Importar una copia','Añade o actualiza notas desde un archivo .json',backup.pick),
    act('Exportar esta nota (.md)','Como Markdown',()=>{ if(!S.current) return toast('Abre una nota primero.'); backup.exportNote(); }),
    act('Guardar esta nota como PDF','Abre el diálogo de impresión',()=>{ if(!S.current) return toast('Abre una nota primero.'); closePanel(false); backup.exportPdf(); }),
    el('p','note-local',backup.usageText())
  );
  list.append(box);
}

/* ---------- Gesto del panel: sigue al dedo y se asienta con la inercia del gesto ---------- */
/* Un solo controlador para abrir (desde el borde izquierdo) y cerrar (sobre el panel o el velo).
   El panel acompaña al dedo, y al soltar decide por posición y velocidad y se asienta desde donde está. */
const scrimEl=$('scrim');
const dr={mode:null,id:-1,x0:0,y0:0,xl:0,on:false,p:0,D:0,travel:1,pts:[],raf:0,busy:false,lastDrag:-1e9};
const drPos=p=>{ panel.style.transform=`translate3d(${(p-1)*dr.D}px,0,0)`; scrimEl.style.opacity=p; };
function drVel(){   /* px/ms sobre los últimos ~90 ms: la velocidad real del dedo, no la del último evento */
  const a=dr.pts, n=a.length; if(n<2) return 0;
  const l=a[n-1]; let f=a[0]; for(const q of a){ if(l.t-q.t<=90){ f=q; break; } }
  return l.t>f.t ? (l.x-f.x)/(l.t-f.t) : 0;
}
function drEnd(cancel){
  if(!dr.mode) return;
  const m=dr.mode, was=dr.on, v=cancel?0:drVel();
  cancelAnimationFrame(dr.raf); dr.raf=0; dr.mode=null; dr.on=false; dr.pts.length=0;
  if(!was) return;
  dr.lastDrag=performance.now();
  const p=dr.p, D=dr.D;
  let open;
  if(cancel) open = m==='close';                       /* gesto interrumpido: vuelve a donde estaba */
  else if(m==='open') open = v>.32 || (v>-.32 && p>.42);
  else open = !(v<-.28 || (v<.28 && p<.86));           /* cerrar: basta un empujón corto o un flick */
  const to=open?1:0, dist=Math.abs(to-p)*D;
  /* La curva arranca con la velocidad que llevaba el dedo: quieto, sale suave; en un flick, sigue a esa velocidad */
  const vt=Math.max(0, open ? v : -v);                                   /* px/ms hacia donde va a asentarse */
  const dur=calm.matches||dist<1 ? 0 : Math.round(Math.min(520,Math.max(180,dist/Math.max(vt*.7,.38))));
  const y1=dur?Math.min(.9,vt*dur/dist*.3):0;
  const opts={duration:dur,easing:`cubic-bezier(.3,${y1.toFixed(3)},.15,1)`,fill:'forwards'};
  dr.busy=true;
  const pa=panel.animate([{transform:`translate3d(${(p-1)*D}px,0,0)`},{transform:`translate3d(${(to-1)*D}px,0,0)`}],opts);
  const sa=scrimEl.animate([{opacity:p},{opacity:to}],opts);
  pa.onfinish=()=>{ pa.cancel(); sa.cancel(); panel.style.transform=''; panel.style.visibility=''; scrimEl.style.cssText=''; panel.classList.remove('dragging'); dr.busy=false; };
  /* el estado real cambia al soltar; la animación solo lo acompaña */
  if(m==='open' && open) openPanel(true);
  else if(m==='close' && !open) closePanel(true);
}
app.addEventListener('pointerdown', e => {
  if(dr.mode && e.pointerId!==dr.id){ drEnd(true); return; }   /* segundo dedo: es un pellizco, no un gesto */
  if(e.pointerType==='mouse' || !e.isPrimary || dr.busy || S.screen===welcome) return;
  if(app.classList.contains('panel-open')){
    if(!e.target.closest('#panel,#scrim')) return;
    dr.mode='close';
  }else{
    if(S.findOpen || dueOf().isOpen() || S.cmOpen) return;
    if(e.clientX<12 || e.clientX>150 || e.target.closest('#tool,#findBar,#toast,#duePill,#dp,.card')) return;   /* el borde exacto es del sistema */
    const g=getSelection(); if(inEditor() && g.rangeCount && !g.isCollapsed) return;
    dr.mode='open';
  }
  dr.id=e.pointerId; dr.x0=e.clientX; dr.y0=e.clientY; dr.on=false; dr.pts=[{t:e.timeStamp,x:e.clientX}];
});
app.addEventListener('pointermove', e => {
  if(!dr.mode || e.pointerId!==dr.id) return;
  const dx=e.clientX-dr.x0, dy=e.clientY-dr.y0, a=dr.pts; a.push({t:e.timeStamp,x:e.clientX}); if(a.length>8) a.shift();
  if(!dr.on){
    if(dx*dx+dy*dy<36) return;                                   /* 8 px de holgura antes de decidir */
    const ok = dr.mode==='open' ? (dx>0 && dx>=Math.abs(dy)*.9) : (dx<0 && -dx>=Math.abs(dy)*.9);
    if(!ok){ dr.mode=null; return; }                             /* vertical o en sentido contrario: no es de este gesto */
    dr.on=true; dr.xl=e.clientX; dr.D=panel.offsetWidth+60;      /* el panel espera 60 px fuera de la pantalla */
    panel.classList.add('dragging'); panel.style.visibility='visible';
    if(dr.mode==='open'){
      dr.p=0; dr.travel=Math.max(150,(dr.D-52-dr.xl)*.82);       /* el borde del panel queda más o menos bajo el dedo */
      scrimEl.style.cssText='visibility:visible;transition:none'; drawerPrepped=false;
      requestAnimationFrame(()=>requestAnimationFrame(prepList)); /* la lista se dibuja tras el primer cuadro, sin frenar el arranque */
    }else{ dr.p=1; dr.travel=dr.D; scrimEl.style.cssText='transition:none'; }
    try{ app.setPointerCapture(e.pointerId); }catch(_){}
  }
  const r=dr.mode==='open' ? (e.clientX-dr.xl)/dr.travel : 1+(e.clientX-dr.xl)/dr.travel;
  dr.p=Math.min(1,Math.max(0,r));
  if(!dr.raf) dr.raf=requestAnimationFrame(()=>{ dr.raf=0; if(dr.on) drPos(dr.p); });
});
app.addEventListener('pointerup', e => { if(e.pointerId===dr.id) drEnd(false); });
app.addEventListener('pointercancel', e => { if(e.pointerId===dr.id) drEnd(true); });
addEventListener('click', e => { if(performance.now()-dr.lastDrag<350){ e.stopPropagation(); e.preventDefault(); } }, true);   /* soltar tras arrastrar no debe «pulsar» lo de debajo */
return { openPanel, closePanel, drawList, remove, dr, drEnd };
}
