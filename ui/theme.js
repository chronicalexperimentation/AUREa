/* Tema y ajustes de la persona. Los comparten todas las apps de la suite (misma clave en localStorage). */
const SKEY='aurea.settings.v1', SIZES=[16,18,20,23];
export const st={theme:'auto',font:'aurea',size:1,focus:false,tw:false,ink:true,start:'last',lastBackup:0,count:false,spell:true};
try{ Object.assign(st,JSON.parse(localStorage.getItem(SKEY))||{}); }catch(e){}
export const saveSt=()=>{ try{ localStorage.setItem(SKEY,JSON.stringify(st)); }catch(e){} };
const metas=[...document.querySelectorAll('meta[name="theme-color"]')], metaMedia=metas.map(m=>m.media);
/* Aplica tema, tipografía, tamaño y color de la barra del navegador */
export function applyTheme(){
  const r=document.documentElement;
  if(st.theme==='auto') delete r.dataset.theme; else r.dataset.theme=st.theme;
  r.dataset.font=st.font;
  r.style.setProperty('--fs',(SIZES[st.size]||18)+'px');
  const TC={light:'#fbf7ef',dark:'#130f0a',vela:'#0d0803'};
  metas.forEach((m,i)=>{ if(st.theme==='auto'){ m.media=metaMedia[i]; m.content=i?'#130f0a':'#fbf7ef'; } else { m.media='all'; m.content=TC[st.theme]; } });
}
