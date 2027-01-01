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
// 1) escribir y dividir en párrafos
await T('Hola mundo'); await p.keyboard.press('Enter'); await T('segunda línea'); await p.waitForTimeout(150);
ok(await cnt('p')>=2 && (await html()).includes('Hola mundo') && (await html()).includes('segunda línea'),'escribir e Intro crea párrafos');
// 2) atajos tipo Markdown
await p.keyboard.press('Enter'); await T('- elemento'); ok(await cnt('ul li')===1,'«- » crea una lista con viñetas');
await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); ok(await cnt('ul li')===1,'Intro en un elemento vacío sale de la lista');
await T('1. uno'); ok(await cnt('ol li')===1,'«1. » crea una lista numerada');
await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await T('[] tarea'); const nli=await cnt('li'); ok(nli>=3,'«[] » crea una casilla de tarea');
await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await T('# Título'); ok(await cnt('h2')===1,'«# » crea un encabezado');
// 3) negrita sobre selección
await p.keyboard.press('Enter'); await T('negrita'); await p.keyboard.press('Shift+Home'); await p.keyboard.press('Control+b'); await p.waitForTimeout(150);
ok(/<(b|strong)\b[^>]*>negrita/.test(await html()),'Ctrl+B pone negrita en la selección');
// 4) deshacer y rehacer
await p.keyboard.press('End'); await p.waitForTimeout(700); await T(' EXTRA'); await p.waitForTimeout(700);
ok((await html()).includes('EXTRA'),'texto añadido'); await p.keyboard.press('Control+z'); await p.waitForTimeout(200);
ok(!(await html()).includes('EXTRA'),'Ctrl+Z deshace'); await p.keyboard.press('Control+y'); await p.waitForTimeout(200); ok((await html()).includes('EXTRA'),'Ctrl+Y rehace');
// 5) pegar texto con varias líneas
const before=await cnt('p'); await p.keyboard.press('Enter');
await p.evaluate(()=>{ const dt=new DataTransfer(); dt.setData('text/plain','pegada uno\npegada dos\npegada tres'); document.querySelector('#editor').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true})); });
await p.waitForTimeout(250); const h=await html(); ok(h.includes('pegada uno')&&h.includes('pegada tres')&&await cnt('p')>=before+2,'pegar varias líneas crea un párrafo por línea');
// 6) buscar en la nota
await p.keyboard.press('Control+f'); await p.waitForTimeout(400); ok(await p.evaluate(()=>document.querySelector('#findBar').classList.contains('show')),'Ctrl+F abre la barra de búsqueda');
await p.fill('#findInput','pegada'); await p.waitForTimeout(400); ok(/3/.test(await p.textContent('#findCount')),'la búsqueda cuenta las 3 coincidencias ('+(await p.textContent('#findCount')).trim()+')');
await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok(!(await p.evaluate(()=>document.querySelector('#findBar').classList.contains('open')||document.querySelector('#findBar').classList.contains('show'))),'Esc cierra la búsqueda');
// 7) contador de palabras y guardado
ok(/\d/.test(await p.textContent('#wc')),'el contador de palabras muestra un número ('+(await p.textContent('#wc')).trim()+')');
await p.evaluate(()=>window.__aureaTest.whenSaved()); await p.waitForTimeout(900); await p.evaluate(()=>window.__aureaTest.whenSaved());
await p.reload(); await p.waitForFunction(()=>window.__aureaTest); await p.waitForTimeout(700);
const saved=await p.evaluate(()=>window.__aureaTest.getData().notes[0].html); ok(saved.includes('Hola mundo')&&saved.includes('pegada dos')&&/<h2/.test(saved),'lo escrito sobrevive a la recarga');
ok(errs.length===0,'sin errores de página/consola'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
await b.close(); srv.close(); console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
