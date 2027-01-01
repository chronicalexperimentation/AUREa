/* Crear elementos sin repetir código. */
export function el(tag,cls,text){ const x=document.createElement(tag); if(cls) x.className=cls; if(text!=null) x.textContent=text; if(tag==='button') x.type='button'; return x; }
