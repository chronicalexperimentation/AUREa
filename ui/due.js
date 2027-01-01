/* Urgencia de una fecha límite: las mismas reglas y colores en toda la suite (docs/contrato-datos.md, sección 4). */
import { el } from './dom.js';

export const dayOf=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
export const daysTo=t=>Math.round((dayOf(new Date(t))-dayOf(new Date()))/864e5);
export const ICON_CLOCK='<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/><path d="M10 6.6V10l2.4 1.7"/></svg>';
/* dr rojo: ≤ 2 días o vencida · dy amarillo: de 3 a 6 · dg verde: 7 o más · dn gris: hecha */
export const urgency=(due,done)=>{ const d=daysTo(due); return done?'dn':d<=2?'dr':d<=6?'dy':'dg'; };
export function dueBadge(o,done){
  const d=daysTo(o.due), b=el('span','due '+urgency(o.due,done)); b.innerHTML=ICON_CLOCK; b.append(d<0?'−'+(-d):String(d));
  b.title='Vence '+new Date(o.due).toLocaleString('es-CO',{weekday:'short',day:'numeric',month:'short',...(o.dueT?{hour:'numeric',minute:'2-digit'}:{})});
  return b;
}
