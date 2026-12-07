/* Recepción desde la nube: aplica a los datos locales lo que llega de otros dispositivos.
   Las notas se sustituyen por sello; los tableros se fusionan tarjeta a tarjeta (core/merge.js).
   Lo que depende del resto de la app se recibe en `d`. */
import { S } from '../../core/state.js';
import { clean, cleanCards, cleanGone, extras } from '../../core/sanitize.js';
import { mergeBoardCards, goneEq } from '../../core/merge.js';

export function createRemote(d){
const { vers, saveVers, sent, markPurged, sigOf, recSigs, editor, editorScreen, boardScreen, openBoard, openNote, alive, pnl, newDraft, refreshBoardCards, saveLocal, app, persist } = d;
function applyRemoteNotes(remote){
  const num=v=>Number.isFinite(v)?v:0, stamp=n=>Math.max(num(n.updated),num(n.deleted));
  const lim=Date.now()-30*864e5, bump=[];
  let changed=false;
  for(const x of remote){
    if(!x || typeof x.id!=='string') continue;
    const id=x.id.slice(0,40);
    if(x.purged){   /* «lápida»: otro dispositivo la eliminó para siempre */
      const i=S.data.notes.findIndex(n=>n.id===id);
      if(i>=0){ S.data.notes.splice(i,1); changed=true; try{ delete vers[id]; saveVers(); }catch(_){} }
      sent.delete(id);
      continue;
    }
    if(typeof x.html!=='string') continue;
    const mine=S.data.notes.find(n=>n.id===id);
    if(!mine && num(x.deleted) && num(x.deleted)<lim){ markPurged(id); continue; }   /* papelera vencida */
    const inc={...extras(x,'id title html created updated deleted pinned due dueT kind cards gone purged'.split(' ')), id, title:String(x.title||'Sin título').slice(0,140), html:clean(x.html), created:num(x.created)||Date.now(), updated:num(x.updated)||Date.now(), deleted:num(x.deleted)||null, pinned:!!x.pinned, due:num(x.due)||null, dueT:!!x.dueT, kind:x.kind==='board'?'board':undefined, cards:x.kind==='board'?cleanCards(x.cards):undefined, gone:x.kind==='board'?cleanGone(x.gone):undefined};
    if(!mine){ S.data.notes.push(inc); sent.set(id,sigOf(inc)); recSigs(inc); changed=true; }
    else if(mine.kind==='board' && inc.kind==='board' || stamp(inc)>stamp(mine)){
      let m=null, newer=stamp(inc)>stamp(mine);
      if(mine.kind==='board' && inc.kind==='board'){
        m=mergeBoardCards(mine.cards||[],mine.gone,inc.cards||[],inc.gone);
        const mc=mine.cards||[], ch=m.cards.length!==mc.length || m.cards.some((c,i)=>c!==mc[i]) || !goneEq(m.gone,mine.gone);
        if(!newer && !ch) continue;                         /* nada nuevo (p. ej. el eco de mi propio envío) */
        const base=newer?inc:{...mine}; Object.assign(inc,base,{cards:m.cards,gone:m.gone});
        if(m.localOnly) bump.push(mine);                    /* lo mío que la nube no tenía vuelve a subirse */
      }
      /* ¿se está editando una tarjeta de este tablero? Las tarjetas se reemplazan por objetos nuevos */
      const editing=(mine.cards && S.current && S.current.kind==='card' && mine.cards.includes(S.current))?S.current:null;
      if(editing && document.activeElement===editor) editing.html=editor.innerHTML;
      const oldCards=mine.cards?[...mine.cards]:[]; let rebuilt=false;
      Object.assign(mine,inc); recSigs(mine); sent.set(id,sigOf(mine)); changed=true;
      if(editing){
        const nc=mine.cards?.find(c=>c.id===editing.id);
        if(!nc){ S.current=null; if(S.screen===editorScreen){ openBoard(mine); rebuilt=true; } }
        else if(document.activeElement===editor){ nc.html=editing.html; S.current=nc; mine.updated=Date.now(); bump.push(mine); }   /* gana lo que estás escribiendo */
        else { S.current=nc; if(S.screen===editorScreen) openNote(nc); }
      }else{
        if(mine.deleted && mine===S.current){   /* la borraron en otro dispositivo mientras estaba abierta */
          const o=alive().find(n=>n.kind!=='board');
          if(S.screen===editorScreen){ if(o) openNote(o); else { S.current=null; S.data.last=null; pnl.closePanel(false); newDraft(); } }
          else S.current=null;
        }else if(mine===S.current && S.screen===editorScreen && document.activeElement!==editor) openNote(mine);
        if(mine===S.board && S.screen===boardScreen){ refreshBoardCards(oldCards); rebuilt=true; }
      }
      if(!rebuilt && mine===S.board && mine.kind==='board') refreshBoardCards(oldCards);   /* también con la hoja de una tarjeta abierta */
    }
  }
  if(changed){
    saveLocal();
    if(app.classList.contains('panel-open') && !S.inSet && !S.hist) pnl.drawList();
  }
  for(const m of bump) persist(m);
}

return { applyRemoteNotes };
}
