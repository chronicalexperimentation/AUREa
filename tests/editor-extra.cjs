// Prueba de humo (sin red). Uso: node smoke.mjs <carpeta-del-proyecto>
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
await ctx.addInitScript(()=>{ if(!localStorage.getItem('aurea.settings.v1')) localStorage.setItem('aurea.settings.v1',JSON.stringify({count:true})); });
let p = await mk(); await p.goto(url); await p.waitForFunction(()=>window.__aureaTest);
const html=()=>p.evaluate(()=>document.querySelector('#editor').innerHTML);
const cnt=sel=>p.evaluate(s=>document.querySelectorAll('#editor '+s).length,sel);
await p.waitForSelector('#start.in'); await p.click('#start'); await p.waitForTimeout(300);
await p.fill('#titleInput','Prueba editor'); await p.keyboard.press('Enter'); await p.waitForSelector('#editorScreen.active'); await p.waitForTimeout(500);
await p.click('#editor'); const T=async s=>{ await p.keyboard.type(s,{delay:8}); };
const menu=async()=>{ await p.click('#editor p:last-child',{button:'right'}); await p.waitForTimeout(250); };
const cmd=async c=>{ await p.click(`[data-cmd="${c}"]:visible`); await p.waitForTimeout(250); };
await T('texto'); await p.keyboard.press('Enter');
await menu(); ok(await p.locator('[data-cmd="table"]:visible').count()===1,'clic derecho abre el menú contextual');
await cmd('table'); ok(await cnt('table')===1,'el menú inserta una tabla');
const f0=await cnt('tr'); await T('a'); await p.keyboard.press('Tab'); await T('b'); ok((await html()).includes('>b'),'Tab pasa de celda');
await p.click('#editor td',{button:'right'}); await p.waitForTimeout(250); await cmd('rowAdd'); ok(await cnt('tr')===f0+1,'añadir fila');
const [fc]=await Promise.all([p.waitForEvent('filechooser',{timeout:4000}).catch(()=>null), (async()=>{ await p.click('#editor p:last-child'); await menu(); await cmd('image'); })()]);
if(fc){ await fc.setFiles(path.join(root,'icon-192.png')); await p.waitForTimeout(800); }
ok(await cnt('img')===1,'insertar imagen');
await p.click('#readBtn'); await p.waitForTimeout(600); ok(await p.evaluate(()=>document.querySelector('#editor').getAttribute('contenteditable')==='false'||/read/.test(document.querySelector('#app').className)),'modo lectura');
await p.click('#readBtn'); await p.waitForTimeout(400);
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); await b.close(); srv.close(); process.exit(fails?1:0);
})();
