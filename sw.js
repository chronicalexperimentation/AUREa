/* AUREa sin conexión */
const CACHE='aurea-v13-lectura-limpia';
const SHELL=['./','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable.png'];
const FONTS='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Literata:ital,opsz,wght@0,7..72,300..700;1,7..72,300..700&family=EB+Garamond:ital,wght@0,400..700;1,400..700&display=swap';
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const c=await caches.open(CACHE);
  await c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})));
  try{ /* las fuentes son opcionales: si fallan, la app se instala igual */
    const r=await fetch(FONTS); if(r.ok){
      const css=await r.clone().text(); await c.put(FONTS,r);
      await Promise.allSettled((css.match(/https:\/\/fonts\.gstatic\.com[^)]+/g)||[]).map(u=>c.add(u)));
    }
  }catch(_){}
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys()) if(k.startsWith('aurea-')&&k!==CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const req=e.request, url=new URL(req.url);
  const font=/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if(req.method!=='GET' || (url.origin!==location.origin && !font)) return;
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    const hit=await c.match(req.mode==='navigate'?'./':req,{ignoreVary:true});
    if(hit) return hit;
    const res=await fetch(req);
    if(res.ok||res.type==='opaque') c.put(req,res.clone());
    return res;
  })());
});
