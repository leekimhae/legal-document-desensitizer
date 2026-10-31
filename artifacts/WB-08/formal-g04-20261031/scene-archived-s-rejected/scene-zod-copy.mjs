// Fixed Zod input copy, not an installer. Inert import; no product, package code,
// Native host, model, G, UI, build, network, deletion, overwrite or automatic retry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {win32 as p,posix} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {MAIN,DONOR_ROOT,TARGET_ROOT,TARGET_HEAD,hashStable,copyPinnedOne,performCopy,inventory,safeRelative,assertExact,assertStable,isDirectExecution} from './scene-copy.mjs';
import {DONOR_KIND,readArchivedDonorProvenance,getArchivedDonorProvenanceHelperPin,assertSameArchivedDonorProvenance} from './archived-donor-provenance.mjs';

export const DONOR_SOURCE_ROOT=DONOR_ROOT,TARGET_SOURCE_ROOT=TARGET_ROOT;
export const OUTPUT_ROOT=MAIN+'/artifacts/WB-08/formal-g04-20261031/zod-copy-01';
const SOURCE_ZOD=p.join(DONOR_ROOT,'node_modules/zod'),TARGET_ZOD=p.join(TARGET_ROOT,'node_modules/zod');
const ORIGINAL_CACHE=p.join(MAIN,'node_modules/.pnpm/zod@4.5.4/node_modules/zod');
const OLD={path:MAIN+'/artifacts/WB-08/closeout-20261031/recovery/executable-restore-01/continuation-01/zod-copy.json',bytes:781894,rawSha256:'55257da6b931d81e2a1387cf725e694adbacc7de19a526f5d566b3370f38c997'};
const DONOR_HEAD='7b59e84c4de3c500e41376752c944cc3a1739638';
const NODE=MAIN+'/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe';
const GIT='E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
const SCOPES=['desktop','python-core','tests','tools','contracts','references','templates','package.json','pnpm-lock.yaml'];
const norm=x=>p.resolve(x).toLowerCase(),sha=b=>createHash('sha256').update(b).digest('hex'),check=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const missing=file=>{try{fs.lstatSync(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};

export function parseArgs(args){check(args.length===1&&['--check','--copy'].includes(args[0]),'EXPLICIT_FIXED_CHECK_OR_COPY');return args[0].slice(2);}
export function describeZod(proof){
  check(Array.isArray(proof)&&proof.length===828,'ZOD_FILE_COUNT');const rows=[],dirs=new Set(),names=[];let bytes=0;
  for(const old of proof){const relative=safeRelative(old.relative),source=old.source,target=old.target;names.push(relative);
    check(source&&target&&Number.isSafeInteger(target.bytes)&&target.bytes>=0&&/^[a-f0-9]{64}$/u.test(target.rawSha256)&&source.bytes===target.bytes&&source.rawSha256===target.rawSha256,'ZOD_HISTORICAL_RAW_PROOF');
    check(norm(target.path)===norm(p.join(SOURCE_ZOD,relative)),'ZOD_DONOR_PATH');check(norm(source.path)===norm(p.join(ORIGINAL_CACHE,relative)),'ZOD_CACHE_PATH');
    const i=target.identity;check(i&&i.nlink===1&&i.bytes===target.bytes&&['dev','ino'].every(k=>typeof i[k]==='string'&&/^\d+$/u.test(i[k]))&&Number.isFinite(i.mtimeMs),'ZOD_SEALED_IDENTITY');
    rows.push({relative,logical:'node_modules/zod/'+relative,bytes:target.bytes,rawSha256:target.rawSha256,sealedDonorIdentity:i});bytes+=target.bytes;
    let parent=posix.dirname(relative);while(parent!=='.'){dirs.add(parent);parent=posix.dirname(parent);}
  }
  assertExact(names,names,'Zod unique members');const directoryNames=[...dirs].sort();assertExact(directoryNames,directoryNames,'Zod unique directories');
  check(!names.some(x=>dirs.has(x)),'ZOD_FILE_DIRECTORY_COLLISION');check(bytes===5797652&&dirs.size===29&&names.includes('package.json'),'ZOD_TOTALS');
  return {files:828,bytes,rows,dirs:directoryNames,fileNames:names.sort()};
}
function validIdentity(i,bytes){return i?.kind==='file'&&i.nlink===1&&i.bytes===bytes&&['dev','ino','mtimeNs','ctimeNs'].every(k=>typeof i[k]==='string'&&/^\d+$/u.test(i[k]));}
export function makeZodReceipt(files,head,donorProvenance,donorProvenanceHelperPin){
  check(/^[a-f0-9]{40}$/u.test(head??'')&&Array.isArray(files)&&files.length===828&&files.reduce((n,x)=>n+x.bytes,0)===5797652,'ZOD_RECEIPT_COUNT_OR_HEAD');
  assertExact(files.map(x=>x.relative),files.map(x=>x.relative),'Zod receipt unique');
  for(const row of files){safeRelative(row.relative);check(norm(row.source.path)===norm(p.join(SOURCE_ZOD,row.relative))&&norm(row.target.path)===norm(p.join(TARGET_ZOD,row.relative)),'ZOD_RECEIPT_SCOPE');
    check(row.source.bytes===row.bytes&&row.target.bytes===row.bytes&&row.source.rawSha256===row.rawSha256&&row.target.rawSha256===row.rawSha256&&/^[a-f0-9]{64}$/u.test(row.rawSha256),'ZOD_RECEIPT_RAW');
    check(validIdentity(row.source.identity,row.bytes)&&validIdentity(row.target.identity,row.bytes)&&row.source.identity.dev+':'+row.source.identity.ino!==row.target.identity.dev+':'+row.target.identity.ino,'ZOD_RECEIPT_INDEPENDENCE');}
  assertSameArchivedDonorProvenance(donorProvenance,donorProvenance);
  check(norm(donorProvenanceHelperPin?.path??'')===norm(MAIN+'/artifacts/WB-08/formal-g04-20261031/archived-donor-provenance.mjs')&&Number.isSafeInteger(donorProvenanceHelperPin.bytes)&&donorProvenanceHelperPin.bytes>0&&/^[a-f0-9]{64}$/u.test(donorProvenanceHelperPin.rawSha256),'ZOD_ARCHIVE_HELPER_PIN');
  return {schemaVersion:1,status:'G04_ZOD_INDEPENDENT_RAW_COPY_VERIFIED_NO_EXECUTION',sourceRoot:DONOR_ROOT,sourceCommit:null,sourceKind:DONOR_KIND,historicalSourceCommit:DONOR_HEAD,donorHistoricalHead:DONOR_HEAD,donorProvenance,donorProvenanceHelperPin,donorZodRoot:SOURCE_ZOD,targetSourceRoot:TARGET_ROOT,productSourceCommit:head,targetRoot:TARGET_ZOD,targetHead:head,files,bytes:5797652,directories:29,provenance:OLD,targetPlainIndependent:true,allRawMatched:true,sourcePrehashVerified:true,sourcePosthashVerified:true,targetPosthashVerified:true,sourceBeforeAfterStable:true,installationPerformed:false,packageCodeExecuted:false,automaticRetry:false,oldReceiptsOverwritten:false,NativeCount:0,modelCount:0,GCount:0,UICount:0,fullCount:0};
}
function plainDirectory(dir){const s=fs.lstatSync(dir);check(s.isDirectory()&&!s.isSymbolicLink()&&norm(fs.realpathSync.native(dir))===norm(dir),'ZOD_PLAIN_PARENT');}
function parents(dir){let at=p.resolve(dir);for(;;){plainDirectory(at);const next=p.dirname(at);if(next===at)break;at=next;}}
function fresh(){parents(TARGET_ROOT);parents(p.dirname(OUTPUT_ROOT));check(missing(OUTPUT_ROOT),'ZOD_OUTPUT_EXISTS');check(missing(TARGET_ZOD),'ZOD_TARGET_EXISTS');const parent=p.dirname(TARGET_ZOD);if(!missing(parent))parents(parent);}
function pinRead(){parents(p.dirname(OLD.path));const s=fs.lstatSync(OLD.path);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1,'ZOD_PROOF_PLAIN');const raw=fs.readFileSync(OLD.path);check(raw.length===OLD.bytes&&sha(raw)===OLD.rawSha256,'ZOD_PROOF_RAW_PIN');return raw;}
function saveNew(name,value){safeRelative(name);check(!name.includes('/'),'OUTPUT_MEMBER');const raw=Buffer.from(JSON.stringify(value,null,2)+'\n'),file=p.join(OUTPUT_ROOT,name),fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return {path:file,bytes:raw.length,rawSha256:sha(raw)};}
function gitState(root,head){const env={...process.env};for(const k of Object.keys(env))if(/^(GIT_|NODE_)/iu.test(k))delete env[k];const run=args=>execFileSync(GIT,['-c','maintenance.auto=false','-c','gc.auto=0','--no-optional-locks','-C',root,...args],{env,encoding:'utf8',windowsHide:true}).trim();check(run(['rev-parse','HEAD'])===head&&norm(run(['rev-parse','--show-toplevel']))===norm(root),'ZOD_SOURCE_HEAD_ROOT');run(['diff','--quiet','HEAD','--',...SCOPES]);check(run(['ls-files','--others','--exclude-standard','--',...SCOPES])==='','ZOD_SOURCE_UNTRACKED');return {root,head,clean:true};}
function rejectReparse(roots){const quote=x=>"'"+x.replaceAll("'","''")+"'",code="$ErrorActionPreference='Stop';$s=[Collections.Generic.Stack[string]]::new();@("+roots.map(quote).join(',')+")|%{$s.Push($_)};while($s.Count){$p=$s.Pop();$a=[IO.File]::GetAttributes($p);if(($a-band[IO.FileAttributes]::ReparsePoint)-ne 0){throw 'ZOD_REPARSE'};if(($a-band[IO.FileAttributes]::Directory)-ne 0){foreach($x in [IO.Directory]::EnumerateFileSystemEntries($p)){$s.Push($x)}}}";execFileSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',maxBuffer:1024*1024});}
function donorArchive(){const donorProvenanceHelperPin=getArchivedDonorProvenanceHelperPin(),donorProvenance=readArchivedDonorProvenance();assertStable(donorProvenanceHelperPin,getArchivedDonorProvenanceHelperPin());return {donorProvenance,donorProvenanceHelperPin};}
function assertDonorUnchanged(before){const current=donorArchive();assertStable(before.donorProvenanceHelperPin,current.donorProvenanceHelperPin);assertSameArchivedDonorProvenance(before.donorProvenance,current.donorProvenance);}
async function loadPlan(){
  check(/^[a-f0-9]{40}$/u.test(TARGET_HEAD),'FINAL_TARGET_HEAD_NOT_BOUND');check(process.platform==='win32'&&process.arch==='x64'&&process.versions.node==='24.19.0'&&norm(fs.realpathSync.native(process.execPath))===norm(NODE),'ZOD_NODE_RUNTIME');
  check(process.execArgv.length===0&&!process.env.NODE_TEST_CONTEXT,'ZOD_NODE_ARGS');for(const k of ['NODE_OPTIONS','NODE_PATH','NODE_REPL_EXTERNAL_MODULE','NODE_V8_COVERAGE','NODE_COMPILE_CACHE'])check(!process.env[k],'ZOD_AMBIENT_NODE_HOOK');
  check(sha(fs.readFileSync(NODE))==='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'&&sha(fs.readFileSync(GIT))==='c53279919fdea03474bb23b465b3a82287157491f1bd69a5eb82dd9831582333','ZOD_TOOL_PIN');
  fresh();const donor=donorArchive(),targetBefore=gitState(TARGET_ROOT,TARGET_HEAD),plan=describeZod(JSON.parse(pinRead()));
  rejectReparse([SOURCE_ZOD]);const inv=inventory(SOURCE_ZOD);assertExact(inv.files,plan.fileNames,'Zod donor files');assertExact(inv.dirs,plan.dirs,'Zod donor dirs');
  const currentSources=[];for(const row of plan.rows){const file=p.join(SOURCE_ZOD,row.relative),s=fs.lstatSync(file),sealed=row.sealedDonorIdentity;check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&String(s.dev)===sealed.dev&&String(s.ino)===sealed.ino&&s.size===sealed.bytes&&s.mtimeMs===sealed.mtimeMs,'ZOD_HISTORICAL_DONOR_IDENTITY');const current=await hashStable(file);check(current.rawSha256===row.rawSha256&&current.identity.bytes===row.bytes,'ZOD_CURRENT_SOURCE_RAW');currentSources.push({relative:row.relative,identity:current.identity});}
  return {...plan,...donor,targetBefore,currentSources};
}
function adapter(){const files=[];let lastAttemptedRelative=null;return {
  assertFresh:fresh,
  async prehash(plan){const expected=new Map(plan.rows.map(x=>[x.relative,x]));for(const row of plan.currentSources){const v=await hashStable(p.join(SOURCE_ZOD,row.relative),row.identity);check(v.rawSha256===expected.get(row.relative).rawSha256,'ZOD_PREHASH');}return plan;},
  async assertBeforeWrite(plan){fresh();pinRead();assertDonorUnchanged(plan);assertStable(plan.targetBefore,gitState(TARGET_ROOT,TARGET_HEAD));for(const row of plan.currentSources)await hashStable(p.join(SOURCE_ZOD,row.relative),row.identity);rejectReparse([SOURCE_ZOD]);},
  createOutput(){fs.mkdirSync(OUTPUT_ROOT);},
  claim(plan){saveNew('claim.json',{schemaVersion:1,kind:'G04_ZOD_COPY_ONCE_CLAIM_NOT_G',sourceRoot:DONOR_ROOT,sourceKind:DONOR_KIND,sourceCommit:null,historicalSourceCommit:DONOR_HEAD,donorProvenance:plan.donorProvenance,donorProvenanceHelperPin:plan.donorProvenanceHelperPin,targetRoot:TARGET_ZOD,targetHead:TARGET_HEAD,files:828,bytes:5797652,provenance:OLD,claimedAtUtc:new Date().toISOString(),NativeCount:0,GCount:0});},
  save:saveNew,
  failureContext(){return {sourceRoot:DONOR_ROOT,sourceKind:DONOR_KIND,sourceCommit:null,historicalSourceCommit:DONOR_HEAD,targetRoot:TARGET_ZOD,targetHead:TARGET_HEAD,lastAttemptedRelative,verifiedCopiedFiles:files.length};},
  async copy(plan){const parent=p.dirname(TARGET_ZOD);if(missing(parent))fs.mkdirSync(parent);parents(parent);fs.mkdirSync(TARGET_ZOD);for(const dir of [...plan.dirs].sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b)))fs.mkdirSync(p.join(TARGET_ZOD,dir));
    const prior=new Map(plan.currentSources.map(x=>[x.relative,x.identity]));for(const row of plan.rows){lastAttemptedRelative=row.relative;const source=p.join(SOURCE_ZOD,row.relative),target=p.join(TARGET_ZOD,row.relative),v=await copyPinnedOne(source,target,row,prior.get(row.relative));files.push({relative:row.relative,bytes:row.bytes,rawSha256:row.rawSha256,source:{path:source,bytes:row.bytes,rawSha256:row.rawSha256,identity:v.sourceIdentity},target:{path:target,bytes:row.bytes,rawSha256:row.rawSha256,identity:v.targetIdentity}});}},
  async verify(plan){rejectReparse([SOURCE_ZOD,TARGET_ZOD]);for(const root of [SOURCE_ZOD,TARGET_ZOD]){const inv=inventory(root);assertExact(inv.files,plan.fileNames,'Zod final files');assertExact(inv.dirs,plan.dirs,'Zod final dirs');}
    for(const row of files){assertStable((await hashStable(row.source.path,row.source.identity)).identity,row.source.identity);assertStable((await hashStable(row.target.path,row.target.identity)).identity,row.target.identity);}
    assertDonorUnchanged(plan);assertStable(plan.targetBefore,gitState(TARGET_ROOT,TARGET_HEAD));pinRead();
    const receipt=makeZodReceipt(files,TARGET_HEAD,plan.donorProvenance,plan.donorProvenanceHelperPin);receipt.rawManifest=saveNew('raw-manifest.json',{schemaVersion:1,files:files.map(row=>({logical:'node_modules/zod/'+row.relative,bytes:row.bytes,rawSha256:row.rawSha256,sourceIdentity:row.source.identity,targetIdentity:row.target.identity}))});return receipt;}
};}
export async function main(args){const mode=parseArgs(args),plan=await loadPlan();if(mode==='check'){console.log(JSON.stringify({status:'G04_ZOD_READ_ONLY_CHECKED_NO_WRITES',sourceRoot:DONOR_ROOT,sourceKind:DONOR_KIND,sourceCommit:null,historicalSourceCommit:DONOR_HEAD,donorProvenanceHelperPin:plan.donorProvenanceHelperPin,donorArchiveSnapshotSha256:plan.donorProvenance.currentSnapshotSha256,targetRoot:TARGET_ZOD,targetHead:TARGET_HEAD,files:828,bytes:5797652,directories:29,provenance:OLD,copyOccurred:false,NativeCount:0,GCount:0}));return;}
  const receipt=await performCopy(plan,adapter());console.log(JSON.stringify({status:receipt.status,files:receipt.files.length,bytes:receipt.bytes,rawManifest:receipt.rawManifest,NativeCount:0,GCount:0}));}
if(isDirectExecution(process.argv[1],fileURLToPath(import.meta.url)))main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({status:'FAILED_NO_RETRY',code:error.code??null,message:error.message,partialTargetMayExist:true,NativeCount:0,GCount:0}));process.exitCode=1;});
