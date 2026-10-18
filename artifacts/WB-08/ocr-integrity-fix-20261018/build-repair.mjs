import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { dirname,join,resolve,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { manifestText,instructionsText,launcherCommand,selfCheckCommand } from '../../../tools/portable/build-portable.mjs';
import * as P from '../../../tools/portable/profile.mjs';
import { byRole } from '../../../tools/portable/walk.mjs';
import { measureBuffer,writeArchive } from '../../../tools/portable/zip-write.mjs';
import { readEntry,readCentralDirectory } from '../../../tools/portable/zip-read.mjs';

export const HERE=dirname(fileURLToPath(import.meta.url));
export const ROOT=resolve(HERE,'../../..');
export const TEMPLATE=resolve(ROOT,'artifacts/WB-08/prompt-visibility-fix-20261016');
export const BASE_ZIP_SHA='9e577beceb8071de2dbe11f48df9c62dfefeff2e1afa0ee868703f9bdb598f3f';
export const BASE_MANIFEST_SHA='19b29689ebefab57b991ad1606f97f1a9df7b153b598a064abbf0b39e56a1173';
export const BASE_PRODUCT_COMMIT='6f4936772307aa34b29f9f4d1d4b40925300b0a6';
export const PURPOSE='WB08OcrIntegrityRepair';
export const SCOPE='six-existing-package-files-after-batch-ux-6f493677';
export const PATHS=['tools/mineru/integrity.py','out/native/MineruHost.exe','start-portable.cmd','自检.cmd','使用说明.txt','便携清单.json'];
export const TARGET='C:\\Users\\T\\Desktop\\WB08-1018简化\\法律文书脱敏助手-便携版';
export const DEFAULT_BASE=resolve(ROOT,'.task-work/WB08-BATCH-UX-01/package-probe/法律文书脱敏助手-便携版');
export const hash=raw=>createHash('sha256').update(raw).digest('hex');
export const fingerprint=raw=>({bytes:raw.length,sha256:hash(raw)});
export const jsonBytes=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
export function plain(path){
 const absolute=resolve(path);
 for(let p=absolute;p!==dirname(p);p=dirname(p))if(existsSync(p))assert.equal(lstatSync(p).isSymbolicLink(),false,'reparse ancestor: '+p);
 return absolute;
}
export function writeOwned(path,raw){
 const absolute=plain(path);assert.ok(absolute.startsWith(HERE+sep),'output outside this repair directory');
 mkdirSync(dirname(absolute),{recursive:true});
 if(existsSync(absolute))assert.deepEqual(readFileSync(absolute),raw,'existing artifact differs: '+absolute);
 else writeFileSync(absolute,raw,{flag:'wx'});
}
export function readBase(baseRoot=DEFAULT_BASE){
 const raw=readFileSync(plain(join(baseRoot,'便携清单.json')));
 assert.equal(hash(raw),BASE_MANIFEST_SHA,'wrong original candidate manifest');
 const manifest=JSON.parse(raw);assert.equal(manifest.profile,'full');assert.equal(manifest.archiveRoot,'法律文书脱敏助手-便携版');
 assert.equal(manifest.declaredEntries,30449);assert.equal(manifest.declaredBytes,3847359515);
 const byPath=new Map(manifest.entries.map(row=>[row.path,row]));assert.equal(byPath.size,manifest.entries.length);
 for(const path of PATHS){const actual=readFileSync(plain(join(baseRoot,path)));const old=path==='便携清单.json'?fingerprint(raw):byPath.get(path);assert.ok(old,path);assert.deepEqual(fingerprint(actual),(({bytes,sha256})=>({bytes,sha256}))(old),'baseline file changed: '+path);}
 return {raw,manifest};
}
export function prerequisitesFor(manifest){
 const critical=path=>/^(?:out\/|python-core\/|references\/|tools\/)/.test(path)||path==='package.json'||['.runtime/python/python.exe','.runtime/python/python312._pth','.runtime/mineru-3.4.5-cpu/python/python.exe','.runtime/mineru-3.4.5-cpu/python/python312._pth'].includes(path);
 const rows=manifest.entries.filter(row=>critical(row.path)&&!PATHS.includes(row.path)).map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path.localeCompare(b.path,'en'));
 assert.ok(rows.length>50);assert.equal(new Set(rows.map(row=>row.path)).size,rows.length);assert.ok(rows.every(row=>row.bytes<=33554432),'prerequisite exceeds the unchanged installer fingerprint budget');
 for(const path of ['out/main/index.js','out/preload/index.js','out/renderer/index.html','python-core/desensitizer_core/mineru_adapter.py','references/mineru/runtime-lock.json','tools/mineru/model_policy.py'])assert.ok(rows.some(row=>row.path===path),'missing prerequisite '+path);
 return rows;
}
export function composeMetadata(base,raws){
 assert.deepEqual([...raws.keys()].sort(),PATHS.slice(0,4).toSorted());
 const manifest=structuredClone(base),byPath=new Map(manifest.entries.map(row=>[row.path,row]));
 for(const [path,raw] of raws){assert.ok(byPath.has(path));Object.assign(byPath.get(path),fingerprint(raw));}
 const profile=P.profileById(base.profile),runtimes=base.runtime,app={version:base.appVersion};
 const roles=byRole([...base.entries,{role:P.NON_ROOT_ENTRIES.find(row=>row.path===P.MANIFEST_NAME).role}]);
 let total=base.declaredBytes,readme,raw;
 for(let round=0;round<12;round++){
  readme=Buffer.from(instructionsText(profile,P.factBag({profile:base.profile,entries:base.declaredEntries,unpackedBytes:total,electron:runtimes.electron,python:runtimes.python,appVersion:base.appVersion}),roles),'utf8');
  Object.assign(byPath.get(P.README_NAME),fingerprint(readme));
  raw=Buffer.from(manifestText(profile,manifest.entries,{entries:base.declaredEntries,unpackedBytes:total},runtimes,app),'utf8');
  const next=manifest.entries.reduce((sum,row)=>sum+row.bytes,0)+raw.length;
  if(next===total){const result=JSON.parse(raw);assert.equal(result.declaredBytes,next);assert.equal(result.declaredEntries,result.entries.length+1);return new Map([...raws,[P.README_NAME,readme],[P.MANIFEST_NAME,raw]]);}
  total=next;
 }
 throw Error('metadata byte total did not settle');
}
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const literal=rows=>rows.map(row=>'  '+quote(row.path)+'=@{bytes='+row.bytes+';sha256='+quote(row.sha256)+'}').join('\n');
export function prepare(baseRoot=DEFAULT_BASE){
 const {raw,manifest}=readBase(baseRoot),byPath=new Map(manifest.entries.map(row=>[row.path,row]));
 const old=PATHS.map(path=>({path,...(path===P.MANIFEST_NAME?fingerprint(raw):(({bytes,sha256})=>({bytes,sha256}))(byPath.get(path)))}));
 const prerequisites=prerequisitesFor(manifest);
 let script=readFileSync(join(TEMPLATE,'repair-bundle/apply-repair.ps1'),'utf8');
 assert.equal(hash(Buffer.from(script)),'9bf624eee23cdd51969a05e89eeb65e9d6f4cba220d80aad06ca05dd29802c09','mature installer template drift');
 script=script.replaceAll('\r\n','\n');
 const once=(pattern,text)=>{assert.ok(pattern.test(script),'missing installer anchor '+pattern);script=script.replace(pattern,text);};
 once(/^\$repairPaths=.*$/m,'$repairPaths=@('+PATHS.map(quote).join(',')+')');
 once(/^\$prerequisitePaths=.*$/m,'$prerequisitePaths=@('+prerequisites.map(row=>quote(row.path)).join(',')+')');
 once(/function Get-RepairBase \{[\s\S]*?(?=function Get-RepairPrerequisiteBase)/,'function Get-RepairBase {\n return @{\n'+literal(old)+'\n }\n}\n');
 once(/function Get-RepairPrerequisiteBase \{[\s\S]*?(?=function Assert-RepairContract)/,'function Get-RepairPrerequisiteBase {\n return @{\n'+literal(prerequisites)+'\n }\n}\n');
 for(const [from,to] of [
  ['WB08PromptVisibilityRepair',PURPOSE],['eleven-existing-app-files-after-mapping-bootstrap-65674e67',SCOPE],
  ['70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9',BASE_ZIP_SHA],
  ['.wb08-prompt-visibility-backup-','.wb08-ocr-integrity-backup-'],['WB08-prompt-visibility-repair-','WB08-ocr-integrity-repair-'],
  ['$Contract.entries.Count-ne11','$Contract.entries.Count-ne6'],['$Contract.prerequisites.Count-ne73','$Contract.prerequisites.Count-ne'+prerequisites.length],
  ['$nextCount-eq11','$nextCount-eq6'],['$oldCount-eq11','$oldCount-eq6'],['$TestFailureAfterWrite-gt11','$TestFailureAfterWrite-gt6']
 ]){assert.ok(script.includes(from),'missing installer token '+from);script=script.replaceAll(from,to);}
 once(/^\$target=.*$/m,'$target='+quote(TARGET));
 assert.match(script,/\$io\.HResult -ne -2147023721/);assert.match(script,/Local\\WB08InheritedQuietRepair-/);
 writeOwned(join(HERE,'repair-bundle/apply-repair.ps1'),Buffer.from(script));
 writeOwned(join(HERE,'repair-bundle/apply-repair.cmd'),readFileSync(join(TEMPLATE,'repair-bundle/apply-repair.cmd')));
 writeOwned(join(HERE,'repair-bundle/repair-prerequisites.json'),jsonBytes(prerequisites));
 writeOwned(join(HERE,'base-pin.json'),jsonBytes({schemaVersion:1,baseZipSha256:BASE_ZIP_SHA,baseManifestSha256:BASE_MANIFEST_SHA,baseProductCommit:BASE_PRODUCT_COMMIT,entries:old,prerequisites,templateSha256:'9bf624eee23cdd51969a05e89eeb65e9d6f4cba220d80aad06ca05dd29802c09',finalized:false}));
 return {raw,manifest,old,prerequisites};
}
function sourceBinding(commit){
 assert.match(commit,/^[a-f0-9]{40}$/);
 const git=(...args)=>{const result=spawnSync('git',args,{cwd:ROOT,windowsHide:true});assert.equal(result.status,0,result.stderr.toString());return result.stdout;};
 assert.equal(git('rev-parse','--verify',commit+'^{commit}').toString().trim(),commit);
 const changed=git('diff','--name-only',BASE_PRODUCT_COMMIT,commit,'--','desktop/electron','desktop/shared','desktop/renderer','python-core/desensitizer_core','tools/mineru','tools/windows','tools/portable').toString().trim().split('\n').filter(Boolean);
 assert.deepEqual(changed.filter(path=>!['tools/mineru/integrity.py','tools/portable/build-portable.mjs'].includes(path)),[],'six-file patch cannot deliver other product-source changes');
 const paths=['tools/mineru/integrity.py','desktop/native/SidecarHost.cs','tools/windows/build-mineru-host.mjs','tools/portable/build-portable.mjs','tools/portable/profile.mjs','tools/portable/walk.mjs','tools/portable/zip-write.mjs','tools/portable/zip-read.mjs'];
 return paths.map(path=>{const raw=readFileSync(join(ROOT,path)),lf=Buffer.from(raw.toString('utf8').replaceAll('\r\n','\n'));assert.equal(hash(lf),hash(Buffer.from(git('show',commit+':'+path).toString('utf8').replaceAll('\r\n','\n'))),'source not bound to commit: '+path);git('diff','--quiet',commit,'--',path);return {path,...fingerprint(raw),lfSha256:hash(lf)};});
}
export async function writeRepairZip(archive,files){
 assert.equal(existsSync(plain(archive)),false,'delivery ZIP exists');
 for(const name of files.keys())assert.ok(!name.startsWith('/')&&!name.includes('\\')&&!name.includes(':')&&!name.split('/').some(part=>part==='..'||part==='.'||part===''),'unsafe ZIP member');
 const entries=[...files].map(([name,raw])=>({name,...measureBuffer(raw,'deflate')}));
 await writeArchive(archive,entries);
 assert.deepEqual(readCentralDirectory(archive).map(row=>row.name).sort(),[...files.keys()].sort());
 for(const [name,raw] of files){const entry=readEntry(archive,name);assert.equal(entry.sha256,hash(raw));assert.equal(entry.crcAgrees,true);assert.equal(entry.sizeAgrees,true);}
}
export async function finalize({baseRoot=DEFAULT_BASE,payloadRoot,sourceCommit}){
 assert.ok(payloadRoot,'explicit payload root required');const binding=sourceBinding(sourceCommit);
 const prepared=prepare(baseRoot),raws=new Map();
 for(const path of PATHS.slice(0,2))raws.set(path,readFileSync(plain(join(payloadRoot,path))));
 raws.set('start-portable.cmd',Buffer.from(launcherCommand(),'utf8'));raws.set('自检.cmd',Buffer.from(selfCheckCommand(),'utf8'));
 assert.deepEqual(raws.get('tools/mineru/integrity.py'),readFileSync(join(ROOT,'tools/mineru/integrity.py')));
 assert.deepEqual(raws.get('out/native/MineruHost.exe'),readFileSync(join(ROOT,'out/native/MineruHost.exe')));
 const payload=composeMetadata(prepared.manifest,raws);
 const contract={schemaVersion:1,finalized:true,purpose:PURPOSE,verificationScope:SCOPE,baseZipSha256:BASE_ZIP_SHA,productSourceCommit:sourceCommit,entries:prepared.old.map(({path,bytes,sha256})=>({path,old:{bytes,sha256},next:fingerprint(payload.get(path))})),prerequisites:prepared.prerequisites,functionalAcceptance:false,distributionAllowed:false,productionReady:false};
 for(const [path,raw] of payload)writeOwned(join(HERE,'repair-bundle/payload',path),raw);
 writeOwned(join(HERE,'repair-bundle/repair-contract.json'),jsonBytes(contract));
 const readme=Buffer.from('WB08 OCR integrity repair\r\n\r\nClose the application and related windows before running apply-repair.cmd.\r\nTarget: '+TARGET+'\r\nExpected result: APPLIED or ALREADY_APPLIED; exit code 0.\r\nIf another code appears, retain this helper and all backup directories; do not replace files manually.\r\nOnly six pinned installation files are replaced. Case data is not read or changed.\r\nThe manifest commits last. An interrupted mixed state is refused and backups are retained.\r\nThis patch does not establish target-machine, functional, distribution or production acceptance.\r\n','utf8');
 writeOwned(join(HERE,'repair-bundle/README.txt'),readme);
 const members=['apply-repair.ps1','apply-repair.cmd','repair-prerequisites.json','repair-contract.json','README.txt',...PATHS.map(path=>'payload/'+path)];
 const archive=join(HERE,'WB08-ocr-integrity-repair-'+sourceCommit.slice(0,8)+'.zip');
 await writeRepairZip(archive,new Map(members.map(name=>[name,readFileSync(join(HERE,'repair-bundle',name))])));
 sourceBinding(sourceCommit);
 const report={schemaVersion:1,status:'built-and-zip-verified',baseZipSha256:BASE_ZIP_SHA,baseManifestSha256:BASE_MANIFEST_SHA,sourceCommit,binding,archive:{path:archive,...fingerprint(readFileSync(archive))},entries:contract.entries,prerequisiteCount:prepared.prerequisites.length,targetRun:false,functionalAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false};
 writeOwned(join(HERE,'delivery-identity.json'),jsonBytes(report));return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),value=name=>{const n=args.indexOf(name);return n<0?undefined:args[n+1];};
 assert.ok(args.includes('--prepare')||args.includes('--finalize'),'explicit --prepare or --finalize required');
 if(args.includes('--finalize'))console.log(JSON.stringify(await finalize({baseRoot:value('--base-package')??DEFAULT_BASE,payloadRoot:value('--payload-root'),sourceCommit:value('--source-commit')})));
 else{const result=prepare(value('--base-package')??DEFAULT_BASE);console.log(JSON.stringify({status:'prepared-only',entries:result.old.length,prerequisites:result.prerequisites.length,finalContractCreated:false,payloadCreated:false}));}
}