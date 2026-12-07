// Sustituto de no-undef sin red: usa el compilador de TypeScript y avisa de nombres no definidos (TS2304).
const ts = require('typescript'), fs = require('fs'), path = require('path');
const files = []; (function walk(d){ for (const f of fs.readdirSync(d,{withFileTypes:true})) { if (['node_modules','.git','tests','eslint.config.js'].includes(f.name)) continue; const p=path.join(d,f.name); f.isDirectory()?walk(p):/\.js$/.test(f.name)&&files.push(p); } })('.');
const prog = ts.createProgram(files,{allowJs:true,checkJs:true,noEmit:true,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022,moduleResolution:ts.ModuleResolutionKind.Bundler,lib:['lib.es2022.d.ts','lib.dom.d.ts','lib.dom.iterable.d.ts'],skipLibCheck:true,strict:false,noImplicitAny:false});
let n=0;
for (const f of files) for (const d of prog.getSemanticDiagnostics(prog.getSourceFile(f))) {
  const m = ts.flattenDiagnosticMessageText(d.messageText,'\n');
  if (![2304,2552,2503,2307,2305,2614].includes(d.code) || /https?:\/\//.test(m) || /CloseWatcher/.test(m)) continue;
  const {line}=d.file.getLineAndCharacterOfPosition(d.start); console.log(`${f}:${line+1}  ${m}`); n++;
}
console.log(n? `\n${n} nombre(s) sin definir`:'Sin nombres sin definir'); process.exit(n?1:0);
