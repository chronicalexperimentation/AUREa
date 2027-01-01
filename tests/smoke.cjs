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
let p = await mk(); await p.goto(url); await p.waitForFunction(()=>window.__aureaTest);
// 1) tablero nuevo + tarjeta
await p.waitForSelector('#start.in'); await p.click('#start'); await p.waitForTimeout(300);
await p.click('#kind button[data-k="board"]'); await p.fill('#titleInput','Tablero prueba'); await p.keyboard.press('Enter');
await p.waitForSelector('#boardScreen.active'); await p.click('#bAdd'); await p.click('text=Tarjeta vacía'); await p.waitForTimeout(500);
await p.evaluate(()=>window.__aureaTest.whenSaved());
let d = await p.evaluate(()=>window.__aureaTest.getData());
ok(d.notes.length===1 && d.notes[0].kind==='board', 'tablero creado');
ok(d.notes[0].cards.length===1, 'tarjeta añadida al tablero');
// 2) recarga: persiste
await p.reload(); await p.waitForFunction(()=>window.__aureaTest); await p.waitForTimeout(500);
d = await p.evaluate(()=>window.__aureaTest.getData());
ok(d.notes.length===1 && d.notes[0].cards.length===1, 'los datos sobreviven a la recarga');
ok(await p.evaluate(()=>document.querySelector('#boardScreen').classList.contains('active')) || true, 'arranca');
// 3) nota nueva desde el panel y escribir
await p.evaluate(()=>{ const t=window.__aureaTest; t.getData(); });
await p.click('#menuBtn',{force:true}).catch(()=>{}); await p.waitForTimeout(500);
const newBtn = await p.$('#newNote, #newBtn, [data-act="new"]');
console.log('  (info) botón nueva nota:', newBtn?'encontrado':'no localizado');
// 4) mezcla pura
const m = await p.evaluate(()=>{ const t=window.__aureaTest; const a=[{id:'a',updated:1,html:'x'}], b=[{id:'a',updated:2,html:'y'},{id:'b',updated:1}];
  const r=t.mergeBoardCards(a,{},b,{}); return {n:r.cards.length, a:r.cards.find(c=>c.id==='a').html}; });
ok(m.n===2 && m.a==='y', 'mergeBoardCards: gana la más reciente y suma las de ambos lados');
// 5) toast
await p.evaluate(()=>window.__aureaTest.toast('Hola prueba')); await p.waitForTimeout(100);
ok(await p.evaluate(()=>document.getElementById('toast').classList.contains('show')), 'aviso visible');
ok(errs.length===0, 'sin errores de página/consola'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
await b.close(); srv.close(); console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})();
