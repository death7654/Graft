import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const json = path => JSON.parse(read(path));

export function validateVersions(versions, tag) {
  const version = versions['package.json'];
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw Error('Expected a stable numeric release version');
  for (const [file, value] of Object.entries(versions)) {
    if (value !== version) throw Error(file+' must match package.json '+version);
  }
  if (tag !== undefined && tag !== 'v'+version)
    throw Error('Select the release tag v'+version);
  return 'v'+version;
}

export function releaseCheck(tag) {
  const lock = json('package-lock.json');
  const app = json('src-tauri/tauri.conf.json');
  const cargo = read('src-tauri/Cargo.toml').split(/^\[/m).find(s=>s.startsWith('package]'));
  const packages = read('src-tauri/Cargo.lock').split('[[package]]').filter(s=>/^name = "graft"\r?$/m.test(s));
  if (packages.length !== 1) throw Error('Expected one graft package in Cargo.lock');
  const version = text => text?.match(/^version = "([^"]+)"\r?$/m)?.[1];
  const checked = validateVersions({
    'package.json': json('package.json').version,
    'package-lock.json': lock.version,
    'package-lock.json root': lock.packages[''].version,
    'tauri.conf.json': app.version,
    'Cargo.toml': version(cargo),
    'Cargo.lock': version(packages[0]),
  },tag);
  if (!app.bundle.active || app.identifier !== 'com.easycode.graft') throw Error('Check bundle identity');
  for (const icon of app.bundle.icon) {
    if (!readFileSync(new URL('src-tauri/'+icon,root)).length) throw Error('Empty icon '+icon);
  }
  return checked;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Release metadata verified for '+releaseCheck(process.argv[2]));
}
