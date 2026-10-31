// Fixed sealed-byte recovery of S's 8 generation + 28 residue files. No replay,
// product execution, Git repair, runtime/source recovery, deletion or retry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {win32 as p,posix} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
export const SCENE='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
const CAPSULE=MAIN+'/artifacts/WB-08/formal-g03-20261031/capsule';
export const OUTPUT_ROOT=MAIN+'/artifacts/WB-08/formal-g04-20261031/prior-failure-recovery-01';
export const TAG='SEALED_BYTE_RECOVERY_NON_ORIGINAL_IDENTITIES';
const GENERATION=p.join(SCENE,'artifacts/WB-08/RG64-20261024/generation-01'),RESIDUE=p.join(SCENE,'.t04.2-contention-FbjKjS');
const NODE=MAIN+'/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe';
const PINS={manifest:{path:CAPSULE+'/manifest.json',bytes:22702,rawSha256:'867a980558465a6fe200f72f6163afa7a0cdbbebe28fbffe4b6575e1b38612e7'},
  zip:{path:MAIN+'/artifacts/WB-08/formal-g03-20261031/WB08-G03-失败原件-20261031.zip',bytes:376420,rawSha256:'775f566466fd98479efd53a2a92f7d8af8707fe1eeecad607f1722c232127ce7'},
  absenceAudit:{path:MAIN+'/artifacts/WB-08/formal-g04-20261031/review/failure-preservation-current.json',bytes:93212,rawSha256:'4fdb0239ba53176815c0ad30f8b87e45164ad5ef0b4ee0c9ce5a103d59c4a6e0'}};
