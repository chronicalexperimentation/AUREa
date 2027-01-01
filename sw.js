/* AUREa — service worker (provisional, recreado desde index.html).
   Cachea la cáscara (index.html, manifest, iconos) para abrir sin conexión.
   Las peticiones a otros orígenes (Firebase, fuentes, diccionarios) NO se tocan:
   Firestore gestiona su propia caché y los terceros se vendorizarán en la Fase 0/1. */
const VERSION = 'aurea-shell-v15';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'ui/estilos.css', 'ui/toast.js', 'ui/haptics.js', 'ui/theme.js', 'apps/stylus/main.js', 'apps/stylus/board.js', 'apps/stylus/remote.js', 'apps/stylus/editor.js', 'apps/stylus/format.js', 'apps/stylus/context.js', 'apps/stylus/speller.js', 'apps/stylus/backup.js', 'apps/stylus/due.js', 'apps/stylus/panel.js', 'apps/stylus/types.js', 'apps/stylus/icons.js', 'core/sanitize.js', 'core/state.js', 'core/merge.js', 'core/storage.js', 'core/sync.js', 'core/cloud.js', 'core/versions.js', 'core/format.js', 'core/images.js', 'core/types.js', 'core/links.js', 'core/search.js', 'core/text.js', 'ui/dom.js', 'ui/motion.js', 'ui/layer.js', 'ui/menu.js', 'ui/controls.js', 'ui/due.js', 'ui/datepicker.js', 'ui/tokens.css', 'ui/kit.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Red primero para la navegación (así las actualizaciones llegan); caché si no hay conexión. */
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok) { const copia = res.clone(); caches.open(VERSION).then(c => c.put(r, copia)); }
      return res;
    }).catch(() => caches.match(r).then(h => h || (r.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
