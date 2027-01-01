// Formato v2: migración, copia previa, registro de tipos, vínculos, búsqueda e importación. Uso: node tests/formato.cjs .
const { chromium } = require('playwright');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const root = path.resolve(process.argv[2]);
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'};
const srv = http.createServer((q,r)=>{ let p=decodeURIComponent(q.url.split('?')[0]); if(p.endsWith('/')) p+='index.html'; const f=path.join(root,p);
  fs.readFile(f,(e,b)=>{ if(e){ r.writeHead(404); r.end(); } else { r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); r.end(b); } }); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`;
let fails=0; const ok=(c,m)=>{ console.log((c?'  ok  ':' FALLA ')+m); if(!c) fails++; };
(async()=>{
const b_ = await chromium.launch();
const ctx = await b_.newContext({ reducedMotion:'reduce', viewport:{width:900,height:800} });
const errs=[]; const mk=async()=>{ const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(m.type()==='error' && !/Failed to load resource|ERR_|gstatic|googleapis|jsdelivr|esm\.sh/.test(m.text())) errs.push(m.text()); }); return p; };
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r=>{ const u=r.request().url();
  if(/gstatic\.com\/firebasejs/.test(u)){ const n=['initializeApp','getAuth','GoogleAuthProvider','signInWithPopup','signInWithRedirect','getRedirectResult','signOut','onAuthStateChanged','getFirestore','initializeFirestore','persistentLocalCache','persistentMultipleTabManager','collection','doc','getDoc','setDoc','onSnapshot'];
    const body=n.map(x=>`export const ${x}=()=>({then(){},catch(){}});`).filter(l=>!/ (onAuthStateChanged|onSnapshot|setDoc|doc|getRedirectResult)=/.test(l)).join('\n')+`
export const getRedirectResult=()=>Promise.resolve();
export const onAuthStateChanged=(a,cb)=>setTimeout(()=>cb({uid:'u1',email:'a@b.c',displayName:'Ana'}),50);
export const doc=(db,...s)=>s.join('/');
export const setDoc=async(ref,v)=>{ (window.__sent||=[]).push({ref,v}); };
export const onSnapshot=(c,o,cb)=>{ setTimeout(()=>cb({metadata:{fromCache:false},docChanges:()=>JSON.parse(localStorage.getItem('prueba.nube')||'[]').map(n=>({type:'added',doc:{id:n.id,data:()=>n}}))}),50); return ()=>{}; };`;
    return r.fulfill({contentType:'text/javascript',body}); }
  r.abort(); });

const T=Date.now()-36e5, card=(id,t,txt,o={})=>({id,kind:'card',title:'',html:`<p>${txt}</p>`,updated:t,deleted:null,x:10,y:10,w:260,h:200,c:'papel',shape:'task',fold:false,done:false,due:null,dueT:false,img:null,...o});
const board=(t,cards,o={})=>({id:'tab1',kind:'board',title:'Compras',html:'',created:T,updated:t,deleted:null,cards,...o});
const v1={last:'n1',notes:[{id:'n1',title:'Vieja',html:'<p>hola</p>',created:T,updated:T,deleted:null,raro:'se queda'},board(T+5000,[card('a',T+5000,'leche editada aquí'),card('m',T,'pan de molde',{due:Date.now()+864e5})])]};
/* La nube tiene el tablero con sello más nuevo (otra persona tocó la tarjeta b), pero no conoce mi edición de «a» */
const nube=[board(T+9000,[card('a',T,'leche'),card('b',T+9000,'huevos'),card('m',T,'pan de molde',{due:Date.now()+864e5})],{kind:'board'})];
let p=await mk(); await p.goto(url+'icon-192.png');   /* mismo origen, sin la app */
await p.evaluate(async v=>{ await new Promise((ok,no)=>{ const r=indexedDB.open('aurea',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onsuccess=()=>{ const t=r.result.transaction('kv','readwrite'); t.objectStore('kv').put(v,'aurea.v1'); t.oncomplete=()=>{ r.result.close(); ok(); }; t.onerror=no; }; }); },v1);
await p.close(); p=await mk();
await p.addInitScript(n=>{ localStorage.removeItem('aurea.v1'); localStorage.setItem('prueba.nube',n); },JSON.stringify(nube));
await p.goto(url); await p.waitForFunction(()=>window.__aureaTest); await p.waitForTimeout(1500);
const data=()=>p.evaluate(()=>window.__aureaTest.getData());
const kv=k=>p.evaluate(k=>new Promise(ok=>{ const r=indexedDB.open('aurea',1); r.onsuccess=()=>{ const q=r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess=()=>{ r.result.close(); ok(q.result); }; }; }),k);
let d=await data(); const n1=d.notes.find(n=>n.id==='n1'), b=d.notes.find(n=>n.id==='tab1');
ok(n1.v===2&&n1.type==='note'&&Array.isArray(n1.links)&&b.type==='board'&&b.kind==='board','lo guardado pasa a v2 y conserva `kind`');
ok(n1.updated===T&&n1.html==='<p>hola</p>'&&n1.raro==='se queda','migrar no toca sellos, texto ni campos desconocidos');
const copia=JSON.parse(await kv('aurea.copia-v1')); ok(JSON.stringify(copia.notes)===JSON.stringify(v1.notes),'queda una copia intacta de antes de migrar');
ok((await kv('aurea.v1')).notes.every(n=>n.v===2),'lo migrado queda guardado en el dispositivo');
ok(b.cards.find(c=>c.id==='a').html.includes('editada')&&b.cards.some(c=>c.id==='b'),'al conectar se suman las tarjetas de los dos lados');
const sent=()=>p.evaluate(()=>window.__sent||[]);
ok((await sent()).some(s=>s.v.id==='tab1'&&s.v.cards.some(c=>c.id==='a'&&/editada/.test(c.html))&&s.v.cards.some(c=>c.id==='b')),'mi tarjeta editada sin conexión vuelve a subir aunque el tablero de la nube sea más nuevo');
const up=(await sent()).find(s=>s.v.id==='n1')?.v; ok(up&&up.type==='note'&&up.v===2&&up.kind==='note'&&up.raro==='se queda'&&Array.isArray(up.links),'lo que sube lleva el formato v2 y los campos desconocidos');
/* módulos de datos, sin interfaz */
const r=await p.evaluate(async()=>{
  const [L,Q,Y,F]=await Promise.all(['links','search','types','format'].map(m=>import(`./core/${m}.js`))), D=window.__aureaTest.getData(), b=D.notes.find(n=>n.id==='tab1'), n=D.notes.find(n=>n.id==='n1'), o={};
  o.busca=Q.search(D.notes,'LÉCHE').map(x=>[x.obj.id,x.text]); o.titulo=Q.search(D.notes,'vieja').length; o.nada=Q.search(D.notes,'zzz').length;
  o.fechas=Y.allDates(D.notes).map(d=>[d.obj.id,d.part,d.title,d.done]); const t=Y.typeOf(b); o.ruta=t.open(b,'m'); o.nota=!!Y.typeOf(n).done;
  const c=b.cards.find(c=>c.id==='m'), u=c.updated; o.hecho=t.done.set(b,'m',true)&&t.done.get(b,'m')&&c.updated>u&&b.updated>=c.updated;
  o.add=L.addLink(n,'tab1/m')&&!L.addLink(n,'tab1/m')&&L.backlinks(D.notes,'tab1')[0]===n; o.del=L.removeLink(n,'tab1/m')&&!L.linksOf(n).length&&!L.backlinks(D.notes,'tab1').length; o.re=L.addLink(n,'tab1/m')&&L.linksOf(n).length===1;
  window.__aureaTest.applyRemoteNotes([{...F.toCloud(n),links:undefined,html:'<p>texto nuevo</p>',updated:n.updated+5}]); o.vinc=n.html.includes('nuevo')&&L.linksOf(n).length===1;
  o.ajeno=F.readNote({id:'x',type:'table',html:''}); o.sin=await (async()=>{ const d={notes:[{id:'q',html:''}]}; const s=await F.migrateData(d,()=>Promise.reject(1)); return s==='sin copia'&&!d.notes[0].v; })(); return o; });
ok(r.busca.length===1&&r.busca[0][0]==='tab1'&&/leche editada/.test(r.busca[0][1])&&r.titulo===1&&r.nada===0,'buscar encuentra texto dentro de las tarjetas, sin tildes ni mayúsculas');
ok(r.fechas.length===1&&r.fechas[0].join()==='tab1,m,pan de molde,false'&&r.ruta==='#/stylus/tab1/m'&&!r.nota,'el registro da las fechas y la ruta de cada parte');
ok(r.hecho,'marcar como hecho desde fuera sella la tarjeta y su tablero'); ok(r.add&&r.del&&r.re,'vínculos: crear, quién me enlaza, quitar y volver a crear');
ok(r.vinc,'una edición de una versión antigua no borra los vínculos'); ok(r.ajeno===null,'un objeto de otra app no entra como nota'); ok(r.sin,'si no se puede guardar la copia, no se migra');
/* importar: suma tarjetas y conserva lo desconocido */
const fs2=require('node:fs'), os=require('node:os'), f=path.join(fs2.mkdtempSync(path.join(os.tmpdir(),'aurea-')),'copia.json');
fs2.writeFileSync(f,JSON.stringify({app:'aurea',version:1,notes:[board(Date.now()+1000,[card('z',Date.now(),'queso')]),{id:'imp',title:'Importada',html:'<p>x</p>',created:T,updated:T,deleted:null,raro:'sigue'}]}));
await p.setInputFiles('input[type=file][accept*=json]',f); await p.waitForTimeout(500); d=await data();
ok(d.notes.find(n=>n.id==='tab1').cards.map(c=>c.id).sort().join()==='a,b,m,z','importar suma las tarjetas en vez de pisar el tablero'); ok(d.notes.find(n=>n.id==='imp')?.raro==='sigue','importar conserva los campos desconocidos y acepta copias v1');
await p.evaluate(()=>window.__aureaTest.whenSaved()); await p.reload(); await p.waitForFunction(()=>window.__aureaTest); await p.waitForTimeout(500);
ok(JSON.stringify(JSON.parse(await kv('aurea.copia-v1')).notes)===JSON.stringify(v1.notes),'abrir otra vez no pisa la copia');
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); await b_.close(); srv.close(); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
