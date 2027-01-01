/* Capa que se cierra con el gesto «atrás» de Android (y con Esc, donde el navegador lo ofrece).
   native() dice si el navegador se ocupa de Esc; destroy() la retira sin llamar a `fn`. */
export function closeLayer(fn){
  let w=null;
  try{ if('CloseWatcher' in window){ w=new CloseWatcher(); w.onclose=()=>{ w=null; fn(); }; } }catch(e){}
  return { native:()=>!!w, destroy(){ if(w){ w.destroy(); w=null; } } };
}
