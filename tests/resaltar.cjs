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


const hx=()=>p.evaluate(()=>document.querySelector('#editor').innerHTML);
const selTxt=()=>p.evaluate(()=>getSelection().toString());
const tool=async c=>{ await p.waitForSelector('#tool.show',{timeout:4000}); await p.click(`#tool [data-cmd="${c}"]:visible`); await p.waitForTimeout(250); };
await T('uno dos tres cuatro'); await p.dblclick('#editor p',{position:{x:12,y:10}}); await p.waitForTimeout(700);
await tool('selmore'); await tool('hlpal'); await tool('hl3');
ok(/<mark data-h="3">uno<\/mark>/.test(await hx()),'resaltar con el color 3');
ok((await selTxt()).trim()==='uno','la selección se mantiene tras resaltar');
await p.waitForTimeout(500); await tool('selmore'); await tool('hlpal'); await tool('hl3'); ok(!/<mark/.test(await hx()),'el mismo color otra vez lo quita');
await tool('selmore'); await tool('hlpal'); await tool('hl5');
ok(/<mark data-h="5">uno<\/mark>/.test(await hx()),'resaltar con el color 5');
await p.waitForTimeout(500); await tool('selmore');
ok(await p.evaluate(()=>document.querySelector('#tool [data-cmd="hlpal"]').style.getPropertyValue('--hc'))==='var(--h5)','la punta del resaltador muestra el último color');
await p.evaluate(()=>{ const t=document.querySelector('#editor p'); });
const pick=(w)=>p.evaluate(w=>{ const tw=document.createTreeWalker(document.querySelector('#editor'),NodeFilter.SHOW_TEXT); for(let t;(t=tw.nextNode());){ const i=t.data.indexOf(w); if(i>=0){ const r=document.createRange(); r.setStart(t,i); r.setEnd(t,i+w.length); getSelection().removeAllRanges(); getSelection().addRange(r); return; } } },w);
await pick('dos'); await p.waitForTimeout(700); await tool('selmore'); await tool('hlpal');
ok(await p.evaluate(()=>document.querySelector('#tool [data-cmd="hl5"]').getAttribute('aria-pressed'))==='true','la paleta marca el último color');
await tool('hl5');
ok(/<mark data-h="5">uno<\/mark> <mark data-h="5">dos<\/mark> tres/.test(await hx()),'resaltar otra palabra con el mismo color');
await pick('tres cuatro'); await p.evaluate(()=>{ const e=document.querySelector('#editor p'); const r=getSelection().getRangeAt(0); const b=document.createElement('b'); }); await p.waitForTimeout(600); await tool('selmore'); await tool('hlpal'); await tool('hl1');
ok(/dos<\/mark> <mark data-h="1">tres cuatro<\/mark>/.test(await hx()),'resaltar varias palabras seguidas');
// selección parcial dentro de una marca con otro color
await p.evaluate(()=>{ document.querySelector('#editor').innerHTML='<p><mark data-h="5">unodostres</mark> cuatro</p>'; const m=document.querySelector('#editor mark'); const r=document.createRange(); r.setStart(m.firstChild,3); r.setEnd(m.firstChild,6); getSelection().removeAllRanges(); getSelection().addRange(r); });
await p.waitForTimeout(700); await tool('selmore'); await tool('hlpal'); await tool('hl2');
ok(/<mark data-h="5">uno<\/mark><mark data-h="2">dos<\/mark><mark data-h="5">tres<\/mark>/.test(await hx()),'cambiar el color de un trozo parte la marca en tres');
await p.waitForTimeout(500); await tool('selmore'); await tool('hlpal'); await tool('hl0'); ok(/<mark data-h="5">uno<\/mark>dos<mark data-h="5">tres<\/mark>/.test(await hx()),'Quitar solo afecta a lo seleccionado');
await p.evaluate(()=>window.__aureaTest.whenSaved());
ok(await p.evaluate(()=>window.__aureaTest.getData().notes.some(n=>/<mark data-h="5">uno<\/mark>dos<mark data-h="5">tres/.test(n.html))),'el resaltado queda guardado en la nota');
// el filtro
await p.evaluate(()=>{ const t=window.__aureaTest, n=t.getData().notes[0]; t.applyRemoteNotes([{id:'rm',title:'R',html:'<p><mark data-h="9">a</mark><mark data-h="2" style="x" onclick="1">b</mark></p>',created:1,updated:Date.now()+9e3}]); });
await p.waitForTimeout(400);
const rm=await p.evaluate(()=>window.__aureaTest.getData().notes.find(n=>n.id==='rm').html);
ok(rm==='<p>a<mark data-h="2">b</mark></p>','el filtro solo deja marcas con color de 1 a 8 y sin otros atributos');
// colores en los tres modos
await p.evaluate(()=>{ document.querySelector('#editor').innerHTML=[1,2,3,4,5,6,7,8].map(i=>`<p><mark data-h="${i}">${['Papel','Arena','Terracota','Rosa','Salvia','Menta','Cielo','Lavanda'][i-1]}</mark> texto normal</p>`).join(''); getSelection().removeAllRanges(); document.activeElement.blur(); });
for(const th of ['light','dark','vela']){ await p.evaluate(t=>document.documentElement.dataset.theme=t,th); await p.waitForTimeout(200); await p.locator('#editor').screenshot({path:`/tmp/hl-${th}.png`}); }
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); await b.close(); srv.close(); process.exit(fails?1:0);
})();
