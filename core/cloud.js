/* Punto de encuentro entre la app y la sincronización. No importa nada, así la app abre aunque Firebase no cargue. */
export let cloud = null;                 /* lo rellena core/sync.js; null mientras no haya nube */
export const setCloud = c => { cloud = c; };
export const hooks = { onSync: null, onAuthUi: null, onImages: null, getNotes: () => [] };   /* los pone la app */
export let appReady;
export const ready = new Promise(r => { appReady = r; });
