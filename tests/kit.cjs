// Kit de interfaz: cada pieza funciona fuera de Stylus. Uso: node tests/kit.cjs .
const { chromium } = require('playwright');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const root = path.resolve(process.argv[2]);
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv = http.createServer((q,r)=>{ let p=decodeURIComponent(q.url.split('?')[0]); if(p.endsWith('/')) p+='index.html'; const f=path.join(root,p);
  fs.readFile(f,(e,b)=>{ if(e){ r.writeHead(404); r.end(); } else { r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); r.end(b); } }); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`;
let fails=0; const ok=(c,m)=>{ console.log((c?'  ok  ':' FALLA ')+m); if(!c) fails++; };
(async()=>{
const b = await chromium.launch();
const ctx = await b.newContext({ reducedMotion:'reduce', viewport:{width:900,height:800} });
const errs=[]; const mk=async()=>{ const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(m.type()==='error' && !/Failed to load resource|ERR_|gstatic|googleapis|jsdelivr|esm\.sh/.test(m.text())) errs.push(m.text()); }); return p; };
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r=>{ const u=r.request().url();
  if(/gstatic\.com\/firebasejs/.test(u)){ const n=['initializeApp','getAuth','GoogleAuthProvider','signInWithPopup','signInWithRedirect','getRedirectResult','signOut','onAuthStateChanged','getFirestore','initializeFirestore','persistentLocalCache','persistentMultipleTabManager','collection','doc','getDoc','setDoc','onSnapshot'];
    return r.fulfill({contentType:'text/javascript',body:n.map(x=>`export const ${x}=()=>({then(){},catch(){}});`).join('\n')}); }
  r.abort(); });
const p=await mk(); await p.goto(url+'ui/demo.html'); await p.waitForSelector('#ajustes .sw');
const txt=()=>p.textContent('#toastText'), bg=()=>p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
const claro=await bg(); await p.click('#modo >> text=Vela'); ok(await bg()==='#0d0803' && claro==='#fbf7ef','el modo cambia los colores');
ok((await p.$$eval('.due',x=>x.map(e=>e.className.slice(-2)).join()))==='dr,dr,dy,dg,dn','los colores de urgencia siguen las reglas comunes');
await p.click('#menu'); ok(await p.locator('.nmenu [role=menuitem]').count()===3,'el menú se abre');
await p.waitForTimeout(100); await p.mouse.click(5,5); await p.waitForTimeout(50); ok(!(await p.$('.nmenu')),'tocar fuera lo cierra');
await p.click('#menu'); await p.click('.nmenu >> text=Duplicar'); ok(await txt()==='Duplicado.' && !(await p.$('.nmenu')),'elegir ejecuta la acción y cierra');
await p.click('#fecha'); await p.click('.dp-ok'); ok(await p.isVisible('.dp-box'),'sin día elegido el selector no se cierra');
await p.click('.dp-grid button.today'); await p.click('.tadd'); await p.click('.dp-ok'); await p.waitForTimeout(500); ok(!(await p.evaluate(()=>document.querySelector('#dp').classList.contains('show'))),'elegir día y hora cierra el selector');
await p.click('#fecha'); await p.keyboard.press('Escape'); await p.waitForTimeout(100); ok(!(await p.evaluate(()=>document.querySelector('#dp').classList.contains('show'))),'Esc cierra el selector');
await p.click('#ajustes .sw[role=switch]'); ok(await p.getAttribute('#ajustes .sw[role=switch]','aria-checked')==='false','el interruptor cambia');
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
await b.close(); srv.close(); console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
