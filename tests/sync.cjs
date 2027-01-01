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
    const body=n.map(x=>`export const ${x}=()=>({then(){},catch(){}});`).filter(l=>!/ (onAuthStateChanged|onSnapshot|setDoc|doc|getRedirectResult)=/.test(l)).join('\n')+`
export const getRedirectResult=()=>Promise.resolve();
export const onAuthStateChanged=(a,cb)=>setTimeout(()=>cb({uid:'u1',email:'a@b.c',displayName:'Ana'}),50);
export const doc=(db,...s)=>s.join('/');
export const setDoc=async(ref,v)=>{ (window.__sent||=[]).push({ref,v}); };
export const onSnapshot=(c,o,cb)=>{ setTimeout(()=>cb({metadata:{fromCache:false},docChanges:()=>[{type:'added',doc:{id:'nube1',data:()=>({id:'nube1',title:'Desde la nube',html:'<p>x</p>',created:1750000000000,updated:1750000000000})}}]}),50); return ()=>{}; };`;
    return r.fulfill({contentType:'text/javascript',body}); }
  r.abort(); });
await ctx.addInitScript(()=>{ if(!localStorage.getItem('aurea.settings.v1')) localStorage.setItem('aurea.settings.v1',JSON.stringify({count:true})); });
let p = await mk(); await p.goto(url); await p.waitForFunction(()=>window.__aureaTest);
const html=()=>p.evaluate(()=>document.querySelector('#editor').innerHTML);
const cnt=sel=>p.evaluate(s=>document.querySelectorAll('#editor '+s).length,sel);
await p.waitForTimeout(800);
const titles=()=>p.evaluate(()=>window.__aureaTest.getData().notes.map(n=>n.title));
ok((await titles()).includes('Desde la nube'),'lo que llega de la nube entra en la app');
await p.waitForSelector('#start.in'); await p.click('#start'); await p.waitForTimeout(300);
if(await p.isVisible('#titleInput')){ await p.fill('#titleInput','Local'); await p.keyboard.press('Enter'); }
await p.waitForTimeout(900); await p.click('#editor'); await p.keyboard.type('hola'); await p.waitForTimeout(900); await p.keyboard.press('Control+s');
await p.waitForTimeout(1200);
ok(await p.evaluate(()=>(window.__sent||[]).some(s=>/hola/.test(s.v.html)&&s.ref.startsWith('users/u1/notes/'))),'un cambio local se sube');
await p.reload(); await p.waitForTimeout(1200);
ok(await p.evaluate(()=>(window.__sent||[]).some(s=>/hola/.test(s.v.html))),'al conectar se sube lo que falta en la nube');
await ctx.unroute(/^https?:\/\/(?!127\.0\.0\.1)/); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>r.abort());
await p.close(); p=await ctx.newPage(); const pe=[]; p.on('pageerror',e=>pe.push(e.message)); await p.goto(url); await p.waitForTimeout(1500);
ok(!pe.length && await p.evaluate(()=>!!window.__aureaTest),'sin Firebase la app arranca igual');
ok(!(await p.evaluate(()=>document.body.innerText.includes('AUREa no pudo abrir'))),'sin Firebase no sale la pantalla de error');
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); await b.close(); srv.close(); process.exit(fails?1:0);
})();
