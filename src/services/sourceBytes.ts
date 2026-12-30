export type Encoding='utf8-bom'|'utf16le'|'utf16be';
export type SourceText={text:string;encoding?:Encoding};
export type ProjectEntry=[string,string,Encoding?];

export function readSourceBytes(buffer:ArrayBuffer):SourceText{
  const bytes=new Uint8Array(buffer);
  const encoding=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?'utf8-bom':
    bytes[0]===0xff&&bytes[1]===0xfe?'utf16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf16be':undefined;
  if((encoding==='utf16le'&&bytes[2]===0&&bytes[3]===0)||
     (bytes[0]===0&&bytes[1]===0&&bytes[2]===0xfe&&bytes[3]===0xff))
    throw Error('UTF-32 source is unsupported.');
  const codec=encoding==='utf16le'?'utf-16le':encoding==='utf16be'?'utf-16be':'utf-8';
  const text=new TextDecoder(codec,{fatal:true}).decode(bytes);
  if(text.includes('\0'))throw Error('Binary files cannot be opened as source.');
  return encoding?{text,encoding}:{text};
}

export async function readSourceFile(file:File){
  try{return readSourceBytes(await file.arrayBuffer());}
  catch(error){throw Error(file.name+': '+String(error));}
}

export function sourceBytes(text:string,encoding?:Encoding):Uint8Array<ArrayBuffer>{
  if(/[\ud800-\udfff]/u.test(text))throw Error('Invalid Unicode in source.');
  if(!encoding||encoding==='utf8-bom')return new TextEncoder().encode(encoding?'\ufeff'+text:text);
  if(encoding!=='utf16le'&&encoding!=='utf16be')throw Error('Unknown source encoding.');
  const data=new Uint8Array((text.length+1)*2);
  const view=new DataView(data.buffer);
  const little=encoding==='utf16le';
  view.setUint16(0,0xfeff,little);
  for(let i=0;i<text.length;i++)view.setUint16(2*i+2,text.charCodeAt(i),little);
  return data;
}

export function archiveEntries(entries:ProjectEntry[]):[string,string|Uint8Array<ArrayBuffer>][]{
  return entries.map(([path,text,encoding])=>[path,encoding?sourceBytes(text,encoding):text]);
}
