import runtime from 'web-tree-sitter/tree-sitter.wasm?url';
import {initSyntax,registerChecker,type GrammarProvider} from './syntax';

const modules=import.meta.glob('./modules/*/grammar.ts',{eager:true,import:'default'}) as Record<string,GrammarProvider>;
const local=import.meta.glob('./modules/*/*.wasm',{eager:true,import:'default',query:'?url'}) as Record<string,string>;

export function providers(entries:Record<string,GrammarProvider>,assets:Record<string,string>){
  const result=new Map<string,GrammarProvider>();
  function add(id:string,provider:GrammarProvider){
    if(!/^[a-z][\w-]*$/i.test(id)||result.has(id))throw Error('Invalid or duplicate grammar ID '+id);
    result.set(id,provider);
  }
  for(const [path,entry] of Object.entries(entries))add(path.split('/').slice(-2)[0],entry);
  for(const [path,url] of Object.entries(assets))add(path.split('/').pop()!.slice(0,-5),{wasm:url});
  return result;
}

const catalog=providers(modules,local);
// A provisioned parser takes precedence over the module's offline checker.
const installed=import.meta.glob('./modules/*/parser.local/*.wasm',{eager:true,import:'default',query:'?url'}) as Record<string,string>;
const binaries=new Map<string,string>();
for(const [path,url] of Object.entries(installed)){
  const id=path.split('/')[2];
  if(path.endsWith('/'+id+'.wasm')&&catalog.has(id))binaries.set(id,url);
}
const loaded=new Set<string>();
let queue=Promise.resolve();

// The WASM runtime has a shared parser. Serialize initialization across overlapping imports.
export function loadSyntax(read?:(url:string)=>Promise<Uint8Array>,needed?:Set<string>){
  const work=queue.then(async()=>{
    const files:Record<string,string|Uint8Array>={};
    const pending=Array.from(catalog).filter(([id])=>!loaded.has(id)&&(!needed||needed.has(id)));
    await Promise.all(pending.map(async([id,provider])=>{
      try {
        const wasm=binaries.get(id)??('wasm' in provider?provider.wasm:undefined);
        if(wasm)files[id]=read?await read(wasm):wasm;
        else if('load' in provider){
          registerChecker(id,provider.kind,await provider.load());
          loaded.add(id);
        }
      }catch(error){console.error('Grammar unavailable: '+id,error);}
    }));
    if(Object.keys(files).length){
      try{
        const initialized=await initSyntax(read?undefined:runtime,files);
        for(const id of initialized)loaded.add(id);
      }catch(e){console.error('Parser initialization failed',e);}
    }
    for(const [id,provider] of pending){
      if(!loaded.has(id)&&binaries.has(id)&&'load' in provider){
        registerChecker(id,provider.kind,await provider.load());
        loaded.add(id);
      }
    }
  });
  queue=work.catch(()=>undefined);
  return work;
}
