// Corre todas las pruebas, unas cuantas a la vez. Uso: node tests/todo.cjs .
const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process');
const root=path.resolve(process.argv[2]||'.'), skip=['todo.cjs','undef.cjs'];
const queue=fs.readdirSync(__dirname).filter(f=>f.endsWith('.cjs')&&!skip.includes(f)); let bad=0;
const next=()=>{ const f=queue.shift(); if(!f) return Promise.resolve();
  return new Promise(done=>{ let out=''; const p=spawn(process.execPath,[path.join(__dirname,f),root]); p.stdout.on('data',d=>out+=d); p.stderr.on('data',d=>out+=d);
    p.on('close',c=>{ if(c) bad++; console.log(`${c?' FALLA ':'  ok  '}${f} (${(out.match(/^  ok  /gm)||[]).length} comprobaciones)`+(c?'\n'+out:'')); done(); }); }).then(next); };
Promise.all([next(),next(),next(),next()]).then(()=>{ console.log(bad?`\n${bad} archivo(s) con fallos`:'\nTodo en verde'); process.exit(bad?1:0); });
