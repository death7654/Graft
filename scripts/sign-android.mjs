import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

export function selectArtifact(files,ext){
  const candidates=files.filter(name=>name.toLowerCase().endsWith('.'+ext)&&
    !/debug|androidtest|unaligned/i.test(name)&&/release|universal/i.test(name));
  const universal=candidates.filter(name=>/universal/i.test(name));
  const matches=universal.length?universal:candidates.filter(name=>!/arm64|armeabi|armv7|x86|aarch64/i.test(name));
  if(matches.length!==1)throw Error('Expected one universal release '+ext+', found '+matches.length+
    '. Available files: '+(files.join(', ')||'none'));
  return matches[0];
}

function artifact(folder,ext){
  const dir=join('src-tauri/gen/android/app/build/outputs',folder);
  const files=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
    .map(f=>join(f.parentPath,f.name).slice(dir.length+1));
  const path=join(dir,selectArtifact(files,ext));
  console.log('Selected',path);
  return path;
}

function sign(temp){
  const {ANDROID_HOME,TAG,KEYSTORE_BASE64,KEYSTORE_PASSWORD}=process.env;
  if(!ANDROID_HOME||!KEYSTORE_BASE64||!KEYSTORE_PASSWORD)throw Error('Missing Android SDK, keystore or password');
  if(!/^v\d+\.\d+\.\d+$/.test(TAG??''))throw Error('Invalid release tag');
  const apk=artifact('apk','apk'),aab=artifact('bundle','aab');
  const root=join(ANDROID_HOME,'build-tools');
  const version=readdirSync(root).filter(v=>/^\d+\.\d+\.\d+$/.test(v))
    .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
    .find(v=>existsSync(join(root,v,'lib/apksigner.jar'))&&existsSync(join(root,v,'zipalign'+(process.platform==='win32'?'.exe':''))));
  if(!version)throw Error('Missing Android build tools in '+root);
  const tools=join(root,version),ks=join(temp,'release.jks'),aligned=join(temp,'aligned.apk');
  const signed='graft-'+TAG+'-android';
  const encoded=KEYSTORE_BASE64.replace(/\s/g,'');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,''))throw Error('Invalid base64 keystore');
  writeFileSync(ks,bytes,{mode:0o600,flag:'wx'});
  const env={...process.env};
  delete env.KEYSTORE_BASE64;
  function run(label,cmd,args){
    console.log(label);
    try{
      return execFileSync(cmd,args,{env,stdio:['ignore','pipe','inherit']});
    }catch(error){
      // Some JDK tools write their failure explanation to stdout.
      if(error.stdout?.length)console.error(error.stdout.toString().slice(0,2048).replaceAll(KEYSTORE_PASSWORD,'***'));
      throw Error(label+' failed ('+(error.code??error.status??error.signal)+')');
    }
  }
  const expected=createHash('sha256').update(run('Reading signing certificate','keytool',
    ['-exportcert','-alias','graft','-keystore',ks,'-storepass:env','KEYSTORE_PASSWORD'])).digest('hex');
  const signer=['-jar',join(tools,'lib/apksigner.jar')];
  const align=join(tools,'zipalign');
  run('Aligning APK',align,['-P','16','4',apk,aligned]);
  run('Signing APK','java',[...signer,'sign','--ks',ks,'--ks-key-alias','graft',
    '--ks-pass','env:KEYSTORE_PASSWORD','--out',signed+'.apk',aligned]);
  run('Checking alignment',align,['-c','-P','16','4',signed+'.apk']);
  const report=run('Checking APK signature','java',[...signer,'verify','--verbose','--print-certs',signed+'.apk']).toString();
  if(!report.toLowerCase().split(/\r?\n/).includes('signer #1 certificate sha-256 digest: '+expected))
    throw Error('APK signer does not match the graft certificate');
  const store=['-keystore',ks,'-storepass:env','KEYSTORE_PASSWORD'];
  run('Signing AAB','jarsigner',[...store,'-signedjar',signed+'.aab',aab,'graft']);
  run('Checking AAB signature and alias','jarsigner',['-verify','-strict',...store,signed+'.aab','graft']);
  console.log('Verified both Android artifacts');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const temp=mkdtempSync(join(tmpdir(),'graft-sign-'));
  try{sign(temp);}finally{rmSync(temp,{recursive:true,force:true,maxRetries:5});}
}
