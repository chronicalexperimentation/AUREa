/* Háptica muy suave: solo en pantallas táctiles y sin movimiento reducido. */
const coarse = matchMedia('(pointer:coarse)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const buzz = ms => { try{ if(coarse.matches && !calm.matches) navigator.vibrate?.(ms); }catch(_){} };
