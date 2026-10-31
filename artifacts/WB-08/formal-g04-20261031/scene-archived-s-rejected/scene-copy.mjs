// Fixed G04 input preparation only. No product/Native host/model/G/build/install/delete/retry.
// Pure path/exact/stability guards and the copy/prehash/posthash sequence follow the reviewed
// closeout/recovery/restore-runtime.mjs, SHA 0a0648205598f7176bb96c4883e882d8bb643ae1a7d3a4b711947b4c5b1e8dc0.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DONOR_KIND,readArchivedDonorProvenance,getArchivedDonorProvenanceHelperPin,assertSameArchivedDonorProvenance} from './archived-donor-provenance.mjs';

const p=path.win32;
export const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
export const DONOR_ROOT='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
export const TARGET_ROOT='E:/CodexData/Projects/WB08G04-20261031';
export const TARGET_HEAD='22642772a40daa7119657db4a26029c430c7acb0';
export const OUTPUT_ROOT=MAIN+'/artifacts/WB-08/formal-g04-20261031/runtime-copy-01';
const DONOR_HEAD='7b59e84c4de3c500e41376752c944cc3a1739638';
const CLOSED_ROOT=MAIN+'/artifacts/WB-08/closeout-20261031/recovery/runtime-restored-01';
const PINS={manifest:{path:CLOSED_ROOT+'/raw-manifest.json',bytes:21553020,rawSha256:'88df8ace64ff10ba3b35aade281fc1ca85068bfdec94091cb745b5a5e9517056'},
  directories:{path:CLOSED_ROOT+'/original-directories.json',bytes:8034184,rawSha256:'ed3f5fa8016ca9f1b14b5072e64b0c142a01d9a3bdbf83296fceabcc92705944'},
  validation:{path:CLOSED_ROOT+'/validation.json',bytes:3961,rawSha256:'85842149e3dec71edf3634e0cb868cf0e61296fe233c1be7a8bd4cbc712d36b1'}};
