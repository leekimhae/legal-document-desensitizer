// Explicit cold restoration only. Inert import; no Native, model, G, build, deletion or retry.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export const EXPECTED=[['python',35,22501299,0],['markitdown-0.1.7',4211,189289963,490],['markitdown-wheelhouse',35,71240144,0],['mineru-3.4.5-cpu',25764,3230830454,2764],['mineru-artifacts',99,2606212526,2]];
const SOURCE='7b59e84c4de3c500e41376752c944cc3a1739638';
const TARGET='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
const DONOR='E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件';
const W2='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
const EPOCHS=[W2+'/.task-work/WB08-BATCH-OBS-01/runtime-inputs/donor-current-epoch.json',W2+'/artifacts/WB-08/RG64-20261024/batch-observation-01/checks/task-3/preparation/runtime-inputs/donor-current-epoch.json'];
const EPOCH_SHA='d8cfe73f225b5cf58fb80cea294d78d572afa000ab3f39d569fac33572c1b911';
const DIR_SHA='ed3f5fa8016ca9f1b14b5072e64b0c142a01d9a3bdbf83296fceabcc92705944';
const DIR_PATH=W2+'/artifacts/WB-08/RG64-20261024/origin06-setup-01/raw/w6-setup-06/runtime-source-inventories.json';
const OUTPUT=path.join(path.dirname(fileURLToPath(import.meta.url)),'runtime-restored-01');
const p=path.win32,norm=x=>p.resolve(x).toLowerCase();
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function parseArgs(args){check(args.length===1&&['--plan','--restore'].includes(args[0]),'EXPLICIT_PLAN_OR_RESTORE_ONLY');return args[0];}
export function safeRelative(value){
 check(typeof value==='string'&&value.length>0&&!value.includes('\\')&&!p.isAbsolute(value),'UNSAFE_MEMBER_PATH');
 for(const part of value.split('/'))check(part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/u.test(part)&&!/[. ]$/u.test(part)&&! /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part),'UNSAFE_MEMBER_PATH');
 return value;
}
export function checkedDestination(root,relative){safeRelative(relative);const result=p.resolve(root,...relative.split('/'));check(result.toLowerCase().startsWith(p.resolve(root).toLowerCase()+'\\'),'PATH_ESCAPE');return result;}
export function assertExact(actual,expected,label='inventory'){
 const key=a=>a.map(x=>safeRelative(x).toLowerCase()).sort();const a=key(actual),b=key(expected);
 check(new Set(a).size===a.length&&new Set(b).size===b.length&&JSON.stringify(a)===JSON.stringify(b),'EXACT_SET:'+label);
}
export function assertStable(a,b){check(JSON.stringify(a)===JSON.stringify(b),'IDENTITY_CHANGED');}
export function validateClosed(epoch,original){
 check(epoch.schemaVersion===1&&norm(epoch.donorRoot)===norm(DONOR)&&epoch.donorHeadExpected===SOURCE&&epoch.allSourceRawHashesMatchClosedBaseline===true&&epoch.allSourceMetadataStableDuringRead===true&&epoch.exactClosedRuntimeFilesAndDirectories===true,'CLOSED_EPOCH');
 check(Array.isArray(epoch.members)&&Array.isArray(original),'CLOSED_COLLECTIONS');
 const members=epoch.members.filter(x=>typeof x.logical==='string'&&x.logical.startsWith('.runtime/'));
 check(members.length===30144&&members.reduce((n,x)=>n+x.bytes,0)===6120074386,'RUNTIME_TOTALS');
 assertExact(members.map(x=>x.logical),members.map(x=>x.logical),'unique logical paths');
 for(const row of members){safeRelative(row.logical);check(/^[a-f0-9]{64}$/.test(row.rawSha256)&&Number.isSafeInteger(row.bytes)&&row.bytes>=0,'MEMBER_HASH_SIZE');check(row.bytes!==0||row.rawSha256==='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855','EMPTY_HASH');check(norm(row.currentSourcePath)===norm(checkedDestination(DONOR,row.logical)),'SOURCE_PATH');
  check(row.identity?.kind==='file'&&row.identity.nlink===1&&row.identity.bytes===row.bytes&&['dev','ino','mtimeNs','ctimeNs'].every(k=>typeof row.identity[k]==='string'&&/^\d+$/u.test(row.identity[k])),'MEMBER_IDENTITY');
 }
 const roots=EXPECTED.map(([name,files,bytes,directories])=>{
  const prefix='.runtime/'+name+'/',rows=members.filter(x=>x.logical.startsWith(prefix)),inventories=original.filter(x=>x.name===name);
  check(rows.length===files&&rows.reduce((n,x)=>n+x.bytes,0)===bytes,'ROOT_TOTALS:'+name);
  const fileNames=rows.map(x=>x.logical.slice(prefix.length));let dirs,directoryEvidence='sealed-original-directory-inventory';
  if(name==='mineru-artifacts'&&inventories.length===0){
   // The sealed original inventory contains only four roots. This one explicit fifth-root
   // exception needs both the sealed epoch's exact directory count and all 99 pinned files.
   const proof=Array.isArray(epoch.roots)?epoch.roots.filter(x=>x.name===name):[];
   check(proof.length===1&&proof[0].files===99&&proof[0].bytes===2606212526&&proof[0].directories===2,'DIRECTORY_EPOCH_PROOF:'+name);
   const parents=new Set();for(const file of fileNames){let parent=path.posix.dirname(file);while(parent!=='.'){parents.add(parent);parent=path.posix.dirname(parent);}}
   dirs=[...parents].sort();directoryEvidence='sealed-epoch-members-and-root-count';
  }else{check(inventories.length===1&&Array.isArray(inventories[0].dirs),'DIRECTORIES:'+name);dirs=inventories[0].dirs;}
  check(dirs.length===directories,'DIRECTORIES:'+name);assertExact(dirs,dirs,'unique dirs '+name);
  for(const relative of [...dirs,...fileNames]){safeRelative(relative);let parent=path.posix.dirname(relative);while(parent!=='.'){check(dirs.includes(parent),'MISSING_PARENT_DIRECTORY');parent=path.posix.dirname(parent);}}
  check(!fileNames.some(x=>dirs.some(d=>d.toLowerCase()===x.toLowerCase())),'FILE_DIRECTORY_COLLISION');
  return {name,files,bytes,directories,directoryEvidence,source:p.join(DONOR,'.runtime',name),target:p.join(TARGET,'.runtime',name),rows,fileNames,dirs:[...dirs].sort()};
 });
 check(roots.reduce((n,x)=>n+x.files,0)===members.length,'UNEXPECTED_RUNTIME_ROOT');
 return {sourceCommit:SOURCE,targetRoot:TARGET,donorRoot:DONOR,files:30144,bytes:6120074386,pins99:roots.find(x=>x.name==='mineru-artifacts').files,roots};
}
export async function performRestore(plan,io){
 io.assertFresh();io.createOutput();
 try{io.save('copy-plan.json',plan);await io.copy(plan);const receipt=await io.verify(plan);io.save('validation.json',receipt);return receipt;}
 catch(error){try{io.save('failure.json',{schemaVersion:1,status:'FAILED_PRESERVED_NO_RETRY',error:{code:error.code??null,message:String(error.message??error)},preservedPartialTarget:true,automaticRetry:false,nativeOrModelExecuted:false});}catch(sealError){console.error('FAILURE_RECEIPT_WRITE_FAILED',sealError.message);}throw error;}
}
function plain(file,kind){const s=fs.lstatSync(file,{bigint:true});check(!s.isSymbolicLink()&&(kind==='directory'?s.isDirectory():s.isFile()),'NOT_PLAIN:'+file);if(kind==='file')check(s.nlink===1n,'HARDLINK:'+file);return s;}
function identity(s){return {bytes:Number(s.size),dev:String(s.dev),ino:String(s.ino),mtimeNs:String(s.mtimeNs),ctimeNs:String(s.ctimeNs),nlink:Number(s.nlink),kind:'file'};}
function ancestors(file){let current=p.resolve(file);for(;;){plain(current,'directory');const parent=p.dirname(current);if(parent===current)break;current=parent;}}
function inventory(root){ancestors(root);const files=[],dirs=[];function walk(relative){for(const name of fs.readdirSync(p.join(root,relative))){safeRelative(name);const rel=relative?relative+'/'+name:name,full=checkedDestination(root,rel),s=fs.lstatSync(full,{bigint:true});check(!s.isSymbolicLink(),'REPARSE:'+full);if(s.isDirectory()){dirs.push(rel);walk(rel);}else{plain(full,'file');files.push(rel);}}}walk('');return {files:files.sort(),dirs:dirs.sort()};}
// .NET attributes also reject non-symlink Windows reparse tags; traversal stops before entering one.
function rejectReparse(roots){const quote=x=>"'"+x.replaceAll("'","''")+"'";const ps=p.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const script="$ErrorActionPreference='Stop'; $stack=New-Object 'System.Collections.Generic.Stack[string]'; "+roots.map(r=>'$stack.Push('+quote(p.resolve(r))+');').join('')+" while($stack.Count){ $item=Get-Item -LiteralPath $stack.Pop() -Force; if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw ('REPARSE: '+$item.FullName)}; if($item.PSIsContainer){foreach($child in Get-ChildItem -LiteralPath $item.FullName -Force){if(($child.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw ('REPARSE: '+$child.FullName)};if($child.PSIsContainer){$stack.Push($child.FullName)}}}}";
 execFileSync(ps,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:300000});
}
function gitState(root){const options={encoding:'utf8',windowsHide:true};const head=execFileSync('git',['--no-optional-locks','-C',root,'rev-parse','HEAD'],options).trim();const dirty=execFileSync('git',['--no-optional-locks','-C',root,'status','--porcelain','--untracked-files=no'],options).trim();check(head===SOURCE&&!dirty,'SOURCE_NOT_FIXED_CLEAN:'+root);return {root,head,trackedClean:true};}
function pinRead(file,expectedSha,expectedBytes){plain(file,'file');const raw=fs.readFileSync(file);check(raw.length===expectedBytes&&digest(raw)===expectedSha,'PIN_MISMATCH:'+file);return {raw,pin:{path:file,bytes:raw.length,rawSha256:digest(raw)}};}
async function hashStable(file,expectedIdentity){const before=identity(plain(file,'file'));if(expectedIdentity)assertStable(expectedIdentity,before);const handle=await fs.promises.open(file,'r');let hash;
 try{assertStable(before,identity(await handle.stat({bigint:true})));const h=createHash('sha256');for await(const chunk of handle.createReadStream({autoClose:false}))h.update(chunk);hash=h.digest('hex');assertStable(before,identity(await handle.stat({bigint:true})));}finally{await handle.close();}
 assertStable(before,identity(plain(file,'file')));return {identity:before,rawSha256:hash};}
