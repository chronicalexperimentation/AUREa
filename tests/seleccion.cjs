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
const ctx = await b.newContext({ reducedMotion:'reduce', viewport:{width:360,height:740} });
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

await ctx.grantPermissions(['clipboard-read','clipboard-write']).catch(()=>{});
const selTxt=()=>p.evaluate(()=>getSelection().toString());
const tool=async c=>{ await p.waitForSelector('#tool.show',{timeout:4000}); await p.click(`#tool [data-cmd="${c}"]:visible`); await p.waitForTimeout(250); };
await T('Hola mundo. Segunda frase aquí.'); await p.keyboard.press('Enter'); await T('Otro párrafo.');
await p.dblclick('#editor p:first-child',{position:{x:12,y:10}}); await p.waitForTimeout(700);
ok((await selTxt()).trim().length>0,'doble clic selecciona una palabra');
const wd=await p.evaluate(()=>{ const g=document.querySelector('#tool .group[data-g="format"]'); return [g.offsetWidth,document.querySelector('#page').clientWidth]; });
ok(wd[0]<=wd[1]-24,`la barra cabe en 360 px (${wd[0]} de ${wd[1]})`);
await tool('copy'); const clip=await p.evaluate(()=>navigator.clipboard.readText()); ok(clip.trim().length>0&&clip.trim()===(await selTxt()).trim(),'Copiar deja la selección en el portapapeles');
await tool('selmore'); await tool('expand'); ok((await selTxt()).includes('Hola mundo.')&&!(await selTxt()).includes('Segunda'),'Ampliar: palabra → frase');
await tool('selmore'); await tool('expand'); ok((await selTxt()).includes('Segunda frase'),'Ampliar: frase → párrafo');
await tool('selmore'); await tool('expand'); ok((await selTxt()).includes('Otro párrafo'),'Ampliar: párrafo → toda la nota');
await tool('selmore'); await tool('selless'); await tool('cut'); ok(!(await p.evaluate(()=>document.querySelector('#editor').innerText)).includes('Hola'),'Cortar borra la selección');
await p.evaluate(()=>navigator.clipboard.writeText('PEGADO'));
await p.click('#editor p:last-child'); await p.keyboard.press('End'); await p.waitForTimeout(1000);
await p.click('#editor',{button:'right'}); await p.waitForTimeout(300);
await p.click('[data-cmd="paste"]:visible'); await p.waitForTimeout(400);
ok((await p.evaluate(()=>document.querySelector('#editor').innerText)).includes('PEGADO'),'Pegar desde el menú inserta el texto del portapapeles');

await p.click('#editor'); await T('Palabra suelta'); await p.waitForTimeout(300);
// pulsación larga táctil (simulada)
const press=async sel=>{ await p.evaluate(s=>{ const el=document.querySelector(s), r=el.getBoundingClientRect(); window.__pt=[r.left+Math.min(20,r.width/2), r.top+r.height/2];
  const ev=(t)=>new PointerEvent(t,{pointerType:'touch',isPrimary:true,bubbles:true,clientX:window.__pt[0],clientY:window.__pt[1]}); el.dispatchEvent(ev('pointerdown')); window.__up=()=>dispatchEvent(ev('pointerup')); },sel);
  await p.waitForTimeout(800); const open=await p.locator('[data-cmd="selAll"]:visible').count(); await p.evaluate(()=>window.__up()); return open; };
await p.evaluate(()=>{ document.querySelector('#editor').focus(); });
ok(await press('#editor p:last-child')===0,'táctil: pulsación larga sobre una palabra NO abre el menú contextual');
await p.keyboard.press('Escape');
await p.keyboard.press('Enter'); await p.waitForTimeout(300);
ok(await press('#editor p:last-child')>0,'táctil: pulsación larga en un espacio sin palabra SÍ abre el menú');

// móvil: el navegador cancela el gesto (pointercancel) al empezar una selección por pulsación larga
await p.evaluate(()=>{ document.querySelector('#editor').innerHTML='<p>Palabra suelta aquí</p>'; });
await p.click('#editor p',{position:{x:5,y:5}}); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
await p.evaluate(()=>{ const t=document.querySelector('#editor p'); t.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch',isPrimary:true,bubbles:true,clientX:20,clientY:20})); });
await p.waitForTimeout(150);
await p.evaluate(()=>{ const n=document.querySelector('#editor p').firstChild, r=document.createRange(); r.setStart(n,0); r.setEnd(n,7); const g=getSelection(); g.removeAllRanges(); g.addRange(r); });
await p.waitForTimeout(700);
await p.evaluate(()=>dispatchEvent(new PointerEvent('pointercancel',{pointerType:'touch',isPrimary:true,bubbles:true})));
await p.waitForTimeout(900);
ok(await p.evaluate(()=>document.querySelector('#tool').classList.contains('show') && document.querySelector('#tool').className.includes('format')),'táctil: la barra sale aunque el navegador cancele el gesto al seleccionar');
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); await b.close(); srv.close(); process.exit(fails?1:0);
})();
