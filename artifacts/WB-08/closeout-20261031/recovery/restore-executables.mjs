// Cold recovery preparation. Default is read-only plan; --restore is explicit.
// Only original compiler scripts are executed. No product, model, G or UI batch starts.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const HEAD='7b59e84c4de3c500e41376752c944cc3a1739638';
const SOURCE='E:/CodexData/Home/worktrees/wb08-batch-observation-01/2026案件脱敏软件';
const W2='E:/CodexData/Home/worktrees/wb08-rg64-current-02/2026案件脱敏软件';
const MAIN='E:/CodexData/Projects/2026案件脱敏软件';
const DONORS=['E:/CodexData/Home/worktrees/wb08-rg64-e-qual-02/2026案件脱敏软件','E:/CodexData/Home/worktrees/wb08-rg64-current-14/2026案件脱敏软件'];
const NODE=MAIN+'/.task-work/RG64-20261024/dependency-repair-20261031-01/toolchain-preparation/toolchain/node/bin/node.exe';
const NODE_SHA='3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237';
const GIT='E:/CodexData/Runtimes/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe';
const BATCH=W2+'/artifacts/WB-08/RG64-20261024/batch-observation-01';
const OLD_BUILD=W2+'/.task-work/WB08-BATCH-OBS-01/build/receipt.json';
const PYTHON_RECORD=BATCH+'/checks/task-3/preparation/build/three-python-exact-head.json';
const ELECTRON_MANIFEST=W2+'/artifacts/WB-08/RG64-20261024/g-e-repair-preflight-20261031/raw/repair/electron-recovery/source-manifest.json';
const KIT_MANIFEST=W2+'/artifacts/WB-08/RG64-20261024/target-g-kit-7b59e84c-20261028/raw/delivered/kit-manifest.json';
const ELECTRON_SOURCE=MAIN+'/node_modules/.pnpm/electron@44.1.1/node_modules/electron';
const ELECTRON_TARGET='E:/CodexData/Home/worktrees/wb08-deps-repair-01/2026案件脱敏软件/node_modules/.pnpm/electron@44.1.1/node_modules/electron';
const ZOD_SOURCE=MAIN+'/node_modules/.pnpm/zod@4.5.4/node_modules/zod';
const OUTPUT=path.join(fs.realpathSync(path.dirname(fileURLToPath(import.meta.url))),'executable-restore-01');
const BUILD_NAMES=['build-path-broker.mjs','build-sidecar-host.mjs','build-mineru-host.mjs','build-secret-prompt.mjs'];
const EXES=['out/native/PathBroker.exe','out/native/SidecarHost.exe','out/native/MineruHost.exe','out/native/SecretPrompt.exe'];
const check=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
export function parseMode(args){check(args.length===0||(args.length===1&&['--plan','--restore'].includes(args[0])),'EXPLICIT_PLAN_OR_RESTORE');return args[0]==='--restore'?'restore':'plan';}
export function safeRelative(value){
 check(typeof value==='string'&&value.length>0&&!/[\\\x00-\x1f<>:"|?*]/u.test(value)&&!value.startsWith('/'),'UNSAFE_RELATIVE');
 for(const bit of value.split('/'))check(bit&&bit!=='.'&&bit!=='..'&&!/[. ]$/u.test(bit)&&!(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(bit)),'UNSAFE_RELATIVE');return value;
}
export function normalizePins(rows){check(Array.isArray(rows)&&rows.length>0,'EMPTY_PINS');const seen=new Set();return rows.map(row=>{
 const relative=safeRelative(row.relative);check(!seen.has(relative.toLowerCase()),'DUPLICATE_PIN');seen.add(relative.toLowerCase());
 check(Number.isSafeInteger(row.bytes)&&row.bytes>=0,'PIN_SIZE');check(/^[a-f0-9]{64}$/u.test(row.rawSha256??''),'PIN_SHA');return {relative,bytes:row.bytes,rawSha256:row.rawSha256};
});}
function inside(root,relative){safeRelative(relative);const p=path.resolve(root,...relative.split('/'));check(p.startsWith(path.resolve(root)+path.sep),'PATH_ESCAPE');return p;}
export function plainAncestors(directory){let at=path.resolve(directory);for(;;){if(fs.existsSync(at)){const stat=fs.lstatSync(at);check(stat.isDirectory()&&!stat.isSymbolicLink(),'REPARSE_OR_NON_DIRECTORY:'+at);}const parent=path.dirname(at);if(parent===at)break;at=parent;}}
function identity(s){return {dev:String(s.dev),ino:String(s.ino),bytes:Number(s.size),mtimeMs:Number(s.mtimeMs),nlink:Number(s.nlink)};}
export function verifyPinFile(file,pin){
 plainAncestors(path.dirname(file));const before=fs.lstatSync(file);check(before.isFile()&&!before.isSymbolicLink(),'NOT_PLAIN_FILE:'+file);check(before.nlink===1,'HARDLINK_REFUSED:'+file);
 const bytes=fs.readFileSync(file);check((pin.bytes===undefined||bytes.length===pin.bytes)&&hash(bytes)===pin.rawSha256,'HASH_DRIFT:'+file);
 check(JSON.stringify(identity(before))===JSON.stringify(identity(fs.lstatSync(file))),'FILE_CHANGED:'+file);return {path:file,bytes:bytes.length,rawSha256:hash(bytes),identity:identity(before)};
}
// Windows servicing legitimately hardlinks its system compiler. It is never
// copied or modified; this exception cannot be used for any recovery asset.
export function verifyCompilerFile(file,windowsRoot){
 check(same(file,path.join(windowsRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')),'EXACT_SYSTEM_COMPILER');plainAncestors(path.dirname(file));
 const before=fs.lstatSync(file);check(before.isFile()&&!before.isSymbolicLink(),'NOT_PLAIN_SYSTEM_COMPILER');const bytes=fs.readFileSync(file);check(JSON.stringify(identity(before))===JSON.stringify(identity(fs.lstatSync(file))),'SYSTEM_COMPILER_CHANGED');return {path:file,bytes:bytes.length,rawSha256:hash(bytes),identity:identity(before),systemManagedHardlink:before.nlink>1};
}
function listTree(root){plainAncestors(root);check(fs.existsSync(root),'MISSING_DIRECTORY:'+root);const files=[],directories=[];function walk(relative){
 for(const name of fs.readdirSync(path.join(root,relative)).sort()){const rel=relative?relative+'/'+name:name;safeRelative(rel);const p=inside(root,rel),st=fs.lstatSync(p);check(!st.isSymbolicLink(),'REPARSE_REFUSED:'+p);if(st.isDirectory()){directories.push(rel);walk(rel);}else{check(st.isFile(),'NOT_PLAIN_FILE:'+p);check(st.nlink===1,'HARDLINK_REFUSED:'+p);files.push(rel);}}
 }walk('');return {files,directories};}
function expectedDirectories(pins,explicit=[]){const dirs=new Set(explicit.map(safeRelative));for(const pin of pins){let p=path.posix.dirname(pin.relative);while(p!=='.'){dirs.add(p);p=path.posix.dirname(p);}}return [...dirs].sort();}
export function assertPinnedTree(root,rows,{subset=false,directories=[]}={}){
 const pins=normalizePins(rows),allowed=new Map(pins.map(x=>[x.relative,x])),allowedDirs=new Set(expectedDirectories(pins,directories));
 if(!fs.existsSync(root)){check(subset,'MISSING_DIRECTORY:'+root);plainAncestors(path.dirname(root));return {files:0,missing:pins.map(x=>x.relative)};}
 const actual=listTree(root);for(const rel of actual.files)check(allowed.has(rel),'UNEXPECTED_FILE:'+rel);for(const rel of actual.directories)check(allowedDirs.has(rel),'UNEXPECTED_DIRECTORY:'+rel);
 const missing=pins.filter(x=>!actual.files.includes(x.relative)).map(x=>x.relative);check(subset||missing.length===0,'MISSING_FILE:'+missing[0]);
 for(const relative of actual.files)verifyPinFile(inside(root,relative),allowed.get(relative));if(!subset)for(const rel of allowedDirs)check(actual.directories.includes(rel),'MISSING_DIRECTORY:'+rel);
 return {files:actual.files.length,missing};
}
function ensureDirectory(dir){if(fs.existsSync(dir)){plainAncestors(dir);return;}ensureDirectory(path.dirname(dir));fs.mkdirSync(dir);plainAncestors(dir);}
export function copyPinnedExclusive(sourceRoot,targetRoot,pin){
 const p=normalizePins([pin])[0],from=inside(sourceRoot,p.relative),to=inside(targetRoot,p.relative);const before=verifyPinFile(from,p);plainAncestors(path.dirname(to));check(!fs.existsSync(to),'TARGET_EXISTS:'+to);ensureDirectory(path.dirname(to));
 fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);const target=verifyPinFile(to,p),after=verifyPinFile(from,p);check(JSON.stringify(before.identity)===JSON.stringify(after.identity),'SOURCE_CHANGED:'+from);check(before.identity.dev+':'+before.identity.ino!==target.identity.dev+':'+target.identity.ino,'COPY_NOT_INDEPENDENT');return {relative:p.relative,source:before,target};
}
function jsonExclusive(file,value){plainAncestors(path.dirname(file));check(!fs.existsSync(file),'TARGET_EXISTS:'+file);ensureDirectory(path.dirname(file));fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});}
export function restoreExactFile({file,record,headBytes,beforeSha,headSha}){
 check(Buffer.isBuffer(headBytes)&&hash(headBytes)===headSha,'HEAD_RAW_PIN');const old=fs.readFileSync(file),oldSha=hash(old);check(oldSha===beforeSha||oldSha===headSha,'PYTHON_RAW_NOT_APPROVED:'+file);const before=verifyPinFile(file,{bytes:old.length,rawSha256:oldSha});
 check(!fs.existsSync(record),'TARGET_EXISTS:'+record);ensureDirectory(path.dirname(record));fs.copyFileSync(file,record,fs.constants.COPYFILE_EXCL);verifyPinFile(record,{bytes:old.length,rawSha256:oldSha});
 check(JSON.stringify(before.identity)===JSON.stringify(verifyPinFile(file,{bytes:old.length,rawSha256:oldSha}).identity),'PYTHON_CHANGED');
 if(oldSha!==headSha){const fd=fs.openSync(file,'r+');try{check(JSON.stringify(identity(fs.fstatSync(fd)))===JSON.stringify(before.identity),'PYTHON_OPEN_IDENTITY');fs.ftruncateSync(fd,0);fs.writeFileSync(fd,headBytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 return {file,record,changed:oldSha!==headSha,before,after:verifyPinFile(file,{bytes:headBytes.length,rawSha256:headSha})};
}
export function compilerEnvironment(parent,temp){const env={...parent,TEMP:temp,TMP:temp};for(const key of Object.keys(env))if(/^(NODE_|GIT_)/iu.test(key))delete env[key];return env;}
export function nativeBuildCommands(source,node){return BUILD_NAMES.map(name=>({name,executable:node,args:[path.win32.join(source,'tools/windows',name)]}));}
function git(args){return execFileSync(GIT,['-C',SOURCE,'--no-optional-locks',...args],{windowsHide:true,env:compilerEnvironment(process.env,process.env.TEMP??'C:/Windows/Temp')});}
function pinnedJson(file,sha){verifyPinFile(file,{rawSha256:sha});return JSON.parse(fs.readFileSync(file));}
function exactSourceHead(){check(git(['rev-parse','HEAD']).toString().trim()===HEAD,'SOURCE_HEAD');check(git(['status','--porcelain','--untracked-files=no']).toString().trim()==='','SOURCE_TRACKED_DIRTY');}
function preparePlan(){
 check(process.platform==='win32'&&process.versions.node==='24.19.0'&&process.execArgv.length===0,'WINDOWS_PINNED_NODE_REQUIRED');check(same(fs.realpathSync(process.execPath),fs.realpathSync(NODE)),'PINNED_NODE_PATH');verifyPinFile(NODE,{rawSha256:NODE_SHA});
 plainAncestors(SOURCE);plainAncestors(path.dirname(OUTPUT));check(!fs.existsSync(OUTPUT),'RECOVERY_OUTPUT_EXISTS');exactSourceHead();for(const rel of ['out','node_modules'])check(!fs.existsSync(path.join(SOURCE,rel)),'SOURCE_TARGET_NOT_FRESH:'+rel);
 for(const p of [path.resolve(SOURCE,'../observation-run'),path.resolve(SOURCE,'../batch-inputs'),W2+'/.task-work/WB08-BATCH-OBS-01/batch-attempt.json'])check(!fs.existsSync(p),'BATCH_ALREADY_PREPARED_OR_CLAIMED');
 const old=pinnedJson(OLD_BUILD,'6a27f9f7e3ca42803ce912df45280ea46f7f8b465331390e04723b8ffb469063');check(old.sourceCommit===HEAD&&same(old.sourceRoot,SOURCE)&&old.nativeExitCode===0&&old.productionExitCode===0,'OLD_BUILD_RECEIPT');const pins=normalizePins(old.files);
 check(pins.length===33&&EXES.every(x=>pins.some(p=>p.relative===x)),'EXACT_33_BUILD_PINS');const nonExe=pins.filter(x=>!EXES.includes(x.relative));check(nonExe.length===29&&nonExe.every(x=>x.relative.startsWith('out/')&&!x.relative.endsWith('.exe')),'EXACT_29_NONEXE_PINS');
 let donor=null;const donorChecks=[];for(const candidate of DONORS){try{for(const row of nonExe)verifyPinFile(inside(candidate,row.relative),row);donor=candidate;donorChecks.push({candidate,passed:true});break;}catch(error){donorChecks.push({candidate,passed:false,error:error.message});}}check(donor,'NO_MATCHING_29_FILE_DONOR');
 const py=pinnedJson(PYTHON_RECORD,'99b59ae776a18f44d91e263bd8ed096fe14b3f6c510a4a258659bb36355e804e');check(py.length===3,'THREE_PYTHON_RECORD');const python=py.map(row=>{
 safeRelative(row.relative);check(['review.py','decisions.py','batch.py'].some(n=>row.relative==='python-core/desensitizer_core/sensitive/'+n),'PYTHON_SCOPE');const head=git(['show',HEAD+':'+row.relative]);check(hash(head)===row.head,'GIT_HEAD_RAW_PIN');const archived=path.join(path.dirname(PYTHON_RECORD),path.posix.basename(row.relative)+'.HEAD.raw');verifyPinFile(archived,{bytes:head.length,rawSha256:row.head});const current=fs.readFileSync(inside(SOURCE,row.relative));check([row.before,row.head].includes(hash(current)),'PYTHON_RAW_NOT_APPROVED');verifyPinFile(inside(SOURCE,row.relative),{bytes:current.length,rawSha256:hash(current)});return {...row,headBytes:head,archived,currentSha:hash(current)};
 });check(new Set(python.map(x=>x.relative)).size===3,'DUPLICATE_PYTHON_RECORD');
 const electron=pinnedJson(ELECTRON_MANIFEST,'43105e4f91217dc6ac2dba4e95b98069aec019d5fc67526dbe1a991509e39f10');const electronPins=normalizePins(electron.files.map(x=>({...x,relative:x.logical})));check(electronPins.length===74&&electronPins.reduce((n,x)=>n+x.bytes,0)===384499439,'ELECTRON_FULL_PIN_COUNT');
 const distPins=electronPins.filter(x=>x.relative.startsWith('dist/')).map(x=>({...x,relative:x.relative.slice(5)}));assertPinnedTree(path.join(ELECTRON_SOURCE,'dist'),distPins,{directories:electron.directories.map(x=>x.slice(5))});for(const row of electronPins.filter(x=>!x.relative.startsWith('dist/')))verifyPinFile(inside(ELECTRON_SOURCE,row.relative),row);
 const electronResidual=assertPinnedTree(ELECTRON_TARGET,electronPins,{subset:true,directories:electron.directories});
 const kit=pinnedJson(KIT_MANIFEST,'53ec4b09de7d23ecfc4d0e8d52af7f512c810b4e75c8c8853c079fb57ac64f92');check(kit.productSource===HEAD,'KIT_SOURCE');const prefix='source/node_modules/zod/';const zod=normalizePins(kit.files.filter(x=>x.path.startsWith(prefix)).map(x=>({relative:x.path.slice(prefix.length),bytes:x.bytes,rawSha256:x.sha256})));check(zod.length===828&&zod.reduce((n,x)=>n+x.bytes,0)===5797652,'ZOD_PIN_COUNT');const zodDirectories=kit.directories.filter(x=>x.startsWith(prefix)).map(x=>x.slice(prefix.length));assertPinnedTree(ZOD_SOURCE,zod,{directories:zodDirectories});check(JSON.parse(fs.readFileSync(path.join(ZOD_SOURCE,'package.json'))).version==='4.5.4','ZOD_VERSION');
 const sourceInputs=[...BUILD_NAMES.map(n=>'tools/windows/'+n),'tools/windows/pin-pe-volatile.mjs',...['PathBroker.cs','GenerationLeases.cs','PublicationGeneration.cs','SidecarHost.cs','SecretPrompt.cs'].map(n=>'desktop/native/'+n)].map(relative=>{
 const raw=fs.readFileSync(inside(SOURCE,relative)),head=git(['show',HEAD+':'+relative]);check(raw.toString('utf8').replace(/\r\n/gu,'\n')===head.toString('utf8').replace(/\r\n/gu,'\n'),'BUILD_SOURCE_GIT_DRIFT:'+relative);return verifyPinFile(inside(SOURCE,relative),{bytes:raw.length,rawSha256:hash(raw)});
 });check(same(process.env.SystemRoot??'C:/Windows','C:/Windows'),'FIXED_WINDOWS_ROOT');const compiler=path.join('C:/Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');const compilerPin=verifyCompilerFile(compiler,'C:/Windows');
 return {schemaVersion:1,status:'READ_ONLY_COLD_EXECUTABLE_RECOVERY_PLAN',sourceRoot:SOURCE,sourceCommit:HEAD,output:OUTPUT,oldBuildReceipt:{path:OLD_BUILD,rawSha256:'6a27f9f7e3ca42803ce912df45280ea46f7f8b465331390e04723b8ffb469063'},donor,donorChecks,pins,nonExe,python,electronPins,electronResidual,electronSource:ELECTRON_SOURCE,electronTarget:ELECTRON_TARGET,zod,zodDirectories,zodSource:ZOD_SOURCE,sourceInputs,node:{path:NODE,rawSha256:NODE_SHA},compiler:compilerPin,commands:nativeBuildCommands(SOURCE,NODE),GPassed:false,WB08:false,WB09:false};
}
function serialPlan(plan){return {...plan,python:plan.python.map(({headBytes,...row})=>({...row,headBytes:headBytes.length}))};}
export function runRecovery(mode){
 const plan=preparePlan();if(mode==='plan'){console.log(JSON.stringify(serialPlan(plan),null,2));return 0;}check(mode==='restore','EXPLICIT_PLAN_OR_RESTORE');ensureDirectory(OUTPUT);jsonExclusive(path.join(OUTPUT,'plan.json'),serialPlan(plan));const records={copies:[],python:[],builds:[],electron:[],zod:[]};
 try{
 for(const row of plan.nonExe)records.copies.push(copyPinnedExclusive(plan.donor,SOURCE,row));jsonExclusive(path.join(OUTPUT,'copies-29.json'),records.copies);
 for(const row of plan.python)records.python.push(restoreExactFile({file:inside(SOURCE,row.relative),record:inside(OUTPUT,'python-before/'+row.relative),headBytes:row.headBytes,beforeSha:row.before,headSha:row.head}));jsonExclusive(path.join(OUTPUT,'python-exact-head.json'),records.python);exactSourceHead();
 const temp=path.join(OUTPUT,'compiler-temp');ensureDirectory(temp);const env=compilerEnvironment(process.env,temp);
 for(const command of plan.commands){for(const pin of plan.sourceInputs)verifyPinFile(pin.path,pin);verifyPinFile(NODE,{rawSha256:NODE_SHA});check(JSON.stringify(verifyCompilerFile(plan.compiler.path,'C:/Windows'))===JSON.stringify(plan.compiler),'SYSTEM_COMPILER_CHANGED');const id=command.name.replace('.mjs',''),stdoutPath=path.join(OUTPUT,id+'.stdout.bin'),stderrPath=path.join(OUTPUT,id+'.stderr.bin');const out=fs.openSync(stdoutPath,'wx'),err=fs.openSync(stderrPath,'wx');let result;try{result=spawnSync(command.executable,command.args,{cwd:SOURCE,env,windowsHide:true,stdio:['ignore',out,err]});}finally{fs.closeSync(out);fs.closeSync(err);}const record={...command,startedCompilerOnly:true,status:result.status,signal:result.signal,error:result.error?.message??null,stdout:verifyPinFile(stdoutPath,{rawSha256:hash(fs.readFileSync(stdoutPath))}),stderr:verifyPinFile(stderrPath,{rawSha256:hash(fs.readFileSync(stderrPath))})};records.builds.push(record);jsonExclusive(path.join(OUTPUT,id+'.result.json'),record);check(result.status===0&&result.signal===null&&!result.error,'ORIGINAL_NATIVE_BUILD_FAILED:'+id);}
 assertPinnedTree(path.join(SOURCE,'out'),plan.pins.map(x=>({...x,relative:x.relative.slice(4)})));jsonExclusive(path.join(OUTPUT,'33-build-hashes-verified.json'),plan.pins);
 ensureDirectory(path.join(SOURCE,'node_modules/zod'));for(const row of plan.zod)records.zod.push(copyPinnedExclusive(plan.zodSource,path.join(SOURCE,'node_modules/zod'),row));assertPinnedTree(path.join(SOURCE,'node_modules/zod'),plan.zod,{directories:plan.zodDirectories});jsonExclusive(path.join(OUTPUT,'zod-copy.json'),records.zod);
 // Existing Electron residuals are rechecked; only missing approved members are copied.
 const residual=assertPinnedTree(plan.electronTarget,plan.electronPins,{subset:true});ensureDirectory(plan.electronTarget);for(const relative of residual.missing)records.electron.push(copyPinnedExclusive(plan.electronSource,plan.electronTarget,plan.electronPins.find(x=>x.relative===relative)));assertPinnedTree(plan.electronTarget,plan.electronPins);jsonExclusive(path.join(OUTPUT,'electron-missing-only-copy.json'),records.electron);
 exactSourceHead();verifyPinFile(OLD_BUILD,{rawSha256:plan.oldBuildReceipt.rawSha256});verifyPinFile(PYTHON_RECORD,{rawSha256:'99b59ae776a18f44d91e263bd8ed096fe14b3f6c510a4a258659bb36355e804e'});
 const receipt={schemaVersion:1,status:'EXACT_OLD_33_BUILD_PINS_RESTORED_AND_REBUILT_FOR_DIAGNOSTIC_ONLY',sourceRoot:SOURCE,sourceCommit:HEAD,originalReceiptUnchanged:true,oldBuildReceipt:plan.oldBuildReceipt,files:plan.pins,records:{copiedNonExe:records.copies.length,compiled:records.builds.length,zodFiles:records.zod.length,electronCopied:records.electron.length,electronPreviouslyPresent:plan.electronPins.length-records.electron.length},nativeHostsExecuted:false,productStarted:false,actualBatch:false,GPassed:false,WB08:false,WB09:false};jsonExclusive(path.join(OUTPUT,'receipt.json'),receipt);console.log(JSON.stringify(receipt));return 0;
 }catch(error){jsonExclusive(path.join(OUTPUT,'failure.json'),{schemaVersion:1,status:'FAILED_PRESERVE_PARTIAL_RECOVERY_NO_RETRY',message:error.message,code:error.code??null,completed:{copies:records.copies.length,python:records.python.length,builds:records.builds.length,electron:records.electron.length,zod:records.zod.length},originalReceiptNeverRewritten:true,sourcePreserved:true,requiresNewReceiptAndIndependentReview:true,actualBatch:false,GPassed:false,WB08:false,WB09:false});throw error;}
}
if(process.argv[1]&&same(fs.realpathSync(process.argv[1]),fileURLToPath(import.meta.url))){try{process.exitCode=runRecovery(parseMode(process.argv.slice(2)));}catch(error){console.error(error.code??error.message);process.exitCode=1;}}