export const EXPECTED=[['python',35,22501299,0],['markitdown-0.1.7',4211,189289963,490],['markitdown-wheelhouse',35,71240144,0],['mineru-3.4.5-cpu',25764,3230830454,2764],['mineru-artifacts',99,2606212526,2]];
const NODE=MAIN+'/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe';
const GIT='E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
const SCOPES=['desktop','python-core','tests','tools','contracts','references','templates','package.json','pnpm-lock.yaml'];
const norm=x=>p.resolve(x).toLowerCase(),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const missing=file=>{try{fs.lstatSync(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};

export function parseArgs(args){check(args.length===1&&['--check','--copy'].includes(args[0]),'EXPLICIT_CHECK_OR_COPY_ONLY');return args[0].slice(2);}
export function isDirectExecution(arg,own,realpath=fs.realpathSync.native){if(!arg)return false;try{return norm(realpath(arg))===norm(realpath(own));}catch{return false;}}
export function safeRelative(value){
  check(typeof value==='string'&&value.length>0&&!value.includes('\\')&&!p.isAbsolute(value),'PATH_RELATIVE');
  for(const part of value.split('/'))check(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/u.test(part)&&!/[. ]$/u.test(part)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),'PATH_COMPONENT');
  return value;
}
export function checkedDestination(root,relative){safeRelative(relative);const result=p.resolve(root,...relative.split('/'));check(norm(result).startsWith(norm(root)+'\\'),'PATH_ESCAPE');return result;}
export function assertExact(actual,expected,label='inventory'){
  for(const values of [actual,expected])check(Array.isArray(values)&&new Set(values.map(x=>x.toLowerCase())).size===values.length,'DUPLICATE:'+label);
  assert.deepEqual(actual.map(x=>x.toLowerCase()).sort(),expected.map(x=>x.toLowerCase()).sort(),'EXACT:'+label);
}
export function assertStable(a,b){check(JSON.stringify(a)===JSON.stringify(b),'IDENTITY_CHANGED');}
export function assertSealedDonorIdentity(a,b){const withoutCtime=({ctimeNs,...rest})=>rest;assertStable(withoutCtime(a),withoutCtime(b));}
function identity(s){return {bytes:Number(s.size),dev:String(s.dev),ino:String(s.ino),mtimeNs:String(s.mtimeNs),ctimeNs:String(s.ctimeNs),nlink:Number(s.nlink),kind:'file'};}

export function describeRuntime(manifest,original){
  check(manifest?.schemaVersion===1&&Array.isArray(manifest.files)&&Array.isArray(original),'CLOSED_COLLECTIONS');
  check(original.length===4&&original.every(x=>typeof x.name==='string')&&new Set(original.map(x=>x.name)).size===4&&EXPECTED.slice(0,4).every(([name])=>original.some(x=>x.name===name)),'ORIGINAL_ROOT_SET');
  const members=manifest.files;check(members.length===30144&&members.reduce((n,x)=>n+x.bytes,0)===6120074386,'RUNTIME_TOTALS');
  assertExact(members.map(x=>x.logical),members.map(x=>x.logical),'closed unique files');
  for(const row of members){safeRelative(row.logical);check(row.logical.startsWith('.runtime/')&&Number.isSafeInteger(row.bytes)&&row.bytes>=0&&/^[a-f0-9]{64}$/u.test(row.rawSha256),'MEMBER_PIN');
    check(row.bytes!==0||row.rawSha256==='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855','EMPTY_HASH');
    const i=row.targetIdentity;check(i?.kind==='file'&&i.nlink===1&&i.bytes===row.bytes&&['dev','ino','mtimeNs','ctimeNs'].every(k=>typeof i[k]==='string'&&/^\d+$/u.test(i[k])),'SEALED_TARGET_IDENTITY');}
  const roots=EXPECTED.map(([name,files,bytes,directories])=>{
    const prefix='.runtime/'+name+'/',rows=members.filter(x=>x.logical.startsWith(prefix));
    check(rows.length===files&&rows.reduce((n,x)=>n+x.bytes,0)===bytes,'ROOT_TOTALS:'+name);
    const fileNames=rows.map(x=>x.logical.slice(prefix.length)),found=original.filter(x=>x.name===name);let dirs,directoryEvidence='sealed-original-directory-inventory';
    if(name==='mineru-artifacts'&&found.length===0){const parents=new Set();for(const file of fileNames){let at=path.posix.dirname(file);while(at!=='.'){parents.add(at);at=path.posix.dirname(at);}}dirs=[...parents].sort();directoryEvidence='sealed-validation-count-and-member-parents';}
    else{check(found.length===1&&Array.isArray(found[0].dirs),'DIRECTORIES:'+name);dirs=[...found[0].dirs];}
    check(dirs.length===directories,'DIRECTORIES:'+name);assertExact(dirs,dirs,'closed dirs '+name);
    const dirSet=new Set(dirs.map(x=>x.toLowerCase()));
    for(const name of [...dirs,...fileNames]){safeRelative(name);let parent=path.posix.dirname(name);while(parent!=='.'){check(dirSet.has(parent.toLowerCase()),'MISSING_PARENT_DIRECTORY');parent=path.posix.dirname(parent);}}
    check(!fileNames.some(x=>dirSet.has(x.toLowerCase())),'FILE_DIRECTORY_COLLISION');
    return {name,files,bytes,directories,directoryEvidence,rows,fileNames,dirs:dirs.sort()};
  });
  check(roots.reduce((n,x)=>n+x.files,0)===members.length,'UNEXPECTED_RUNTIME_ROOT');
  return {files:30144,bytes:6120074386,pins99:99,roots};
}
function plain(file,kind){const s=fs.lstatSync(file,{bigint:true});check(!s.isSymbolicLink(),'REPARSE:'+file);check(kind==='directory'?s.isDirectory():s.isFile(),'NOT_PLAIN:'+file);if(kind==='file')check(s.nlink===1n,'HARDLINK:'+file);check(norm(fs.realpathSync.native(file))===norm(file),'REALPATH_ESCAPE:'+file);return s;}
function ancestors(directory){let at=p.resolve(directory);for(;;){plain(at,'directory');const parent=p.dirname(at);if(parent===at)break;at=parent;}}
export function inventory(root){ancestors(root);const files=[],dirs=[];function walk(relative){const directory=relative?checkedDestination(root,relative):root;for(const name of fs.readdirSync(directory)){safeRelative(name);const rel=relative?relative+'/'+name:name,full=checkedDestination(root,rel),s=fs.lstatSync(full,{bigint:true});check(!s.isSymbolicLink(),'REPARSE:'+full);if(s.isDirectory()){plain(full,'directory');dirs.push(rel);walk(rel);}else{plain(full,'file');files.push(rel);}}}walk('');return {files:files.sort(),dirs:dirs.sort()};}
export async function hashStable(file,expectedIdentity){
  ancestors(p.dirname(file));const before=identity(plain(file,'file'));if(expectedIdentity)assertStable(expectedIdentity,before);
  const handle=await fs.promises.open(file,'r');let rawSha256;
  try{assertStable(before,identity(await handle.stat({bigint:true})));const h=createHash('sha256');for await(const chunk of handle.createReadStream({autoClose:false}))h.update(chunk);rawSha256=h.digest('hex');assertStable(before,identity(await handle.stat({bigint:true})));}finally{await handle.close();}
  assertStable(before,identity(plain(file,'file')));return {identity:before,rawSha256};
}
export async function copyPinnedOne(source,target,row,sourceIdentity){
  ancestors(p.dirname(source));ancestors(p.dirname(target));assertStable(sourceIdentity,identity(plain(source,'file')));
  fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
  const a=await hashStable(source,sourceIdentity),b=await hashStable(target);
  check(a.rawSha256===row.rawSha256&&b.rawSha256===row.rawSha256&&a.identity.bytes===row.bytes&&b.identity.bytes===row.bytes,'POST_COPY_HASH:'+row.logical);
  check(a.identity.dev+':'+a.identity.ino!==b.identity.dev+':'+b.identity.ino,'TARGET_NOT_INDEPENDENT');
  return {logical:row.logical,bytes:row.bytes,rawSha256:row.rawSha256,sourceIdentity:a.identity,targetIdentity:b.identity};
}
export async function performCopy(plan,io){
  io.assertFresh();const before=await io.prehash(plan);await io.assertBeforeWrite(plan,before);io.createOutput();
  try{io.claim(plan,before);await io.copy(plan,before);const receipt=await io.verify(plan,before);io.save('receipt.json',receipt);return receipt;}
  catch(error){try{io.save('failure.json',{schemaVersion:1,status:'FAILED_PARTIAL_NO_RETRY',...(io.failureContext?.()??{}),code:error.code??null,message:error.message,partialTargetMayExist:true,automaticRetry:false,oldReceiptsOverwritten:false,NativeCount:0,modelCount:0,GCount:0,UICount:0,fullCount:0});}catch(e){error.failureRecordError=e.message;}throw error;}
}
function pinRead(pin){ancestors(p.dirname(pin.path));const before=identity(plain(pin.path,'file')),raw=fs.readFileSync(pin.path);assertStable(before,identity(plain(pin.path,'file')));check(raw.length===pin.bytes&&sha(raw)===pin.rawSha256,'PIN_MISMATCH:'+pin.path);return raw;}
function saveNew(name,value){safeRelative(name);check(!name.includes('/'),'OUTPUT_MEMBER');const raw=Buffer.from(JSON.stringify(value,null,2)+'\n'),file=p.join(OUTPUT_ROOT,name),fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return {path:file,bytes:raw.length,rawSha256:sha(raw)};}
function safeEnv(){const env={...process.env};for(const key of Object.keys(env))if(/^(GIT_|NODE_)/iu.test(key))delete env[key];return env;}
function gitState(root,expected){const env=safeEnv(),run=args=>execFileSync(GIT,['-c','maintenance.auto=false','-c','gc.auto=0','--no-optional-locks','-C',root,...args],{env,encoding:'utf8',windowsHide:true}).trim();
  const head=run(['rev-parse','HEAD']);check(head===expected,'SOURCE_HEAD:'+root);check(norm(run(['rev-parse','--show-toplevel']))===norm(root),'SOURCE_ROOT');run(['diff','--quiet','HEAD','--',...SCOPES]);check(run(['ls-files','--others','--exclude-standard','--',...SCOPES])==='','UNTRACKED_SOURCE');return {root,head,businessClean:true};}
function rejectReparse(roots){
  const quote=x=>"'"+x.replaceAll("'","''")+"'",ps='C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
  const code="$ErrorActionPreference='Stop';$todo=[Collections.Generic.Stack[string]]::new();@("+roots.map(quote).join(',')+")|ForEach-Object{$todo.Push($_)};while($todo.Count){$v=$todo.Pop();$a=[IO.File]::GetAttributes($v);if(($a-band[IO.FileAttributes]::ReparsePoint)-ne 0){throw ('REPARSE:'+ $v)};if(($a-band[IO.FileAttributes]::Directory)-ne 0){foreach($x in [IO.Directory]::EnumerateFileSystemEntries($v)){$todo.Push($x)}}}";
  execFileSync(ps,['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',maxBuffer:1024*1024});
}
function assertFresh(){ancestors(TARGET_ROOT);ancestors(p.dirname(OUTPUT_ROOT));check(missing(p.join(TARGET_ROOT,'.runtime')),'TARGET_RUNTIME_EXISTS');check(missing(OUTPUT_ROOT),'OUTPUT_COLLISION');}
function donorArchive(){const donorProvenanceHelperPin=getArchivedDonorProvenanceHelperPin(),donorProvenance=readArchivedDonorProvenance();assertStable(donorProvenanceHelperPin,getArchivedDonorProvenanceHelperPin());return {donorProvenance,donorProvenanceHelperPin};}
function assertDonorUnchanged(before){const current=donorArchive();assertStable(before.donorProvenanceHelperPin,current.donorProvenanceHelperPin);assertSameArchivedDonorProvenance(before.donorProvenance,current.donorProvenance);}
function loadPlan(){
  check(/^[a-f0-9]{40}$/u.test(TARGET_HEAD),'FINAL_TARGET_HEAD_NOT_BOUND');
  check(process.platform==='win32'&&process.arch==='x64'&&process.versions.node==='24.19.0'&&norm(fs.realpathSync.native(process.execPath))===norm(NODE),'PINNED_NODE_REQUIRED');
  check(process.execArgv.length===0&&!process.env.NODE_TEST_CONTEXT,'NO_TEST_OR_NODE_ARGS');for(const key of ['NODE_OPTIONS','NODE_PATH','NODE_REPL_EXTERNAL_MODULE','NODE_V8_COVERAGE','NODE_COMPILE_CACHE'])check(!process.env[key],'AMBIENT_NODE_HOOK');
  check(sha(fs.readFileSync(NODE))==='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237','NODE_RAW_PIN');check(sha(fs.readFileSync(GIT))==='c53279919fdea03474bb23b465b3a82287157491f1bd69a5eb82dd9831582333','GIT_RAW_PIN');
  assertFresh();ancestors(DONOR_ROOT);const donor=donorArchive(),targetBefore=gitState(TARGET_ROOT,TARGET_HEAD);
  const manifest=JSON.parse(pinRead(PINS.manifest)),original=JSON.parse(pinRead(PINS.directories)),validation=JSON.parse(pinRead(PINS.validation));
  check(validation.sourceCommit===DONOR_HEAD&&norm(validation.targetRoot)===norm(DONOR_ROOT)&&validation.files===30144&&validation.bytes===6120074386&&validation.pins99===99&&validation.rawManifest.rawSha256===PINS.manifest.rawSha256&&validation.originalDirectories.rawSha256===PINS.directories.rawSha256,'OLD_RECEIPT_PROVENANCE');
  const plan=describeRuntime(manifest,original);for(const root of plan.roots){const proof=validation.roots.filter(x=>x.name===root.name);check(proof.length===1&&proof[0].files===root.files&&proof[0].bytes===root.bytes&&proof[0].directories===root.directories&&proof[0].sourceStable===true&&proof[0].targetPlainAndIndependent===true,'SEALED_ROOT_PROVENANCE');}
  rejectReparse([p.join(DONOR_ROOT,'.runtime')]);assertExact(fs.readdirSync(p.join(DONOR_ROOT,'.runtime')),EXPECTED.map(x=>x[0]),'donor runtime roots');
  const currentSources=[];for(const root of plan.roots){const inv=inventory(p.join(DONOR_ROOT,'.runtime',root.name));assertExact(inv.files,root.fileNames,root.name+' donor files');assertExact(inv.dirs,root.dirs,root.name+' donor dirs');
    for(const row of root.rows){const current=identity(plain(checkedDestination(DONOR_ROOT,row.logical),'file'));assertSealedDonorIdentity(row.targetIdentity,current);currentSources.push({logical:row.logical,identity:current});}}
  return {...plan,...donor,targetBefore,currentSources,provenance:PINS};
}
function adapter(){const rows=[];let lastAttemptedLogical=null,donorAtClaim=null;return {
  assertFresh,
  failureContext(){return {donorRoot:DONOR_ROOT,donorRole:DONOR_KIND,donorHistoricalHead:DONOR_HEAD,...(donorAtClaim??{}),targetRoot:TARGET_ROOT,targetHead:TARGET_HEAD,lastAttemptedLogical,verifiedCopiedFiles:rows.length};},
  async prehash(plan){const pinned=new Map(plan.roots.flatMap(r=>r.rows).map(x=>[x.logical,x]));for(const row of plan.currentSources){const expected=pinned.get(row.logical);const result=await hashStable(checkedDestination(DONOR_ROOT,row.logical),row.identity);check(result.rawSha256===expected.rawSha256&&result.identity.bytes===expected.bytes,'SOURCE_HASH:'+row.logical);}return {currentSources:plan.currentSources,donorProvenance:plan.donorProvenance,donorProvenanceHelperPin:plan.donorProvenanceHelperPin,targetBefore:plan.targetBefore,sourceSnapshotSha256:sha(Buffer.from(JSON.stringify(plan.currentSources)))};},
  assertBeforeWrite(plan,before){assertFresh();for(const pin of Object.values(PINS))pinRead(pin);assertDonorUnchanged(before);assertStable(before.targetBefore,gitState(TARGET_ROOT,TARGET_HEAD));for(const row of before.currentSources)assertStable(row.identity,identity(plain(checkedDestination(DONOR_ROOT,row.logical),'file')));rejectReparse([p.join(DONOR_ROOT,'.runtime')]);},
  createOutput(){fs.mkdirSync(OUTPUT_ROOT);},
  claim(plan,before){donorAtClaim={donorProvenance:before.donorProvenance,donorProvenanceHelperPin:before.donorProvenanceHelperPin};saveNew('claim.json',{schemaVersion:1,kind:'G04_RUNTIME_COPY_ONCE_CLAIM_NOT_G',donorRoot:DONOR_ROOT,donorRole:DONOR_KIND,donorHistoricalHead:DONOR_HEAD,...donorAtClaim,targetRoot:TARGET_ROOT,targetHead:TARGET_HEAD,files:plan.files,bytes:plan.bytes,sourceSnapshotSha256:before.sourceSnapshotSha256,provenance:PINS,claimedAtUtc:new Date().toISOString(),NativeCount:0,modelCount:0,GCount:0,UICount:0,fullCount:0});},
  save:saveNew,
  async copy(plan,before){fs.mkdirSync(p.join(TARGET_ROOT,'.runtime'));const prior=new Map(before.currentSources.map(x=>[x.logical,x.identity]));
    for(const root of plan.roots){const target=p.join(TARGET_ROOT,'.runtime',root.name);fs.mkdirSync(target);for(const dir of [...root.dirs].sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b)))fs.mkdirSync(checkedDestination(target,dir));
      for(const row of root.rows){lastAttemptedLogical=row.logical;rows.push(await copyPinnedOne(checkedDestination(DONOR_ROOT,row.logical),checkedDestination(TARGET_ROOT,row.logical),row,prior.get(row.logical)));}console.log(JSON.stringify({phase:'copied-and-posthashed',root:root.name,files:root.files,NativeCount:0,GCount:0}));}},
  async verify(plan,before){rejectReparse([p.join(DONOR_ROOT,'.runtime'),p.join(TARGET_ROOT,'.runtime')]);assertExact(fs.readdirSync(p.join(TARGET_ROOT,'.runtime')),EXPECTED.map(x=>x[0]),'target runtime roots');
    for(const root of plan.roots)for(const base of [DONOR_ROOT,TARGET_ROOT]){const inv=inventory(p.join(base,'.runtime',root.name));assertExact(inv.files,root.fileNames,'final files '+root.name);assertExact(inv.dirs,root.dirs,'final dirs '+root.name);}
    check(rows.length===30144,'FINAL_MEMBER_COUNT');for(const row of rows){assertStable(row.sourceIdentity,identity(plain(checkedDestination(DONOR_ROOT,row.logical),'file')));assertStable(row.targetIdentity,identity(plain(checkedDestination(TARGET_ROOT,row.logical),'file')));}
    assertDonorUnchanged(before);assertStable(before.targetBefore,gitState(TARGET_ROOT,TARGET_HEAD));for(const pin of Object.values(PINS))pinRead(pin);
    const rawManifest=saveNew('raw-manifest.json',{schemaVersion:1,files:rows});
    return {schemaVersion:1,status:'G04_RUNTIME_SCENE_INDEPENDENT_RAW_COPY_VERIFIED_NO_EXECUTION',donorRoot:DONOR_ROOT,donorRole:DONOR_KIND,donorHistoricalHead:DONOR_HEAD,donorProvenance:before.donorProvenance,donorProvenanceHelperPin:before.donorProvenanceHelperPin,targetRoot:TARGET_ROOT,targetHead:TARGET_HEAD,files:30144,bytes:6120074386,pins99:99,roots:plan.roots.map(({rows,fileNames,dirs,...r})=>({...r,sourceStable:true,targetPlainAndIndependent:true})),rawManifest,provenance:PINS,sourceSnapshotSha256:before.sourceSnapshotSha256,sourcePrehashVerified:true,sourcePosthashVerified:true,targetPosthashVerified:true,sourceBeforeAfterStable:true,targetPlainIndependent:true,lastAttemptedLogical,automaticRetry:false,oldReceiptsOverwritten:false,NativeCount:0,modelCount:0,GCount:0,UICount:0,fullCount:0};}
};}
export async function main(args){const mode=parseArgs(args),plan=loadPlan();if(mode==='check'){console.log(JSON.stringify({status:'G04_RUNTIME_METADATA_CHECKED_PAYLOAD_NOT_REHASHED',donorRoot:DONOR_ROOT,donorRole:DONOR_KIND,donorHistoricalHead:DONOR_HEAD,donorProvenanceHelperPin:plan.donorProvenanceHelperPin,donorArchiveSnapshotSha256:plan.donorProvenance.currentSnapshotSha256,targetRoot:TARGET_ROOT,targetHead:TARGET_HEAD,files:plan.files,bytes:plan.bytes,pins99:99,roots:plan.roots.map(({rows,fileNames,dirs,...r})=>r),provenance:PINS,copyOccurred:false,rawPayloadHashRepeated:false,NativeCount:0,modelCount:0,GCount:0,UICount:0,fullCount:0}));return;}
  const receipt=await performCopy(plan,adapter());console.log(JSON.stringify({status:receipt.status,files:receipt.files,bytes:receipt.bytes,rawManifest:receipt.rawManifest,NativeCount:0,GCount:0}));}
const own=fileURLToPath(import.meta.url);
if(isDirectExecution(process.argv[1],own))main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({status:'FAILED_NO_RETRY',code:error.code??null,message:error.message,partialTargetMayExist:true,NativeCount:0,GCount:0}));process.exitCode=1;});
