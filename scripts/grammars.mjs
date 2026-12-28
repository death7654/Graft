import {execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Parser,Language} from 'web-tree-sitter';

const root=fileURLToPath(new URL('../',import.meta.url));
const prefix=join(root,'node_modules','.graft-grammars');
const providers={
  java:['java','class Demo { int count = 3; }'],
  ruby:['ruby','def twice(n)\n  n * 2\nend'],
  csharp:['c_sharp','class Demo { public int Count { get; set; } }'],
  r:['r','f <- function(x) { x + 2 }\nf(1) -> y'],
};
const args=process.argv.slice(2);
const folder=args[0]==='--from'?args[1]:undefined;
const requested=folder?args.slice(2):args;
const ids=requested.length?[...new Set(requested)]:Object.keys(providers);
if(ids.some(id=>!Object.hasOwn(providers,id)))throw Error('Usage: npm run grammars -- [--from directory] [java ruby csharp r]');
if(!folder){
  if(!process.env.npm_execpath)throw Error('Use npm run grammars');
  const packages=[];
  if(ids.some(id=>id!=='r'))packages.push('tree-sitter-wasms@0.1.13');
  if(ids.includes('r'))packages.push('@lumis-sh/wasm-r@0.26.5');
  await mkdir(prefix,{recursive:true});
  execFileSync(process.execPath,[process.env.npm_execpath,'install','--ignore-scripts','--no-audit','--no-fund',
    '--no-save','--package-lock=false','--prefix',prefix,'--fetch-retries=1',...packages],{cwd:prefix,stdio:'inherit'});
}
await Parser.init();
const parser=new Parser();
const validated=new Map();
try{
  for(const id of ids){
    const [name,sample]=providers[id];
    const path=folder?resolve(folder,id+'.wasm'):join(prefix,'node_modules',id==='r'?'@lumis-sh/wasm-r':'tree-sitter-wasms/out','tree-sitter-'+name+'.wasm');
    const bytes=await readFile(path);
    const exports=WebAssembly.Module.exports(new WebAssembly.Module(bytes));
    if(!exports.some(e=>e.name==='tree_sitter_'+name&&e.kind==='function'))throw Error('Unexpected grammar in '+path);
    const grammar=await Language.load(bytes);
    parser.setLanguage(grammar);
    const tree=parser.parse(sample);
    try{
      if(!tree||tree.rootNode.hasError)throw Error('Grammar smoke test failed for '+id);
      console.log(id,'passed with ABI',grammar.abiVersion);
    }finally{tree?.delete();}
    validated.set(id,bytes);
  }
}finally{parser.delete();}
for(const [id,bytes] of validated){
  const dir=join(root,'src','languages','modules',id,'parser.local');
  await mkdir(dir,{recursive:true});
  const dest=join(dir,id+'.wasm');
  const temp=dest+'.'+process.pid+'.tmp';
  await writeFile(temp,bytes,{flag:'wx'});
  try{await rename(temp,dest);}catch(e){await unlink(temp);throw e;}
}
