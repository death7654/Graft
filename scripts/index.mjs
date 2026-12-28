import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {sources} from './repository.mjs';

// This is a rebuildable, opt-in index. It never stores source text or execution output.
const version=1;
const application=0x47524654;
function open(path,readOnly=false) {
  if(!path)throw Error('Supply a local SQLite index path.');
  const db=new DatabaseSync(path,{readOnly,allowExtension:false});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
    const id=db.prepare('PRAGMA application_id').get().application_id;
    const schema=db.prepare('PRAGMA user_version').get().user_version;
    if(id===application && schema===version)return db;
    if(readOnly || id || schema || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) throw Error('Choose a new index path or a compatible Graft index.');
    db.exec('BEGIN IMMEDIATE; PRAGMA application_id='+application+'; PRAGMA user_version='+version+';'+
      'CREATE TABLE config(root TEXT NOT NULL, profile TEXT NOT NULL);'+
      'CREATE TABLE files(path TEXT PRIMARY KEY, language TEXT NOT NULL, hash TEXT NOT NULL, time TEXT, space TEXT);'+
      'CREATE TABLE sites(path TEXT REFERENCES files ON DELETE CASCADE, symbol TEXT NOT NULL, role TEXT, scope TEXT, block TEXT, line INTEGER, col INTEGER);'+
      'CREATE INDEX by_symbol ON sites(symbol,path); CREATE INDEX by_file ON sites(path); COMMIT;');
    return db;
  } catch(e){db.close();throw e;}
}

const digest=value=>createHash('sha256').update(value).digest('hex');
export async function updateIndex(folder,path,tools) {
  const root=await realpath(folder);
  const profile=digest(JSON.stringify([tools.version,tools.languages]));
  const db=open(path);
  const result={parsed:0,reused:0,removed:0,skipped:[]};
  try {
    db.exec('BEGIN IMMEDIATE; CREATE TEMP TABLE seen(path TEXT PRIMARY KEY)');
    const prior=db.prepare('SELECT * FROM config').get();
    if(prior && prior.root!==root)throw Error('Index belongs to another project. Use a different database.');
    if(!prior||profile!==prior.profile) {
      db.exec('DELETE FROM files; DELETE FROM config');
      db.prepare('INSERT INTO config VALUES (?,?)').run(root,profile);
    }
    const seen=db.prepare('INSERT INTO seen VALUES (?)');
    const get=db.prepare('SELECT hash FROM files WHERE path=?');
    const put=db.prepare('INSERT INTO files VALUES (?,?,?,?,?)');
    const add=db.prepare('INSERT INTO sites VALUES (?,?,?,?,?,?,?)');
    const drop=db.prepare('DELETE FROM files WHERE path=?');
    for await(const file of sources(root,tools.languages)) {
      const {path:name,source,lang}=file;
      if(file.reason){result.skipped.push({path:name,reason:file.reason});continue;}
      const hash=digest(source);
      if(get.get(name)?.hash===hash) {seen.run(name);result.reused++;continue;}
      const ranges=new Map();
      const parsed=tools.parse(source,lang,ranges);
      if(!parsed.prog){result.skipped.push({path:name,reason:parsed.error.msg});continue;}
      const cost=tools.complexity(parsed.prog);
      drop.run(name);
      put.run(name,lang.id,hash,cost.time,cost.space);
      for(const site of tools.occurrences(parsed.prog)){
        const pos=ranges.get(site.block);
        add.run(name,site.symbol,site.role,site.scope,site.block,pos?.line??null,pos?.column??null);
      }
      seen.run(name);
      result.parsed++;
    }
    result.removed=db.prepare('DELETE FROM files WHERE path NOT IN (SELECT path FROM seen)').run().changes;
    db.exec('COMMIT');
    return result;
  } finally {db.close();}
}

export function findSymbol(path,name) {
  if(!name)throw Error('Provide an exact symbol name.');
  const db=open(path,true);
  try {
    return db.prepare('SELECT * FROM sites WHERE symbol=? ORDER BY path,line,col').all(name);
  } finally {db.close();}
}
