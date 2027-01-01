// La cáscara sin conexión incluye todos los módulos de la app y ninguno que no exista.
const fs=require('node:fs'), path=require('node:path'), root=path.resolve(process.argv[2]||'.');
let fails=0; const ok=(c,m)=>{ console.log((c?'  ok  ':' FALLA ')+m); if(!c) fails++; };
const shell=JSON.parse(fs.readFileSync(path.join(root,'sw.js'),'utf8').match(/SHELL = (\[[^\]]*\])/)[1].replace(/'/g,'"'));
const walk=d=>fs.readdirSync(path.join(root,d),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(d+'/'+e.name):/\.(js|css)$/.test(e.name)?[d+'/'+e.name]:[]);
const miss=['core','ui','apps'].flatMap(walk).filter(f=>!shell.includes(f) && !/^ui\/demo\./.test(f)), gone=shell.filter(f=>f!=='./'&&!fs.existsSync(path.join(root,f)));
ok(!miss.length,'sw.js guarda todos los módulos'+(miss.length?': faltan '+miss.join(', '):'')); ok(!gone.length,'sw.js no pide archivos que no existen'+(gone.length?': '+gone.join(', '):''));
process.exit(fails?1:0);