function epochComparable(s){const {ctimeNs,...other}=s;return other;}
function saveNew(name,data){fs.writeFileSync(path.join(OUTPUT,name),JSON.stringify(data,null,2)+'\n',{flag:'wx'});}
function rawPin(file){const raw=fs.readFileSync(file);return {path:file,bytes:raw.length,rawSha256:digest(raw)};}
async function planRuntime(){
 check(process.platform==='win32','WINDOWS_ONLY');ancestors(TARGET);ancestors(DONOR);check(!fs.existsSync(p.join(TARGET,'.runtime')),'TARGET_RUNTIME_EXISTS');check(!fs.existsSync(OUTPUT),'OUTPUT_COLLISION');
 const sourceBefore=gitState(TARGET),donorBefore=gitState(DONOR),available=EPOCHS.filter(x=>fs.existsSync(x));check(available.length>0,'CLOSED_EPOCH_MISSING');
 const pinnedEpochs=available.map(x=>pinRead(x,EPOCH_SHA,19723314)),epoch=JSON.parse(pinnedEpochs[0].raw),directoryPin=epoch.baselinePins?.originalDirectories;
 check(norm(directoryPin?.path??'')===norm(DIR_PATH)&&directoryPin.rawSha256===DIR_SHA&&directoryPin.bytes===8034184,'DIRECTORY_PROVENANCE');
 const original=pinRead(DIR_PATH,DIR_SHA,8034184),plan=validateClosed(epoch,JSON.parse(original.raw));
 rejectReparse(plan.roots.map(r=>r.source));
 const sourceInventory=[];
 for(const r of plan.roots){const inv=inventory(r.source);assertExact(inv.files,r.fileNames,r.name+' files');assertExact(inv.dirs,r.dirs,r.name+' dirs');
  for(const row of r.rows){const file=checkedDestination(DONOR,row.logical),current=identity(plain(file,'file'));assertStable(epochComparable(row.identity),epochComparable(current));const actual=await hashStable(file,current);check(actual.rawSha256===row.rawSha256,'SOURCE_HASH:'+row.logical);sourceInventory.push({logical:row.logical,bytes:row.bytes,rawSha256:row.rawSha256,identity:actual.identity});}
 }
 assertStable(sourceBefore,gitState(TARGET));assertStable(donorBefore,gitState(DONOR));
 return {...plan,status:'RESTORATION_PLAN_FULL_RAW_VERIFIED',sourceBefore,donorBefore,sourceEpoch:pinnedEpochs[0].pin,epochCopies:pinnedEpochs.map(x=>x.pin),originalDirectories:original.pin,currentSources:sourceInventory,nativeOrModelExecuted:false,buildExecuted:false,GExecuted:false,automaticRetry:false};
}
function restoreAdapter(){return {
 assertFresh(){check(!fs.existsSync(p.join(TARGET,'.runtime')),'TARGET_RUNTIME_EXISTS');check(!fs.existsSync(OUTPUT),'OUTPUT_COLLISION');ancestors(TARGET);},
 createOutput(){fs.mkdirSync(OUTPUT);},save:saveNew,
 async copy(plan){
  assertStable(plan.sourceBefore,gitState(TARGET));assertStable(plan.donorBefore,gitState(DONOR));
  pinRead(plan.sourceEpoch.path,EPOCH_SHA,19723314);pinRead(DIR_PATH,DIR_SHA,8034184);
  // Recheck every source identity after planning, before creating the target; no stale plan bypass.
  for(const row of plan.currentSources)assertStable(row.identity,identity(plain(checkedDestination(DONOR,row.logical),'file')));
  rejectReparse(plan.roots.map(r=>r.source));
  fs.writeFileSync(path.join(OUTPUT,'donor-current-epoch.json'),fs.readFileSync(plan.sourceEpoch.path),{flag:'wx'});
  fs.writeFileSync(path.join(OUTPUT,'original-directories.json'),fs.readFileSync(DIR_PATH),{flag:'wx'});
  fs.mkdirSync(p.join(TARGET,'.runtime'));
  for(const r of plan.roots){fs.mkdirSync(r.target);for(const dir of [...r.dirs].sort((a,b)=>a.split('/').length-b.split('/').length||a.localeCompare(b)))fs.mkdirSync(checkedDestination(r.target,dir));
   for(const row of r.rows){const destination=checkedDestination(TARGET,row.logical);fs.copyFileSync(checkedDestination(DONOR,row.logical),destination,fs.constants.COPYFILE_EXCL);}
   console.log('copied '+r.name);
  }
 },
 async verify(plan){
  rejectReparse([p.join(TARGET,'.runtime'),...plan.roots.map(r=>r.source)]);assertExact(fs.readdirSync(p.join(TARGET,'.runtime')),EXPECTED.map(x=>x[0]),'target runtime roots');const rows=[];
  const before=new Map(plan.currentSources.map(x=>[x.logical,x]));
  for(const r of plan.roots){for(const [root,label] of [[r.source,'source'],[r.target,'target']]){const inv=inventory(root);assertExact(inv.files,r.fileNames,r.name+' '+label+' files');assertExact(inv.dirs,r.dirs,r.name+' '+label+' dirs');}
   for(const row of r.rows){const source=await hashStable(checkedDestination(DONOR,row.logical),before.get(row.logical).identity),target=await hashStable(checkedDestination(TARGET,row.logical));check(source.rawSha256===row.rawSha256&&target.rawSha256===row.rawSha256&&target.identity.bytes===row.bytes,'POST_COPY_HASH:'+row.logical);check(source.identity.dev+':'+source.identity.ino!==target.identity.dev+':'+target.identity.ino,'TARGET_NOT_INDEPENDENT');rows.push({logical:row.logical,bytes:row.bytes,rawSha256:row.rawSha256,sourceIdentity:source.identity,targetIdentity:target.identity});}
   console.log('raw verified '+r.name);
  }
  // Rescan after hashing, then verify identities again to exclude changes later in the read pass.
  for(const r of plan.roots)for(const root of [r.source,r.target]){const inv=inventory(root);assertExact(inv.files,r.fileNames,'final files');assertExact(inv.dirs,r.dirs,'final dirs');}
  for(const row of rows){assertStable(row.sourceIdentity,identity(plain(checkedDestination(DONOR,row.logical),'file')));assertStable(row.targetIdentity,identity(plain(checkedDestination(TARGET,row.logical),'file')));}
  assertStable(plan.sourceBefore,gitState(TARGET));assertStable(plan.donorBefore,gitState(DONOR));
  saveNew('raw-manifest.json',{schemaVersion:1,files:rows});
  return {schemaVersion:1,status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',targetRoot:TARGET,sourceCommit:SOURCE,donorRoot:DONOR,files:30144,bytes:6120074386,pins99:99,roots:plan.roots.map(({rows,fileNames,dirs,...r})=>({...r,sourceStable:true,targetPlainAndIndependent:true})),rawManifest:rawPin(path.join(OUTPUT,'raw-manifest.json')),sourceEpoch:rawPin(path.join(OUTPUT,'donor-current-epoch.json')),originalDirectories:rawPin(path.join(OUTPUT,'original-directories.json')),donorUnmodified:true,nativeOrModelExecuted:false,buildExecuted:false,GExecuted:false,automaticRetry:false,oldReceiptsOverwritten:false};
 }
};}
export async function main(args){const mode=parseArgs(args),plan=await planRuntime();if(mode==='--plan'){console.log(JSON.stringify({status:plan.status,sourceCommit:SOURCE,targetRoot:TARGET,donorRoot:DONOR,output:OUTPUT,files:plan.files,bytes:plan.bytes,pins99:plan.pins99,sourceEpoch:plan.sourceEpoch,originalDirectories:plan.originalDirectories,copyOccurred:false,nativeOrModelExecuted:false}));return;}
 const receipt=await performRestore(plan,restoreAdapter());console.log(JSON.stringify(receipt));}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({status:'FAILED_NO_RETRY',code:error.code??null,message:error.message,preservedPartialTarget:true,nativeOrModelExecuted:false}));process.exitCode=1;});
