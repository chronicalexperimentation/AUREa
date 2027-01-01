// Imágenes en la nube: dos dispositivos simulados con una nube común. Uso: node tests/imagenes.cjs .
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

const crypto=require('node:crypto'), big=s=>'data:image/png;base64,'+fs.readFileSync(path.join(root,s)).toString('base64');
const A=big('icon-512.png'), B=big('icon-maskable.png'), H=u=>crypto.createHash('sha256').update(u).digest('hex'), T=Date.now()-36e5;
const nube=new Map(), pages=new Set(), errs=[]; let niega=false, caida=false, lecturas=0;
const push=(ref,v)=>Promise.all([...pages].map(p=>p.evaluate(([id,v])=>window.__snap?.({metadata:{fromCache:false},docChanges:()=>[{type:'added',doc:{id,data:()=>v}}]}),[ref.split('/').pop(),v]).catch(()=>{})));
const notas=()=>[...nube].filter(([k])=>/\/notes\//.test(k)).map(([,v])=>v), fotos=()=>[...nube.keys()].filter(k=>/\/images\//.test(k));
async function device(seed){
  const ctx=await b.newContext({reducedMotion:'reduce',viewport:{width:900,height:800},serviceWorkers:'block'});
  await ctx.exposeFunction('__fs',async(op,ref,v)=>{
    if(op==='set'){ if(niega&&/\/images\//.test(ref)) return {code:'permission-denied'}; nube.set(ref,{...(nube.get(ref)||{}),...v}); if(/\/notes\//.test(ref)) push(ref,nube.get(ref)); return {}; }
    if(op==='get'){ if(caida) return {code:'unavailable'}; lecturas++; return {v:nube.get(ref)||null}; }
    return notas(); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{ if(!/gstatic\.com\/firebasejs/.test(r.request().url())) return r.abort();
    return r.fulfill({contentType:'text/javascript',body:['initializeApp','getAuth','GoogleAuthProvider','signInWithPopup','signInWithRedirect','signOut','getFirestore','initializeFirestore','persistentLocalCache','persistentMultipleTabManager'].map(x=>`export const ${x}=()=>({});`).join('\n')+`
export const getRedirectResult=()=>Promise.resolve(); export const onAuthStateChanged=(a,cb)=>setTimeout(()=>cb({uid:'u1',email:'a@b.c'}),30);
export const doc=(db,...s)=>s.join('/'), collection=doc; const err=c=>Object.assign(new Error(c),{code:c});
export const setDoc=async(r,v)=>{ const x=await window.__fs('set',r,v); if(x.code) throw err(x.code); };
export const getDoc=async r=>{ const x=await window.__fs('get',r); if(x.code) throw err(x.code); return {exists:()=>!!x.v,data:()=>x.v}; };
export const onSnapshot=(c,o,cb)=>{ window.__snap=cb; window.__fs('all').then(n=>cb({metadata:{fromCache:false},docChanges:()=>n.map(v=>({type:'added',doc:{id:v.id,data:()=>v}}))})); return ()=>{}; };`}); });
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(m.type()==='error'&&!/Failed to load resource|ERR_/.test(m.text())) errs.push(m.text()); });
  if(seed) await p.addInitScript(s=>{ if(!sessionStorage.seeded){ sessionStorage.seeded=1; localStorage.setItem('aurea.v1',s); } },JSON.stringify({last:null,notes:seed}));
  await p.goto(url); await p.waitForFunction(()=>window.__aureaTest); pages.add(p); await p.waitForTimeout(900);
  return {p,ctx,note:id=>p.evaluate(id=>window.__aureaTest.getData().notes.find(n=>n.id===id),id),wait:(f,a)=>p.waitForFunction(f,a,{timeout:4000}).then(()=>true,()=>false),close:async()=>{ pages.delete(p); await ctx.close(); }};
}
const card=(id,o={})=>({id,kind:'card',html:'<p>tarjeta</p>',updated:T,x:10,y:70,w:240,h:200,c:'papel',shape:'plain',img:null,...o});
const nota={id:'n1',title:'Con foto',html:`<p>antes</p><p data-w="m"><img src="${A}" alt=""></p><p>después</p>`,created:T,updated:T,deleted:null};
const tab={id:'t1',kind:'board',title:'Tablero',html:'',created:T,updated:T,deleted:null,cards:[card('c1',{img:B}),card('c2',{x:300,html:`<p><img src="${A}" alt=""></p>`})]};
const en=(id,h)=>JSON.stringify(nube.get('users/u1/notes/'+id)||'').includes('#aurea:'+h);
// 1) subir
const d1=await device([nota,tab]);
ok(fotos().length===2&&nube.get('users/u1/images/'+H(A))?.data===A&&nube.get('users/u1/images/'+H(B))?.data===B,'cada imagen sube una sola vez, entera, aunque esté en dos sitios');
ok(en('n1',H(A))&&en('t1',H(A))&&en('t1',H(B))&&notas().every(n=>JSON.stringify(n).length<3000),'las notas de la nube pesan poco: llevan la marca, no la imagen');
ok((await d1.note('n1')).html===nota.html,'en el dispositivo la nota no cambia');
// 2) otro dispositivo
const d2=await device(); let n=await d2.note('n1'), t=await d2.note('t1');
ok(n.html===nota.html&&t.cards[0].img===B&&t.cards[1].html.includes(A),'otro dispositivo recupera las imágenes idénticas'); ok(n.updated===T&&t.cards.every(c=>c.updated===T),'recibir una imagen no cuenta como edición');
const sub=fotos().length, lec=lecturas;
// 3) edición cruzada sin volver a pedir imágenes
await d1.p.click('#start'); await d1.p.waitForTimeout(400); await d1.p.click('#menuBtn'); await d1.p.click('#tabs [data-t=note]').catch(()=>{}); await d1.p.click('.row[data-id=n1] .open'); await d1.p.click('#editor p:last-child'); await d1.p.keyboard.press('End'); await d1.p.keyboard.type(' editada');
ok(await d2.wait(()=>/editada/.test(window.__aureaTest.getData().notes.find(n=>n.id==='n1').html)),'la edición llega al otro dispositivo');
n=await d2.note('n1'); ok(n.html.includes(A)&&fotos().length===sub&&lecturas===lec,'y las imágenes ya conocidas ni se suben ni se descargan otra vez');
// 4) una versión antigua de la app edita la nota (reenvía lo que recibió, saneado)
const v=nube.get('users/u1/notes/n1'); const viejo=await d2.p.evaluate(async h=>{ const m=await import('./core/sanitize.js'); return m.clean(h); },v.html.replace('antes','desde la antigua'));
nube.set('users/u1/notes/n1',{...v,html:viejo,updated:Date.now()+50}); await push('users/u1/notes/n1',nube.get('users/u1/notes/n1')); await d2.p.waitForTimeout(300);
n=await d2.note('n1'); ok(/desde la antigua/.test(n.html)&&n.html.includes(A),'si edita una versión antigua, la imagen no se pierde');
// 5) sin poder descargar: hueco, se puede editar y se completa al volver
caida=true; const d3=await device(); n=await d3.note('n1'); ok(n.html.includes('#aurea:'+H(A))&&!n.html.includes(A),'si la imagen no baja, queda su marca');
await d3.p.click('#start'); await d3.p.waitForTimeout(400); await d3.p.click('#menuBtn'); await d3.p.click('#tabs [data-t=note]').catch(()=>{}); await d3.p.click('.row[data-id=n1] .open'); await d3.p.waitForTimeout(300); ok(await d3.p.evaluate(()=>document.querySelector('#editor img').getBoundingClientRect().height)===120,'el hueco ocupa su sitio en la nota');
await d3.p.click('#editor p:last-child'); await d3.p.keyboard.press('End'); await d3.p.keyboard.type(' sin foto'); await d2.wait(()=>/sin foto/.test(window.__aureaTest.getData().notes.find(n=>n.id==='n1').html));
n=await d2.note('n1'); ok(/sin foto/.test(n.html)&&n.html.includes(A)&&en('n1',H(A)),'editar sin la imagen descargada no la borra en los demás');
caida=false; await d3.p.evaluate(()=>dispatchEvent(new Event('online'))); await d3.p.waitForTimeout(500);
n=await d3.note('n1'); ok(n.html.includes(A)&&!n.html.includes('#aurea:')&&await d3.p.evaluate(a=>document.querySelector('#editor img').getAttribute('src')===a,A)&&/sin foto/.test(n.html),'al volver la conexión aparece, también en la nota abierta');
await d3.close();
// 6) reglas que no permiten la colección
niega=true; const C=A.slice(0,-40)+B.slice(-40); const d4=await device([{...nota,id:'n9',html:`<p><img src="${C}" alt=""></p>`}]);
ok(nube.get('users/u1/notes/n9')?.html.includes(C)&&!nube.has('users/u1/images/'+H(C)),'si las reglas no dejan, la nota sube como antes, con la imagen dentro');
ok((await d2.note('n9'))?.html.includes(C),'y los demás la reciben igual'); await d4.close(); niega=false;
// 7) recargar
await d2.p.evaluate(()=>window.__aureaTest.whenSaved()); await d2.p.reload(); await d2.p.waitForFunction(()=>window.__aureaTest); const l2=lecturas; await d2.p.waitForTimeout(700);
ok((await d2.note('n1')).html.includes(A)&&lecturas===l2,'al reabrir no se descarga nada que ya esté en el dispositivo');
ok(!errs.length,'sin errores de página/consola'+(errs.length?': '+errs.join(' | '):''));
await b.close(); srv.close(); console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