const own=fileURLToPath(import.meta.url),norm=x=>p.resolve(x).toLowerCase(),sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,code)=>{if(!ok)throw Error(code);};
const missing=file=>{try{fs.lstatSync(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
export function parseArgs(args){check(args.length===1&&['--check','--restore'].includes(args[0]),'EXPLICIT_FIXED_CHECK_OR_RESTORE');return args[0].slice(2);}
export function isDirectExecution(arg,file,realpath=fs.realpathSync.native){if(!arg)return false;try{return norm(realpath(arg))===norm(realpath(file));}catch{return false;}}
export function safeRelative(value){check(typeof value==='string'&&value&&!value.includes('\\')&&!p.isAbsolute(value),'RELATIVE_PATH');for(const part of value.split('/'))check(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f\x7f]/u.test(part)&&!/[. ]$/u.test(part)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),'PATH_COMPONENT');return value;}
export function assertPlainMeta(m){check(m.file===true&&m.link===false&&m.nlink===1,'PLAIN_INDEPENDENT_FILE');return true;}
export function assertStable(a,b){assert.deepEqual(b,a,'IDENTITY_CHANGED');}
export function assertIndependent(a,b){check(a.dev+':'+a.ino!==b.dev+':'+b.ino&&a.nlink===1&&b.nlink===1,'SHARED_FILE_IDENTITY');return true;}
export function assertFresh(s){check(Array.isArray(s.sceneEntries)&&s.sceneEntries.length===0,'OLD_SCENE_NOT_EMPTY');check(Array.isArray(s.existingTargets)&&s.existingTargets.length===0,'RESTORE_TARGET_EXISTS');check(s.outputExists===false,'RECOVERY_OUTPUT_EXISTS');return true;}
export function selectFixedPlan(m){
  check(m?.schemaVersion===1&&m.kind==='FORMAL_G03_FAILED_RAW_CAPSULE'&&m.runId==='4748b7e4-e26c-43a5-ae28-8f3f81f801c6'&&norm(m.sourceRoot)===norm(SCENE)&&m.sourceCommit==='7b59e84c4de3c500e41376752c944cc3a1739638','FIXED_HISTORICAL_MANIFEST');
  check(m.files===60&&m.bytes===1422174&&Array.isArray(m.rows)&&m.rows.length===60,'FIXED_SIXTY_MEMBERS');
  const sealed=[],restore=[],preserve=[],members=new Set(),targets=new Set(),dirs=new Set();
  for(const row of m.rows){safeRelative(row.member);check(Number.isSafeInteger(row.bytes)&&row.bytes>=0&&/^[a-f0-9]{64}$/u.test(row.rawSha256),'RAW_PIN');check(!members.has(row.member.toLowerCase()),'DUPLICATE_MEMBER');members.add(row.member.toLowerCase());
    const item={...row,sealedSource:p.join(CAPSULE,...row.member.split('/'))};sealed.push(item);
    const prefix=row.member.startsWith('generation/')?'generation/':row.member.startsWith('residual/')?'residual/':null;
    if(prefix){const relative=safeRelative(row.member.slice(prefix.length)),target=p.join(prefix==='generation/'?GENERATION:RESIDUE,...relative.split('/'));check(norm(row.source)===norm(target),'ONLY_FIXED_TWO_SOURCE_ROOTS');check(!targets.has(norm(target)),'DUPLICATE_TARGET');targets.add(norm(target));
      const logical=p.relative(SCENE,target).replaceAll('\\','/');safeRelative(logical);restore.push({...item,target,logical});let at=posix.dirname(logical);while(at!=='.'){dirs.add(at);at=posix.dirname(at);}}
    else{check((row.member.startsWith('outer/')||row.member.startsWith('prior/'))&&!norm(row.source).startsWith(norm(SCENE)+'\\'),'OTHER_TWENTY_FOUR_PRESERVE_ONLY');preserve.push(item);}
  }
  check(sealed.reduce((n,r)=>n+r.bytes,0)===1422174&&restore.length===36&&preserve.length===24&&restore.filter(r=>r.member.startsWith('generation/')).length===8&&restore.filter(r=>r.member.startsWith('residual/')).length===28,'FIXED_COUNTS');
  const bytes=restore.reduce((n,r)=>n+r.bytes,0);check(bytes===353700,'FIXED_RECOVERY_BYTES');return {sealed,restore,preserve,bytes,dirs:[...dirs].sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b))};
}
function identity(s){return {bytes:Number(s.size),dev:String(s.dev),ino:String(s.ino),mtimeNs:String(s.mtimeNs),ctimeNs:String(s.ctimeNs),nlink:Number(s.nlink)};}
function directory(dir){const s=fs.lstatSync(dir,{bigint:true});check(s.isDirectory()&&!s.isSymbolicLink()&&norm(fs.realpathSync.native(dir))===norm(dir),'PLAIN_DIRECTORY:'+dir);return identity(s);}
function parents(dir){let at=p.resolve(dir);for(;;){directory(at);const next=p.dirname(at);if(next===at)break;at=next;}}
function readRaw(file,pin){parents(p.dirname(file));const s=fs.lstatSync(file,{bigint:true});assertPlainMeta({file:s.isFile(),link:s.isSymbolicLink(),nlink:Number(s.nlink)});check(norm(fs.realpathSync.native(file))===norm(file),'REALPATH_ESCAPE');const before=identity(s),raw=fs.readFileSync(file);assertStable(before,identity(fs.lstatSync(file,{bigint:true})));const rawSha256=sha(raw);if(pin)check(raw.length===pin.bytes&&rawSha256===pin.rawSha256,'RAW_PIN_MISMATCH:'+file);return {raw,identity:before,bytes:raw.length,rawSha256};}
function pinRecord(file,value){return {path:file,bytes:value.bytes,rawSha256:value.rawSha256,identity:value.identity};}
function inspect(){
  parents(SCENE);parents(p.dirname(OUTPUT_ROOT));const rootIdentity=directory(SCENE),pinned={};for(const [name,pin]of Object.entries(PINS))pinned[name]=pinRecord(pin.path,readRaw(pin.path,pin));
  const plan=selectFixedPlan(JSON.parse(readRaw(PINS.manifest.path,PINS.manifest).raw));
  assertFresh({sceneEntries:fs.readdirSync(SCENE),existingTargets:plan.restore.filter(r=>!missing(r.target)).map(r=>r.target),outputExists:!missing(OUTPUT_ROOT)});
  const sealed=plan.sealed.map(row=>pinRecord(row.sealedSource,readRaw(row.sealedSource,row))),preserved=plan.preserve.map(row=>pinRecord(row.source,readRaw(row.source,row)));
  const driver=pinRecord(own,readRaw(own));return {plan,rootIdentity,pinned,sealed,preserved,driver};
}
function writeNew(name,value){safeRelative(name);check(!name.includes('/'),'RECORD_NAME');parents(OUTPUT_ROOT);const raw=Buffer.from(JSON.stringify(value,null,2)+'\n'),file=p.join(OUTPUT_ROOT,name),fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}check(readRaw(file).raw.equals(raw),'RECORD_READBACK');}
function currentFiles(){const files=[],dirs=[];function walk(relative){const dir=relative?p.join(SCENE,...relative.split('/')):SCENE;directory(dir);for(const name of fs.readdirSync(dir)){safeRelative(name);const logical=relative?relative+'/'+name:name,full=p.join(SCENE,...logical.split('/')),st=fs.lstatSync(full);check(!st.isSymbolicLink(),'RESTORED_LINK');if(st.isDirectory()){dirs.push(logical);walk(logical);}else{check(st.isFile(),'RESTORED_NONFILE');files.push(logical);}}}walk('');return {files:files.sort(),dirs:dirs.sort()};}
function adapter(){const rows=[];let lastAttemptedMember=null;return {
  inspect,
  recheck(before){const after=inspect();assertStable(before,after);},
  createOutput(){fs.mkdirSync(OUTPUT_ROOT);},
  claim(before){writeNew('claim.json',{kind:'FIXED_PRIOR_FAILURE_BYTE_RECOVERY_CLAIM_NOT_G',status:TAG,scene:SCENE,files:36,bytes:353700,provenance:PINS,driver:before.driver,originalIdentitiesPreserved:false,claimedAt:new Date().toISOString(),GCount:0,NativeCount:0});},
  save:writeNew,
  failureContext(){return {lastAttemptedMember,verifiedFiles:rows.length,scene:SCENE};},
  restore(before){const known=new Map(before.sealed.map(r=>[norm(r.path),r]));for(const relative of before.plan.dirs){const dir=p.join(SCENE,...relative.split('/'));parents(p.dirname(dir));fs.mkdirSync(dir);}
    for(const row of before.plan.restore){lastAttemptedMember=row.member;const a=readRaw(row.sealedSource,row);assertStable(known.get(norm(row.sealedSource)).identity,a.identity);parents(p.dirname(row.target));fs.copyFileSync(row.sealedSource,row.target,fs.constants.COPYFILE_EXCL);
      const source=readRaw(row.sealedSource,row),target=readRaw(row.target,row);assertStable(a.identity,source.identity);assertIndependent(source.identity,target.identity);rows.push({member:row.member,target:row.target,bytes:row.bytes,rawSha256:row.rawSha256,sealedSource:pinRecord(row.sealedSource,source),newTarget:pinRecord(row.target,target)});}
    return rows;},
  verify(before,copied){check(copied.length===36&&copied.reduce((n,r)=>n+r.bytes,0)===353700,'FINAL_RESTORED_COUNT');const actual=currentFiles();assert.deepEqual(actual.files,before.plan.restore.map(r=>r.logical).sort(),'EXACT_RESTORED_FILES');assert.deepEqual(actual.dirs,[...before.plan.dirs].sort(),'EXACT_RESTORED_DIRECTORIES');
    for(const pin of [...before.sealed,...before.preserved,...Object.values(before.pinned),before.driver]){const v=readRaw(pin.path,pin);assertStable(pin.identity,v.identity);}for(const row of copied){const v=readRaw(row.target,row);assertStable(row.newTarget.identity,v.identity);}
    const rootAfter=directory(SCENE);check(rootAfter.dev===before.rootIdentity.dev&&rootAfter.ino===before.rootIdentity.ino,'OLD_ROOT_REPLACED');
    return {schemaVersion:1,status:TAG,scene:SCENE,files:36,bytes:353700,rows:copied,createdDirectories:before.plan.dirs.map(relative=>({relative,path:p.join(SCENE,...relative.split('/')),identity:directory(p.join(SCENE,...relative.split('/')))})),rootBefore:before.rootIdentity,rootAfter,
      provenance:PINS,sealed60Unchanged:true,existingOriginal24Unchanged:true,all60OriginalLocationsRawMatchNow:true,originalIdentitiesPreserved:false,historicalGapRemainsRecorded:true,continuousRetentionClaimed:false,GitMetadataRestored:false,productSourceOrRuntimeRestored:false,scratchExecutablesAreEvidenceOnly:true,automaticRetry:false,oldRecordsOverwritten:false,NativeCount:0,GCount:0,UICount:0,fullCount:0};}
};}
export async function performRecovery(io){const before=await io.inspect();await io.recheck(before);io.createOutput();try{io.claim(before);const copied=await io.restore(before),receipt=await io.verify(before,copied);check(receipt.status===TAG,'NON_ORIGINAL_TAG_REQUIRED');io.save('receipt.json',receipt);return receipt;}catch(error){try{io.save('failure.json',{status:'SEALED_BYTE_RECOVERY_FAILED_PARTIAL_NO_RETRY',message:error.message,...(io.failureContext?.()??{}),originalIdentitiesPreserved:false,automaticRetry:false,oldRecordsOverwritten:false,NativeCount:0,GCount:0,UICount:0,fullCount:0});}catch(e){error.failureRecordError=e.message;}throw error;}}
function invocation(){check(process.platform==='win32'&&process.versions.node==='24.19.0'&&norm(fs.realpathSync.native(process.execPath))===norm(NODE)&&sha(fs.readFileSync(NODE))==='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237','PINNED_NODE');check(process.execArgv.length===0&&!process.env.NODE_TEST_CONTEXT,'NO_TEST_OR_NODE_HOOK');for(const key of ['NODE_OPTIONS','NODE_PATH','NODE_REPL_EXTERNAL_MODULE','NODE_V8_COVERAGE','NODE_COMPILE_CACHE'])check(!process.env[key],'NO_AMBIENT_NODE_HOOK');}
export async function main(args){const mode=parseArgs(args);invocation();if(mode==='check'){const v=inspect();console.log(JSON.stringify({status:'FIXED_S36_RECOVERY_CHECKED_NO_WRITES',restoreFiles:v.plan.restore.length,preserveFiles:v.plan.preserve.length,bytes:v.plan.bytes,originalIdentitiesWillNotBePreserved:true,provenance:PINS,restored:false,GCount:0,NativeCount:0}));return;}const result=await performRecovery(adapter());console.log(JSON.stringify({status:result.status,files:result.files,bytes:result.bytes,outputRoot:OUTPUT_ROOT,NativeCount:0,GCount:0}));}
if(isDirectExecution(process.argv[1],own))main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({status:'FAILED_NO_RETRY',message:error.message,failureRecordError:error.failureRecordError??null,NativeCount:0,GCount:0}));process.exitCode=1;});
