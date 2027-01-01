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
const notes=()=>p.evaluate(()=>window.__aureaTest.getData().notes.map(n=>({id:n.id,title:n.title,html:n.html,deleted:n.deleted,kind:n.kind})));
const apply=x=>p.evaluate(x=>window.__aureaTest.applyRemoteNotes(x),x); const now=Date.now();
const mkNote=(id,over={})=>({id,title:'Remota '+id,html:'<p>texto '+id+'</p>',created:now,updated:now,deleted:null,pinned:false,due:null,dueT:false,...over});
// 1) llega una nota nueva
await apply([mkNote('n1')]); let ns=await notes(); ok(ns.some(n=>n.id==='n1'&&n.title==='Remota n1'),'una nota nueva de la nube se añade');
// 2) llega una versión más reciente y otra más antigua
await apply([mkNote('n1',{title:'Título nuevo',updated:now+1000})]); ns=await notes(); ok(ns.find(n=>n.id==='n1').title==='Título nuevo','la versión más reciente sustituye a la local');
await apply([mkNote('n1',{title:'Título viejo',updated:now-5000})]); ns=await notes(); ok(ns.find(n=>n.id==='n1').title==='Título nuevo','una versión más antigua se ignora');
// 3) borrada en otro dispositivo: queda en la papelera (no desaparece)
await apply([mkNote('n1',{title:'Título nuevo',updated:now+2000,deleted:now+2000})]); ns=await notes(); ok(ns.find(n=>n.id==='n1')?.deleted,'el borrado remoto manda la nota a la papelera');
// 4) lápida definitiva: desaparece del todo
await apply([{id:'n1',purged:true}]); ns=await notes(); ok(!ns.some(n=>n.id==='n1'),'la lápida definitiva elimina la nota');
// 5) papelera vencida que nunca tuve: no entra
await apply([mkNote('viejo',{deleted:now-40*864e5,updated:now-40*864e5})]); ns=await notes(); ok(!ns.some(n=>n.id==='viejo'),'una nota con papelera vencida no se importa');
// 6) datos raros se sanean: id no válido y html con script
await apply([{id:42,html:'<p>x</p>'},{html:'<p>sin id</p>'},mkNote('xss',{html:'<p>ok</p><script>window.__pwn=1</script><img src=x onerror="window.__pwn=1">'})]); ns=await notes();
ok(ns.length===1&&ns[0].id==='xss','las entradas sin id válido se descartan'); ok(!/script|onerror/i.test(ns[0].html)&&!(await p.evaluate(()=>window.__pwn)),'el HTML que llega se sanea');
await apply([mkNote('extra1',{color2:'azul',raro:{a:1}})]);
const ex=await p.evaluate(()=>window.__aureaTest.getData().notes.find(n=>n.id==='extra1'));
ok(ex.color2==='azul' && ex.raro===undefined,'conserva campos simples desconocidos y descarta el resto');
ok(errs.length===0,'sin errores de página/consola'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
await b.close(); srv.close(); console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
