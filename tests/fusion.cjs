// Fusión por partes, sin navegador. Uso: node tests/fusion.cjs .
const path=require('node:path'), {pathToFileURL}=require('node:url');
const root=path.resolve(process.argv[2]||'.');
let fails=0; const ok=(c,m)=>{ console.log((c?'  ok  ':' FALLA ')+m); if(!c) fails++; };
(async()=>{
const { mergeParts, mergeBoardCards, mergeLinks }=await import(pathToFileURL(path.join(root,'core/merge.js')));
const T=Date.now()-1e6, p=(id,t,x='')=>({id,updated:T+t,x}), ids=r=>r.parts.map(c=>c.id).join();
let r=mergeParts([p('a',1),p('b',5,'mía')],{},[p('a',3,'suya'),p('c',1)],{});
ok(ids(r)==='a,b,c' && r.parts[0].x==='suya' && r.localOnly,'suma las de ambos lados y gana la más reciente');
r=mergeParts([p('a',1)],{},[p('a',1)],{}); ok(r.parts.length===1 && !r.localOnly,'el eco de mi propio envío no cambia nada');
r=mergeParts([p('a',1,'a medio escribir')],{},[p('a',1,'guardada')],{}); ok(r.parts[0].x==='a medio escribir','con el mismo sello se queda la mía');
r=mergeParts([p('a',1)],{},[],{a:T+2}); ok(!r.parts.length && !r.localOnly,'borrada allí: se va también aquí');
r=mergeParts([p('a',5)],{},[],{a:T+2}); ok(ids(r)==='a' && r.localOnly,'editada aquí después de borrarla allí: se conserva');
r=mergeParts([],{a:T+9},[p('a',5)],{}); ok(!r.parts.length && r.localOnly && r.gone.a===T+9,'borrada aquí: no reaparece y la lápida se sube');
r=mergeParts([],{a:Date.now()-61*864e5},[],{}); ok(!('a' in r.gone),'las lápidas caducan a los 60 días');
r=mergeParts([{col:'precio',v:1,updated:T+1},{col:'fecha',v:7,updated:T+9}],{},[{col:'precio',v:2,updated:T+4},{col:'fecha',v:3,updated:T+2}],{},'col');
ok(r.parts[0].v===2 && r.parts[1].v===7,'casillas de una fila: cada una se fusiona por su cuenta');
r=mergeBoardCards([p('a',1)],{},[p('b',1)],{}); ok(r.cards.length===2 && !('parts' in r),'los tableros usan la misma fusión');
/* Dos dispositivos que se intercambian versiones terminan iguales, sea cual sea el orden */
let bad=0, seed=7; const rnd=n=>(seed=(seed*1103515245+12345)%2147483648)%n;
for(let k=0;k<2000;k++){
  let t=0; const side=()=>{ const parts=[], gone={}; for(const id of 'abcdef'){ const d=rnd(4); t+=1+rnd(3); if(d===0) gone[id]=T+t; else if(d<3) parts.push(p(id,t,String(t))); } return {parts,gone}; };
  const A=side(), B=side(), key=m=>JSON.stringify([[...m.parts].sort((x,y)=>x.id<y.id?-1:1),Object.entries(m.gone).sort()]);
  const ab=mergeParts(A.parts,A.gone,B.parts,B.gone), ba=mergeParts(B.parts,B.gone,A.parts,A.gone), again=mergeParts(ab.parts,ab.gone,ba.parts,ba.gone);
  if(key(ab)!==key(ba) || key(again)!==key(ab) || again.localOnly) bad++;
}
ok(!bad,'2000 casos al azar: los dos lados convergen y repetir no cambia nada'+(bad?` (${bad} mal)`:''));
const l=(to,u,d=null)=>({to,updated:T+u,deleted:d&&T+d});
let m=mergeLinks([l('x',1),l('y',1)],[l('x',1,5),l('z',2)]);
ok(m.links.length===3 && m.links[0].deleted && m.changed && m.localOnly,'vínculos: llega el borrado, llega el nuevo y se conserva el mío');
m=mergeLinks([l('x',9)],[l('x',1,5)]); ok(!m.links[0].deleted && m.localOnly && !m.changed,'vínculo vuelto a crear después del borrado: se queda');
m=mergeLinks([l('x',1)],undefined); ok(m.links.length===1,'una versión antigua sin vínculos no borra los míos');
console.log(fails?`\n${fails} fallo(s)`:'\nTodo en verde'); process.exit(fails?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
