export function redact(text:string){
  return text.slice(0,4000)
    .replace(/(?:https?:\/\/|[a-z]:[\\/]|\/|~\/|\\\\)[^\r\n]*/gi,'[location removed]')
    .replace(/(?:authorization|password|passwd|secret|token|api[-_ ]?key|cookie)\b[^\r\n]*/gi,'[credential removed]')
    .replace(/\S+@\S+|[\w-]{24,}/g,'[redacted]');
}
export interface Bulletin{version:string;notes:string;docs:string}
export async function verifyNotice(raw:string,key:string):Promise<Bulletin>{
  if(!key)throw Error('This build has no trusted release key.');
  if(raw.length>200000)throw Error('Notice too large.');
  const {payload,signature}=JSON.parse(raw);
  if(typeof payload!=='string'||typeof signature!=='string')throw Error('Invalid envelope.');
  const trusted=await crypto.subtle.importKey('jwk',JSON.parse(key),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},trusted,bytes,new TextEncoder().encode(payload)))
    throw Error('Signature verification failed.');
  const {version,notes,docs}=JSON.parse(payload);
  if(typeof version!=='string'||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)||
    typeof notes!=='string'||typeof docs!=='string'||!docs.trim())throw Error('Invalid release details.');
  return {version,notes,docs};
}
