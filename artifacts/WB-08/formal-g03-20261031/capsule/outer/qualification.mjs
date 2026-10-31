import {win32 as p} from 'node:path';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';
const recordRoot='E:\\CodexData\\Projects\\2026案件脱敏软件\\artifacts\\WB-08\\formal-g03-20261031';
const sourceRoot='E:\\CodexData\\Home\\worktrees\\wb08-batch-observation-01\\2026案件脱敏软件';
export const EXPECTED={id:'WB08-FORMAL-G03-20261031',recordRoot,sourceRoot,sourceCommit:'7b59e84c4de3c500e41376752c944cc3a1739638',profile:'ordinary-prepare-dispatch-immediate-v4',specPath:p.join(recordRoot,'spec.json'),oncePath:p.join(recordRoot,'qualification-once.json'),executionRoot:p.join(recordRoot,'execution'),tempRoot:p.join(p.dirname(sourceRoot),'formal-g03-temp'),tempOwnerPath:p.join(recordRoot,'temp-owner.json'),resultPath:p.join(recordRoot,'execution.json'),generationRoot:p.join(sourceRoot,'artifacts/WB-08/RG64-20261024/generation-01'),priorUiMarkerPath:'E:\\CodexData\\Home\\worktrees\\wb08-rg64-current-02\\2026案件脱敏软件\\.task-work\\WB08-BATCH-OBS-01\\batch-attempt.json',priorUiMarkerSha:'ae8075fd14e4917443a50b0ade9830d4408fe684c217b0fcab0c8c51e11c54d4',authorization:{path:p.join(recordRoot,'authorization.json'),bytes:983,rawSha256:'420b07993f231393b8e20a3e52b59d09b2a7c4ded358427875b48010b086661c'},generationConfig:{path:p.join(sourceRoot,'contracts/acceptance/current-generation.json'),bytes:4541,rawSha256:'a75db16a28d75923583f7ce5e32f66989bf8f43e6d14dd027c2f9306d1c2e0f1'},toolchain:{node:{path:'E:\\CodexData\\Projects\\2026案件脱敏软件\\.task-work\\RG64-20261024\\dependency-repair-20261031-01\\toolchain-preparation\\toolchain\\node\\bin\\node.exe',bytes:92825416,rawSha256:'3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237'},git:{path:'E:\\CodexData\\Runtimes\\codex-runtimes\\codex-primary-runtime\\dependencies\\native\\git\\cmd\\git.exe',bytes:46464,rawSha256:'c53279919fdea03474bb23b465b3a82287157491f1bd69a5eb82dd9831582333'},csc:{path:'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',bytes:2569832,rawSha256:'46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00'}}};
const sha=raw=>createHash('sha256').update(raw).digest('hex'),check=(condition,code)=>{if(!condition)throw Error(code);};
const absolute=value=>typeof value==='string'&&/^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/iu.test(value)&&p.isAbsolute(value);
const samePath=(a,b)=>absolute(a)&&absolute(b)&&p.normalize(a).toLowerCase()===p.normalize(b).toLowerCase();
const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&same(Object.keys(value).sort(),keys.slice().sort());
const sameFilePin=(actual,expected)=>samePath(actual?.path,expected.path)&&actual?.bytes===expected.bytes&&actual?.rawSha256===expected.rawSha256;
function pin(value,path){check(exactKeys(value,['path','bytes','rawSha256'])&&absolute(value.path)&&Number.isSafeInteger(value.bytes)&&value.bytes>=0&&/^[a-f0-9]{64}$/u.test(value.rawSha256??''),'PIN_SHAPE');if(path)check(value.path===path,'FIXED_PIN_PATH');return value;}
export function verifyRawPin(raw,pin){check(Buffer.isBuffer(raw)&&raw.length===pin?.bytes&&sha(raw)===pin?.rawSha256,'RAW_PIN_MISMATCH');return raw;}
export function isDirectEntry(argvFile,moduleFile,realpath=fs.realpathSync.native){if(typeof argvFile!=='string')return false;try{return samePath(realpath(argvFile),moduleFile);}catch{return false;}}
export function validateParentRuntime({execArgv,nodeOptions,nodeTestContext,systemRoot}){check(Array.isArray(execArgv)&&execArgv.length===0&&(nodeOptions===undefined||nodeOptions==='')&&nodeTestContext===undefined,'PARENT_NODE_INJECTION_REFUSED');check(samePath(systemRoot??'C:\\Windows','C:\\Windows'),'EXACT_WINDOWS_SYSTEMROOT_REQUIRED');}
export function parseArgs(args){
 check(Array.isArray(args)&&args.length===5&&['--admit','--run'].includes(args[0])&&args[1]==='--spec'&&args[3]==='--spec-sha'&&absolute(args[2])&&/^[a-f0-9]{64}$/u.test(args[4]),'EXPLICIT_ADMIT_OR_RUN_SPEC_SHA_REQUIRED');
 return {mode:args[0].slice(2),specPath:args[2],specSha:args[4]};
}
export function validateSpec(s){
 check(exactKeys(s,['schemaVersion','qualificationId','sourceRoot','sourceCommit','recordRoot','profile','limits','commands','authorization','priorUiMarker','generationConfig','admissionFacts','admissionVerifier','toolchain','controlPins']),'SPEC_KEYS');
 check(s.schemaVersion===1&&s.qualificationId===EXPECTED.id&&s.sourceRoot===sourceRoot&&s.sourceCommit===EXPECTED.sourceCommit&&s.recordRoot===recordRoot&&s.profile===EXPECTED.profile,'FIXED_SOURCE_PROFILE_QUALIFICATION');
 check(same(s.limits,{formalG:1,uiDiagnostic:0,init:1}),'FIXED_ONCE_BUDGETS');
 check(same(s.commands,{init:['tools/acceptance/generation-lifecycle-cli.mjs','init','--root',sourceRoot],g:['tools/acceptance/run-sidecar-contention.mjs']}),'ORIGINAL_COMMANDS_NO_FLAGS');
 for(const [key,value]of Object.entries(EXPECTED.toolchain))check(same(pin(s.toolchain?.[key],value.path),value),'FIXED_TOOLCHAIN_'+key);
 check(exactKeys(s.toolchain,['node','git','csc']),'TOOLCHAIN_KEYS');
 check(same(pin(s.authorization,EXPECTED.authorization.path),EXPECTED.authorization),'AUTHORIZATION_PIN');
 check(same(pin(s.generationConfig,EXPECTED.generationConfig.path),EXPECTED.generationConfig),'GENERATION_CONFIG_PIN');
 pin(s.priorUiMarker,EXPECTED.priorUiMarkerPath);check(s.priorUiMarker.bytes===412&&s.priorUiMarker.rawSha256===EXPECTED.priorUiMarkerSha,'OLD_UI_MARKER_PIN');
 pin(s.admissionFacts,p.join(recordRoot,'admission-facts.json'));pin(s.admissionVerifier,p.join(recordRoot,'admission-readonly.mjs'));
 check(Array.isArray(s.controlPins)&&s.controlPins.length>=2,'CONTROL_PINS_REQUIRED');const seen=new Set();
 for(const row of s.controlPins){pin(row);const rel=p.relative(recordRoot,row.path);check(rel&&!p.isAbsolute(rel)&&!rel.startsWith('..')&&/\.mjs$/u.test(rel)&&!seen.has(row.path.toLowerCase()),'CONTROL_PIN_SCOPE_OR_DUPLICATE');seen.add(row.path.toLowerCase());}
 for(const path of [p.join(recordRoot,'qualification.mjs'),s.admissionVerifier.path])check(seen.has(path.toLowerCase()),'MISSING_REQUIRED_CONTROL_PIN');
 check(same(s.controlPins.find(row=>row.path===s.admissionVerifier.path),s.admissionVerifier),'VERIFIER_PIN_MISMATCH');return s;
}
export function childEnvironment(base,spec,tempRoot){
 const env={};let priorPath='';for(const [key,value]of Object.entries(base)){if(key.toLowerCase()==='path'){priorPath=value;continue;}if(/^(NODE_|GIT_)/iu.test(key)||['temp','tmp','tmpdir'].includes(key.toLowerCase()))continue;env[key]=value;}
 return {...env,PATH:[p.dirname(spec.toolchain.node.path),p.dirname(spec.toolchain.git.path),priorPath].filter(Boolean).join(';'),TEMP:tempRoot,TMP:tempRoot,TMPDIR:tempRoot};
}
function validateFacts(f,s){
 check(f?.schemaVersion===1&&f.kind==='formal-g03-readonly-admission-facts'&&f.status==='READONLY_ADMISSION_FACTS_PASS_NOT_EXECUTION'&&f.qualificationId===EXPECTED.id,'ADMISSION_FACTS_KIND');
 check(samePath(f.source?.root,sourceRoot)&&f.source.head===EXPECTED.sourceCommit&&f.source.trackedBusinessClean===true&&f.source.untrackedBusinessEmpty===true,'ADMISSION_SOURCE');
 check(sameFilePin(f.generationConfig,s.generationConfig)&&f.generationConfig.generationId==='generation-01'&&f.generationConfig.generationRoot==='artifacts/WB-08/RG64-20261024/generation-01'&&p.resolve(f.source.root,f.generationConfig.generationRoot)===EXPECTED.generationRoot,'ADMISSION_CONFIG');
 check(f.build?.files?.length===33&&f.runtime?.files===30144&&f.runtime.bytes===6120074386&&f.runtime.currentStatMatched===true&&f.runtime.exactRoots?.length===5&&f.zod?.files===828,'ADMISSION_REUSE_CLOSURE');
 check(f.contention?.profile===EXPECTED.profile&&f.contention.sourceClosure?.length>0&&f.contention.fixtures?.length===3&&f.contention.pdfGeneratorPin&&f.contention.pathBudget?.maxUtf16===235&&f.contention.pathBudget.maximumAllowed===259,'ADMISSION_ORIGINAL_G_INPUTS');
 check(sameFilePin(f.preserved?.authorizationPin,s.authorization)&&sameFilePin(f.preserved?.oldUiMarkerPin,s.priorUiMarker),'ADMISSION_PRESERVATION_PINS');
 check(['GPassed','full','WB08','WB09'].every(key=>f.gates?.[key]===false),'ADMISSION_IS_NOT_ACCEPTANCE');
}
async function preflight(s,io){
 for(const row of [s.authorization,s.priorUiMarker,s.generationConfig,...Object.values(s.toolchain),s.admissionFacts,...s.controlPins])await io.verifyPin(row);
 const auth=await io.readJson(s.authorization.path);check(auth.schemaVersion===1&&auth.id===EXPECTED.id&&auth.maxFormalG===1&&auth.maxUiDiagnostic===0&&samePath(auth.sourceRoot,sourceRoot)&&auth.sourceCommit===EXPECTED.sourceCommit&&auth.preservePreviousFailures===true&&auth.conditionsUnchanged===true,'AUTHORIZATION_SCOPE');
 check(auth.priorUiMarker?.path===s.priorUiMarker.path&&auth.priorUiMarker.bytes===s.priorUiMarker.bytes&&auth.priorUiMarker.sha256===s.priorUiMarker.rawSha256,'AUTHORIZATION_OLD_MARKER');
 for(const path of [EXPECTED.oncePath,EXPECTED.generationRoot,EXPECTED.executionRoot,EXPECTED.tempRoot,EXPECTED.tempOwnerPath,EXPECTED.resultPath])check(!await io.exists(path),'FRESHNESS_COLLISION:'+path);
 const source=await io.checkSource(s);check(source.root===sourceRoot&&source.head===EXPECTED.sourceCommit&&source.clean===true,'CURRENT_SOURCE_REFUSED');
 const facts=await io.readJson(s.admissionFacts.path);validateFacts(facts,s);const admission=await io.verifyAdmission(facts,s);check(admission?.ok===true&&admission.status==='CURRENT_READONLY_ADMISSION_FACTS_VERIFIED','CURRENT_ADMISSION_REFUSED');
 const natives=await io.checkNativeClear(s);check(Array.isArray(natives)&&natives.length===0,'NATIVE_SLOTS_NOT_CLEAR');const pure=await io.pureImports(s);check(pure?.ok===true,'ORIGINAL_MODULE_IMPORT_REFUSED');
 // Recheck the consumed files after all read-only admissions and before the once claim.
 for(const row of [s.authorization,s.priorUiMarker,s.generationConfig,...s.controlPins])await io.verifyPin(row);
 return {status:'READONLY_ADMITTED_NO_EXECUTION',admissionFacts:s.admissionFacts,admissionVerifier:s.admissionVerifier,nativeProcesses:natives,pureImports:pure,GPassed:false,full:false,WB08:false,WB09:false};
}
export async function qualify(spec,context,io){
 validateSpec(spec);check(context&&['admit','run'].includes(context.mode)&&context.specPath===EXPECTED.specPath&&/^[a-f0-9]{64}$/u.test(context.specSha??''),'FIXED_SPEC_AND_MODE');
 const admitted=await preflight(spec,io);if(context.mode==='admit')return {...admitted,specRawSha256:context.specSha,qualificationId:EXPECTED.id};
 const claim={schemaVersion:1,kind:'FORMAL_G03_ONCE_CLAIMED_NOT_ACCEPTANCE',qualificationId:EXPECTED.id,sourceRoot,sourceCommit:EXPECTED.sourceCommit,profile:EXPECTED.profile,specPath:context.specPath,specRawSha256:context.specSha,authorization:spec.authorization,admissionFacts:spec.admissionFacts,generationConfig:spec.generationConfig,node:spec.toolchain.node,priorUiMarker:spec.priorUiMarker,maxFormalG:1,maxUiDiagnostic:0,claimedAt:io.now(),parentPid:io.pid};
 const claimRawSha256=await io.claim(EXPECTED.oncePath,claim);
 const result={schemaVersion:1,qualificationId:EXPECTED.id,status:'CLAIMED',sourceRoot,sourceCommit:EXPECTED.sourceCommit,profile:EXPECTED.profile,specRawSha256:context.specSha,claimRawSha256,startedAt:io.now(),initAttempts:0,gAttempts:0,phases:[],readerProofAccepted:false,independentReview:false,exitCode:1,GPassed:false,full:false,WB08:false,WB09:false};
 try{
  const owner=await io.prepare(spec,claimRawSha256);result.tempOwner=owner;
  result.initAttempts++;const init=await io.launch({phase:'init',args:spec.commands.init,cwd:sourceRoot,spec,owner,claimRawSha256});result.phases.push(init);
  if(init.exitCode!==0||init.signal!==null||init.launchError!==null)result.status='INIT_FAILED_G_NOT_STARTED';
  else{
   result.gAttempts++;const g=await io.launch({phase:'g',args:spec.commands.g,cwd:sourceRoot,spec,owner,claimRawSha256});result.phases.push(g);
   if(g.exitCode===2&&g.signal===null&&g.launchError===null){result.status='NOT_REPRODUCED';result.exitCode=2;}
   else if(g.exitCode!==0||g.signal!==null||g.launchError!==null)result.status='FAILED_RETAINED';
   else{result.proof=await io.readProof(spec);check(result.proof?.accepted===true,'CURRENT_READER_OR_PROOF_REFUSED');result.readerProofAccepted=true;result.status='QUALIFICATION_PASSED_PENDING_INDEPENDENT_REVIEW';result.exitCode=0;}
  }
  for(const row of [spec.authorization,spec.priorUiMarker,spec.generationConfig,...spec.controlPins])await io.verifyPin(row);
 }catch(error){result.status='FAILED_RETAINED';result.exitCode=1;result.failure=String(error?.message??error);result.readerProofAccepted=false;}
 result.finishedAt=io.now();await io.writeResult(result);return result;
}
export async function execute(options,io=realIo()){
 check(options&&['admit','run'].includes(options.mode)&&samePath(options.specPath,EXPECTED.specPath)&&/^[a-f0-9]{64}$/u.test(options.specSha??''),'FIXED_SPEC_AND_MODE');
 const raw=await io.readRaw(options.specPath);verifyRawPin(raw,{bytes:raw.length,rawSha256:options.specSha});const spec=JSON.parse(raw);return qualify(spec,{...options,specPath:EXPECTED.specPath},io);
}
function readPlain(path){const before=fs.lstatSync(path,{bigint:true});check(before.isFile()&&!before.isSymbolicLink(),'PLAIN_FILE_REQUIRED');const raw=fs.readFileSync(path),after=fs.lstatSync(path,{bigint:true});check(before.dev===after.dev&&before.ino===after.ino&&before.size===after.size&&before.mtimeNs===after.mtimeNs&&before.ctimeNs===after.ctimeNs&&BigInt(raw.length)===after.size,'FILE_CHANGED_DURING_READ');return raw;}
function writeJson(path,value){const raw=Buffer.from(JSON.stringify(value,null,2)+'\n'),fd=fs.openSync(path,'wx');try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}check(readPlain(path).equals(raw),'EXCLUSIVE_RECORD_READBACK');return sha(raw);}
function exists(path){try{fs.lstatSync(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
function assertDirectory(path){const info=fs.lstatSync(path,{bigint:true});check(info.isDirectory()&&!info.isSymbolicLink()&&fs.realpathSync.native(path)===path,'PLAIN_EXACT_DIRECTORY');return info;}
const scopes=['contracts','desktop','python-core','tests','tools','templates/agent','package.json','pnpm-lock.yaml'];
function realIo(){return {
 pid:process.pid,now:()=>new Date().toISOString(),readRaw:async path=>readPlain(path),readJson:async path=>JSON.parse(readPlain(path)),exists:async path=>exists(path),
 verifyPin:async row=>verifyRawPin(readPlain(row.path),row),
 async checkSource(spec){validateParentRuntime({execArgv:process.execArgv,nodeOptions:process.env.NODE_OPTIONS,nodeTestContext:process.env.NODE_TEST_CONTEXT,systemRoot:process.env.SystemRoot});check(samePath(fs.realpathSync.native(process.execPath),spec.toolchain.node.path)&&process.version==='v24.19.0','EXACT_PINNED_NODE_REQUIRED');assertDirectory(sourceRoot);const env=childEnvironment(process.env,spec,EXPECTED.tempRoot);const git=args=>execFileSync(spec.toolchain.git.path,['--no-optional-locks',...args],{cwd:sourceRoot,encoding:'utf8',windowsHide:true,env}).trim();const head=git(['rev-parse','HEAD']);check(p.resolve(git(['rev-parse','--show-toplevel']))===sourceRoot,'EXACT_SOURCE_WORKTREE');git(['diff','--quiet','HEAD','--',...scopes]);check(git(['ls-files','--others','--exclude-standard','--',...scopes])==='','UNTRACKED_BUSINESS_SOURCE');return {root:sourceRoot,head,clean:true};},
 async verifyAdmission(facts,spec){const module=await import(pathToFileURL(spec.admissionVerifier.path).href+'?sha='+spec.admissionVerifier.rawSha256);check(typeof module.verifyCurrentAdmissionFacts==='function','ADMISSION_VERIFIER_EXPORT');const value=await module.verifyCurrentAdmissionFacts(facts);verifyRawPin(readPlain(spec.admissionVerifier.path),spec.admissionVerifier);return value;},
 async checkNativeClear(){const executable=p.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');const text=execFileSync(executable,['-NoProfile','-Command',"$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object {$_.Name -in @('MineruHost.exe','SidecarHost.exe','PathBroker.exe','SecretPrompt.exe')} | Select-Object Name,ProcessId,ParentProcessId,ExecutablePath) | ConvertTo-Json -Compress"],{encoding:'utf8',windowsHide:true}).trim();if(text==='')return [];const value=JSON.parse(text);return Array.isArray(value)?value:[value];},
 async pureImports(){const modules=await Promise.all(['tools/acceptance/sidecar-contention-generation.mjs','tools/acceptance/sidecar-contention-proof.mjs','tools/acceptance/run-sidecar-contention.mjs'].map(name=>import(pathToFileURL(p.join(sourceRoot,name)).href)));check(typeof modules[0].readCurrentContentionInputs==='function'&&typeof modules[1].assertCurrentContention==='function'&&typeof modules[2].runSidecarContention==='function','ORIGINAL_EXPORTS_REQUIRED');return {ok:true,executed:false};},
 async claim(path,value){return writeJson(path,value);},
 async prepare(spec,claimRawSha256){assertDirectory(recordRoot);assertDirectory(p.dirname(EXPECTED.tempRoot));fs.mkdirSync(EXPECTED.executionRoot);fs.mkdirSync(EXPECTED.tempRoot);const info=assertDirectory(EXPECTED.tempRoot),owner={schemaVersion:1,qualificationId:EXPECTED.id,sourceRoot,tempRoot:EXPECTED.tempRoot,claimRawSha256,createdAt:new Date().toISOString(),parentPid:process.pid,dev:String(info.dev),ino:String(info.ino),noDeletion:true};const ownerProofRawSha256=writeJson(EXPECTED.tempOwnerPath,owner);return {...owner,ownerProofRawSha256};},
 async launch(request){
  const {phase,spec,args,cwd,owner,claimRawSha256}=request;check(['init','g'].includes(phase)&&same(args,spec.commands[phase]),'PHASE_ALLOWLIST');
  verifyRawPin(readPlain(EXPECTED.tempOwnerPath),{bytes:fs.statSync(EXPECTED.tempOwnerPath).size,rawSha256:owner.ownerProofRawSha256});const identity=assertDirectory(EXPECTED.tempRoot);check(String(identity.dev)===owner.dev&&String(identity.ino)===owner.ino,'TEMP_OWNER_CHANGED');
  const stdoutPath=p.join(EXPECTED.executionRoot,phase+'.stdout.bin'),stderrPath=p.join(EXPECTED.executionRoot,phase+'.stderr.bin');const out=fs.openSync(stdoutPath,'wx');let err;try{err=fs.openSync(stderrPath,'wx');}catch(error){fs.closeSync(out);throw error;}
  return new Promise((resolve,reject)=>{
   const startedAt=new Date().toISOString();let child,launchError=null,recordError=null;
   const close=(exitCode,signal)=>{try{fs.fsyncSync(out);fs.fsyncSync(err);fs.closeSync(out);fs.closeSync(err);const stdout=readPlain(stdoutPath),stderr=readPlain(stderrPath);const row={phase,executable:spec.toolchain.node.path,argv:[...args],cwd,pid:child?.pid??null,parentPid:process.pid,startedAt,endedAt:new Date().toISOString(),exitCode,signal,launchError:launchError??recordError,claimRawSha256,stdout:{path:stdoutPath,bytes:stdout.length,rawSha256:sha(stdout)},stderr:{path:stderrPath,bytes:stderr.length,rawSha256:sha(stderr)}};writeJson(p.join(EXPECTED.executionRoot,phase+'.close.json'),row);resolve(row);}catch(error){reject(error);}};
   try{child=spawn(spec.toolchain.node.path,args,{cwd,shell:false,windowsHide:true,env:childEnvironment(process.env,spec,EXPECTED.tempRoot),stdio:['ignore',out,err]});child.once('error',error=>{launchError=error.code??error.message;});child.once('close',close);}catch(error){launchError=error.code??error.message;close(null,null);return;}
   try{writeJson(p.join(EXPECTED.executionRoot,phase+'.start.json'),{phase,executable:spec.toolchain.node.path,argv:[...args],execArgv:[],cwd,pid:child.pid??null,parentPid:process.pid,startedAt,claimRawSha256,tempOwnerProofRawSha256:owner.ownerProofRawSha256});}catch(error){recordError='PHASE_START_RECORD_FAILED:'+String(error.message);}
  });
 },
 async readProof(){const generation=await import(pathToFileURL(p.join(sourceRoot,'tools/acceptance/sidecar-contention-generation.mjs')).href),proof=await import(pathToFileURL(p.join(sourceRoot,'tools/acceptance/sidecar-contention-proof.mjs')).href);const input=await generation.readCurrentContentionInputs({sourceRoot}),receipt=JSON.parse(input.receiptRaw);proof.assertCurrentContention({receipt,eventsRaw:input.eventsRaw,expected:input.expected});return {accepted:true,status:'CURRENT_READER_AND_ASSERT_CURRENT_CONTENTION_ACCEPTED',runId:receipt.runId,generationId:receipt.generationId,profile:receipt.coordinationProfile,receiptRawSha256:sha(input.receiptRaw),eventsRawSha256:sha(input.eventsRaw)};},
 async writeResult(value){writeJson(EXPECTED.resultPath,value);}
};}
if(isDirectEntry(process.argv[1],fileURLToPath(import.meta.url))){
 try{const result=await execute(parseArgs(process.argv.slice(2)));console.log(JSON.stringify(result));process.exitCode=result.exitCode??0;}catch(error){console.error(String(error?.message??error));process.exitCode=1;}
}
