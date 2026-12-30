// Bound untrusted JSON before validation builds regular expressions and
// Blockly creates temporary blocks. These are admission limits per operation.
export const packLimits={files:64,batchBytes:8*1024*1024,fileBytes:2*1024*1024,
  depth:32,nodes:50000,blocks:512,args:64,patterns:512};

export function readPackFile(text:string,remaining=packLimits.fileBytes){
  const limit=Math.min(remaining,packLimits.fileBytes);
  if(text.length>limit)throw Error('Language pack exceeds file or batch size limit');
  const bytes=new TextEncoder().encode(text).length;
  if(bytes>limit)throw Error('Language pack exceeds file or batch size limit');
  const value:unknown=JSON.parse(text);
  let nodes=0;
  function visit(item:unknown,depth:number){
    if(depth>packLimits.depth||++nodes>packLimits.nodes)throw Error('Language pack exceeds structure limit');
    if(!item||typeof item!=='object')return;
    if(Array.isArray(item)){
      for(const child of item)visit(child,depth+1);
      return;
    }
    for(const [key,child] of Object.entries(item)){
      if(key==='__proto__')throw Error('Reserved pack key '+key);
      if(key==='customBlocks'&&Array.isArray(child)&&child.length>packLimits.blocks)
        throw Error('Too many custom blocks');
      if(key==='args'&&Array.isArray(child)&&child.length>packLimits.args)
        throw Error('Too many block arguments');
      if((key==='pattern'||key==='topLevel')&&typeof child==='string'&&child.length>packLimits.patterns)
        throw Error('Pattern exceeds length limit');
      if(key==='skip'&&Array.isArray(child)&&child.some(s=>typeof s!=='string'||s.length>packLimits.patterns))
        throw Error('Invalid or oversized skip pattern');
      visit(child,depth+1);
    }
  }
  visit(value,0);
  return {value,bytes};
}
