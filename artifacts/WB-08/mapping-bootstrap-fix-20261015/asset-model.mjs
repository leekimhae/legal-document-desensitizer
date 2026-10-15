import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { dirname,resolve,sep,posix,basename } from 'node:path';
import { fileURLToPath } from 'node:url';
export const HERE=dirname(fileURLToPath(import.meta.url));
export const ROOT=resolve(HERE,'../../..');
export const SOURCE_ROOT='C:/Users/29628/Desktop/2026案件脱敏软件';
export const BASELINE=resolve(HERE,'baseline');
export const BUNDLE=resolve(HERE,'repair-bundle');
export const PAYLOAD=resolve(BUNDLE,'payload');
export const BASE_ZIP_HASH='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9';
export const BASE_MANIFEST_HASH='1b4e0efcf0734f1506e0fcb829152494aefb7bbe9148b612b420bcebf1995985';
export const PURPOSE='WB08MappingBootstrapRepair';
export const SCOPE='eleven-existing-app-files-after-mixed-region-0787366b';
export const PATHS=['out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','out/preload/index.js','out/renderer/assets/styles-BOdASnnD.js','out/renderer/assets/index-CZrCQGmS.js','out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html','便携清单.json'];
export const hash=raw=>createHash('sha256').update(raw).digest('hex');
export const fingerprint=raw=>({bytes:raw.length,sha256:hash(raw)});
export const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
export function owned(path) {
 const absolute=resolve(path);assert.ok(absolute.startsWith(HERE+sep),'output outside new mapping repair directory');
 for(let p=absolute;p!==dirname(p);p=dirname(p))if(existsSync(p))assert.equal(lstatSync(p).isSymbolicLink(),false,'reparse output ancestor');
 return absolute;
}
export function writeNewOrEqual(path,raw) {
 owned(path);mkdirSync(dirname(path),{recursive:true});
 if(existsSync(path))assert.deepEqual(readFileSync(path),raw,'existing artifact differs: '+path);
 else writeFileSync(path,raw,{flag:'wx'});
}
export function baselineManifest() {
 const raw=readFileSync(resolve(BASELINE,'便携清单.json'));assert.equal(hash(raw),BASE_MANIFEST_HASH);
 return {raw,manifest:JSON.parse(raw)};
}
const ASSET_ROLES=[
 ['out/main/chunks/','window-', '.js','window-Bsmbn-rA.js'],
 ['out/main/chunks/','acceptance-material-', '.js','acceptance-material-DlOrjlWm.js'],
 ['out/main/chunks/','acceptance-ocr-', '.js','acceptance-ocr-BlMgRvh2.js'],
 ['out/renderer/assets/','index-', '.js','index-CZrCQGmS.js'],
 ['out/renderer/assets/','styles-', '.js','styles-BOdASnnD.js'],
 ['out/renderer/assets/','index-', '.css','index-DYJmCpVo.css'],
 ['out/renderer/assets/','styles-', '.css','styles-B28SqUai.css'],
];
export function normalizeAssets(raws) {
 const rename=new Map();
 for(const [prefix,role,suffix,target] of ASSET_ROLES) {
  const matches=[...raws.keys()].filter(p=>p.startsWith(prefix)&&basename(p).startsWith(role)&&p.endsWith(suffix));
  assert.ok(matches.length<=1,'ambiguous asset role '+role+suffix);
  if(matches.length)rename.set(matches[0],prefix+target);
 }
 const result=new Map();
 for(const [original,raw] of raws) {
  let content=raw.toString('utf8');
  for(const [from,to] of rename)content=content.replaceAll(basename(from),basename(to));
  const path=rename.get(original)??original;
  assert.ok(PATHS.includes(path),'unexpected production build path '+path);
  assert.equal(result.has(path),false,'duplicate normalized path');
  result.set(path,Buffer.from(content));
 }
 return result;
}
export function assertRelativeClosure(raws,specifierRows) {
 for(const [file,specifier] of specifierRows) {
  assert.equal(specifier.startsWith('/'),false,'absolute emitted dependency');
  if(!specifier.startsWith('.'))continue;
  const path=posix.normalize(posix.join(posix.dirname(file),specifier.split(/[?#]/)[0]));
  assert.equal(raws.has(path),true,'missing emitted dependency '+file+' -> '+specifier);
 }
}

export function selectRendererAssets(entries,indexHtml) {
 const production=new Map(),ignored=[];
 for(const [name,raw] of entries) {
  if(/^error-boundary-acceptance-[A-Za-z0-9_-]+\.js$/.test(name)){ignored.push(name);continue;}
  assert.ok(/^(index|styles)-[A-Za-z0-9_-]+\.(js|css)$/.test(name),'unexpected renderer asset '+name);
  production.set(name,raw);
 }
 for(const [name,raw] of [['index.html',indexHtml],...production]) {
  for(const excluded of ignored)assert.equal(raw.toString('utf8').includes(excluded),false,'production references excluded acceptance output '+name+' -> '+excluded);
 }
 return {production,ignored:ignored.sort()};
}