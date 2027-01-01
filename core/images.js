/* Imágenes fuera de las notas en la nube (docs/contrato-datos.md, sección 10).
   En el dispositivo la imagen sigue dentro de la nota; en la nube va en su propio documento, con su huella como nombre.
   En su lugar viaja una marca: un GIF transparente válido que lleva la huella detrás de «#aurea:».
   Como es una imagen normal, una versión antigua de la app la conserva sin entenderla. Funciones sin estado. */
const MARK='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7#aurea:';
export const MIN_IMG=4000;                     /* por debajo no compensa separarla */
export const refTo=hash=>MARK+hash;
export const hashIn=src=>{ const m=/#aurea:([0-9a-f]{64})$/.exec(String(src||'').slice(-80)); return m?m[1]:null; };
export const isImg=u=>typeof u==='string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(u);

const SRC=/(<img\b[^>]*?\ssrc=")([^"]*)(")/gi;
const inHtml=(h,f)=>h && h.includes('<img') ? h.replace(SRC,(_,a,u,z)=>a+f(u)+z) : h;
/* Copia de una nota o tablero con cada imagen cambiada por f(src). Si nada cambia devuelve el mismo objeto */
export function mapImages(n,f){
  const html=inHtml(n.html,f); let cards=n.cards;
  if(Array.isArray(cards)){ let ch=false; const cs=cards.map(c=>{ const m=mapCard(c,f); if(m!==c) ch=true; return m; }); if(ch) cards=cs; }
  return html===n.html && cards===n.cards ? n : {...n,html,...(cards?{cards}:{})};
}
export function mapCard(c,f){
  const html=inHtml(c.html,f), img=c.img?f(c.img):c.img;
  return html===c.html && img===c.img ? c : {...c,html,img};
}
export function imagesOf(n){ const out=new Set(); mapImages(n,u=>{ out.add(u); return u; }); return out; }
/* Huellas cuya imagen todavía no está en el dispositivo */
export function missingIn(notes){ const out=new Set(); for(const n of notes) for(const u of imagesOf(n)){ const h=hashIn(u); if(h) out.add(h); } return out; }
export async function hashOf(url){
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
