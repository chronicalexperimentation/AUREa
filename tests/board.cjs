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
const data=()=>p.evaluate(()=>window.__aureaTest.getData());
const cards=async()=>(await data()).notes.find(n=>n.kind==='board')?.cards||[];
await p.waitForSelector('#start.in'); await p.click('#start'); await p.waitForTimeout(300);
await p.click('#kind button[data-k="board"]'); await p.fill('#titleInput','Prueba tableros'); await p.keyboard.press('Enter');
await p.waitForSelector('#boardScreen.active');
// 1) dos tarjetas
for(let i=0;i<2;i++){ await p.click('#bAdd'); await p.click('text=Tarjeta vacía'); await p.waitForTimeout(400); await p.keyboard.press('Escape').catch(()=>{}); await p.waitForTimeout(300); }
await p.waitForSelector('#boardScreen.active');
let cs=await cards(); ok(cs.length===2,'dos tarjetas creadas (hay '+cs.length+')');
// 2) arrastrar la primera por su cabecera
const first=cs[0], head=p.locator(`.card[data-id="${first.id}"] .c-head`); const bb=await head.boundingBox();
await p.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2); await p.mouse.down(); await p.mouse.move(bb.x+bb.width/2+140,bb.y+bb.height/2+90,{steps:8}); await p.mouse.up(); await p.waitForTimeout(300);
await p.evaluate(()=>window.__aureaTest.whenSaved()); cs=await cards(); const mv=cs.find(c=>c.id===first.id);
ok(Math.abs(mv.x-first.x)>40||Math.abs(mv.y-first.y)>40,`arrastrar mueve la tarjeta (${first.x},${first.y}) → (${mv.x},${mv.y})`);
ok(mv.updated>first.updated,'mover sella la tarjeta con fecha nueva');
// 3) abrir la hoja de edición, escribir y volver
await p.focus(`.card[data-id="${first.id}"]`); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
ok(await p.evaluate(()=>document.querySelector('#editorScreen').classList.contains('active')),'Enter abre la hoja de edición de la tarjeta');
await p.click('#editor'); await p.keyboard.type('hola tablero'); await p.waitForTimeout(300);
await p.keyboard.press('Escape'); await p.waitForTimeout(900);
ok(await p.evaluate(()=>document.querySelector('#boardScreen').classList.contains('active')),'Esc vuelve al tablero');
await p.evaluate(()=>window.__aureaTest.whenSaved()); cs=await cards();
ok(cs.find(c=>c.id===first.id).html.includes('hola tablero'),'el texto escrito quedó en la tarjeta');
// 4) la tarjeta recién editada queda seleccionada: Supr la borra y deja lápida
ok(await p.evaluate(()=>document.querySelectorAll('#bCanvas .card.sel').length)===1,'al volver de la hoja, la tarjeta editada queda seleccionada');
await p.keyboard.press('Delete'); await p.waitForTimeout(400);
await p.evaluate(()=>window.__aureaTest.whenSaved()); let after=await data(); const brd=after.notes.find(n=>n.kind==='board');
ok(brd.cards.length===1&&!brd.cards.some(c=>c.id===first.id),'Supr borra la tarjeta seleccionada (quedan '+brd.cards.length+')'); ok(brd.gone&&brd.gone[first.id],'la tarjeta borrada deja lápida');
// 5) zoom con Ctrl+rueda
const before=await p.textContent('#bPct'); const vb=await p.locator('#bView').boundingBox();
await p.mouse.move(vb.x+vb.width/2,vb.y+vb.height/2); await p.evaluate(({x,y})=>document.querySelector('#bView').dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-400,clientX:x,clientY:y,bubbles:true,cancelable:true})),{x:vb.x+vb.width/2,y:vb.y+vb.height/2}); await p.waitForTimeout(700);
const afterZ=await p.textContent('#bPct'); ok(before!==afterZ,`Ctrl+rueda cambia el zoom (${before} → ${afterZ})`);
// 6) llega de la nube un tablero con una tarjeta nueva mientras está abierto
const n0=await p.locator('#bCanvas .card').count();
await p.evaluate(()=>{ const t=window.__aureaTest, bd=JSON.parse(JSON.stringify(t.getData().notes.find(n=>n.kind==='board'))); bd.cards.push({id:'remota1',kind:'card',html:'<p>de la nube</p>',updated:Date.now()+5000,x:40,y:300,w:240,h:160,c:0,shape:'plain'}); bd.updated=Date.now()+5000; t.applyRemoteNotes([bd]); });
await p.waitForTimeout(500); const n1=await p.locator('#bCanvas .card').count();
ok(n1===n0+1,`la tarjeta que llega de la nube aparece sin recargar (${n0} → ${n1})`);
// 7) marcar una casilla desde fuera, sin abrir el editor
await p.evaluate(()=>{ const t=window.__aureaTest, bd=JSON.parse(JSON.stringify(t.getData().notes.find(n=>n.kind==='board'))); bd.cards.push({id:'chk1',kind:'card',html:'<ul data-type="check"><li>uno</li><li>dos</li></ul>',updated:Date.now()+9000,x:40,y:520,w:240,h:160,c:0,shape:'plain'}); bd.updated=Date.now()+9000; t.applyRemoteNotes([bd]); });
await p.waitForTimeout(600);
await p.locator('#bCanvas .card .c-body li').nth(1).scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await p.evaluate(()=>{ const v=document.querySelector('#bView'); v.scrollLeft=Math.max(0,v.scrollLeft-200); }); await p.waitForTimeout(200);
const lb=await p.locator('#bCanvas .card .c-body li').nth(1).boundingBox();
await p.mouse.click(lb.x-6,lb.y+lb.height/2); await p.waitForTimeout(500);
ok(!(await p.evaluate(()=>document.querySelector('#editorScreen').classList.contains('active'))),'tocar la casilla no abre el editor');
await p.evaluate(()=>window.__aureaTest.whenSaved()); const chk=(await cards()).find(c=>c.id==='chk1'); ok(/data-done="true"/.test(chk.html) && (chk.html.match(/data-done/g)||[]).length===1 && /<li data-done="true">dos/.test(chk.html),'la casilla marcada queda guardada, y solo esa');
await p.mouse.click(lb.x-6,lb.y+lb.height/2); await p.waitForTimeout(400); await p.evaluate(()=>window.__aureaTest.whenSaved());
ok(!/data-done/.test((await cards()).find(c=>c.id==='chk1').html),'tocarla otra vez la desmarca');
await p.mouse.click(lb.x+30,lb.y+lb.height/2); await p.waitForTimeout(500);
ok(await p.evaluate(()=>document.querySelector('#editorScreen').classList.contains('active')),'tocar el texto de la tarjeta sí abre el editor');
ok(errs.length===0,'sin errores de página/consola'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
await b.close(); srv.close();
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
