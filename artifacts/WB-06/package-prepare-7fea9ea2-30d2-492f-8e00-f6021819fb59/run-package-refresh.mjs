// DRAFT: root must review this file, commit the candidate, then supply candidate.json.
// Does not build source, rewrite historical evidence, close WB-06, or start WB-07.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream,openSync,closeSync,constants} from 'node:fs';
import {readFile,writeFile,readdir,lstat,stat,realpath,mkdir,copyFile,rename} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve,relative,sep,isAbsolute,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {captureInventory,sha} from '../prepare-fix-20261009/source-inventory.mjs';

const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const runId='7fea9ea2-30d2-492f-8e00-f6021819fb59';
const nativeDir=join(repo,'artifacts/WB-06/native-prepare-8d278542-dbb3-49fd-b9e0-2b3744c91fc8');
const oldRunId='b4ff6652-70aa-4b45-ab04-67ab8bf97c98';
const oldZipSha='75731a69bfbb013b4873f9182f9de2eb36fc6fc285b09c939eaa9bab3ae22d5b';
const canonicalReport='artifacts/WB-05/packaged-acceptance.json';
const zipRelative='releases/portable/legal-redactor-portable-full-wb05-candidate.zip';
const portable=join(repo,'releases/portable'),zip=join(repo,zipRelative);
const staged=join(portable,`legal-redactor-portable-full-wb06-staging-${runId}.zip`);
const backup=join(portable,`legal-redactor-portable-full-wb05-candidate.previous-${oldRunId}-${runId}.zip`);
const files=['ipc-acceptance-contract','journey-acceptance-contract','packaged-release-ipc-acceptance-contract',
  'packaged-release-ui-acceptance-contract','recovery-acceptance-contract','release-discard-window-acceptance-contract',
  'release-matrices-acceptance-contract','release-sign-recovery-acceptance-contract','security-acceptance-contract','shell-acceptance-contract']
  .map(name=>`tests/product/${name}.test.mjs`);
const json=async(path,options={})=>{await safePath(path,{...options,file:true,nonEmpty:true});return JSON.parse(await readFile(path,'utf8'));};
const hashFile=path=>new Promise((done,fail)=>{const hash=createHash('sha256');createReadStream(path)
  .on('data',bytes=>hash.update(bytes)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
const absent=async path=>{try{await lstat(path);return false;}catch(error){if(error.code!=='ENOENT')throw error;return true;}};
const save=(name,value)=>writeFile(join(here,name),JSON.stringify(value,null,2)+'\n');
const state={task:'WB-06',scope:'actual-package-prerequisite-after-bounded-prepare-fix',runId,
  status:'running',closed:false,formalAcceptance:false,productionReady:false,powerLossTested:false,
  wb07Started:false,startedAt:new Date().toISOString(),endedAt:null,steps:[],failure:null};

function readCommand(command,args,env=process.env){
  const row=spawnSync(command,args,{cwd:repo,env,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  assert.equal(row.error,undefined);assert.equal(row.status,0,row.stderr);assert.equal(row.signal,null);
  return row.stdout;
}
const head=()=>readCommand('git',['rev-parse','HEAD']).trim();
function contained(parent,target){
  const rel=relative(resolve(parent),resolve(target));
  assert.ok(rel!==''&&!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel),`outside required parent: ${target}`);
}
export function repositoryPath(name){
  assert.equal(typeof name,'string');assert.ok(!name.includes('\\')&&!name.includes('\0'));
  const path=resolve(repo,name);contained(repo,path);assert.equal(relative(repo,path).replaceAll('\\','/'),name);
  return path;
}
// Check every existing ancestor and the entry itself for *all* Windows reparse types,
// then resolve the containing directory. Single-file operations never traverse links.
export async function safePath(path,{file=false,nonEmpty=false,missing=false,parent=repo,reparseCheck=readCommand,realpathCheck=realpath}={}){
  const target=resolve(path);contained(parent,target);
  let cursor=target,checkPath=target;
  while(true){
    try{
      const info=await lstat(cursor);assert.equal(info.isSymbolicLink(),false,`link: ${cursor}`);
    }catch(error){if(error.code!=='ENOENT'||cursor!==target||!missing)throw error;checkPath=dirname(target);}
    const next=dirname(cursor);if(next===cursor)break;cursor=next;
  }
  // One process checks all ancestors; avoid spawning once for every shared directory.
  const output=reparseCheck('powershell.exe',['-NoProfile','-Command',
    "$ErrorActionPreference='Stop'; $check=$env:WB06_PACKAGE_CHECK_PATH; while($check){$item=Get-Item -LiteralPath $check -Force; if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint)-ne 0){throw 'reparse point refused'}; $next=Split-Path -Parent $item.FullName; if($next -eq $check){break}; $check=$next}"],
    {...process.env,WB06_PACKAGE_CHECK_PATH:checkPath});assert.equal(output.trim(),'');
  const resolvedParent=await realpathCheck(dirname(target));
  assert.equal(resolvedParent.toLowerCase(),resolve(dirname(target)).toLowerCase(),'resolved parent drift');
  if(file){const info=await lstat(target);assert.equal(info.isFile(),true,'regular file required');if(nonEmpty)assert.ok(info.size>0,'nonempty actual ZIP/JSON/PNG required');}
  return target;
}
async function verifyReceipt(receipt){
  assert.equal(receipt.exitCode,0);assert.equal(receipt.childExitCode,0);
  assert.equal(receipt.signal,null);assert.equal(receipt.failure,null);
  assert.equal(receipt.removed,true);assert.equal(receipt.managedCacheRemoved,true);
  assert.equal(typeof receipt.tempRoot,'string');assert.equal(typeof receipt.managedCacheRoot,'string');
  assert.equal(dirname(receipt.managedCacheRoot),receipt.tempRoot);
  assert.equal(await absent(receipt.tempRoot),true,'owned temp remains');
  assert.equal(await absent(receipt.managedCacheRoot),true,'managed cache remains');
  assert.ok(Number.isFinite(Date.parse(receipt.endedAt)));return true;
}
function countsOf(log){
  const counts={};for(const name of ['tests','pass','fail','cancelled','skipped','todo']){
    const rows=[...log.matchAll(new RegExp('^# '+name+' (\\d+)\\r?$','gm'))];
    assert.equal(rows.length,1,`one TAP summary required: ${name}`);counts[name]=Number(rows[0][1]);
  }return counts;
}
async function nativeGate(candidate,pathOptions={}){
  const value=await json(join(nativeDir,'status.json'),pathOptions);
  assert.equal(value.runId,'8d278542-dbb3-49fd-b9e0-2b3744c91fc8');assert.equal(value.status,'targeted-passed');
  assert.equal(value.expectedSelectedTests,1);assert.equal(value.filter,'^final region plan');
  assert.deepEqual(value.counts,{tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0});
  assert.equal(value.launcherExitCode,0);assert.equal(value.sourcesEqual,true);assert.equal(value.evidenceEqual,true);
  assert.deepEqual(value.evidenceAfter,value.evidenceBefore);
  assert.equal(value.closed,false);assert.equal(value.formalAcceptance,false);assert.ok(value.endedAt);
  assert.deepEqual(value.nativeBefore,[]);assert.deepEqual(value.nativeAfter,[]);
  assert.deepEqual(value.workspaceAfter,value.workspaceBefore);
  assert.equal(value.inventoryAfter.sourceCount,candidate.sourceCount);
  assert.equal(value.inventoryAfter.inventorySha256,candidate.inventorySha256);
  assert.deepEqual(value.inventoryAfter,value.inventoryBefore);
  const receipt=await json(join(nativeDir,'native-target.isolated.json'),pathOptions);
  assert.deepEqual(receipt,value.isolated);await verifyReceipt(receipt);
  const log=await readFile(join(nativeDir,'native-target.log'));
  assert.equal(sha(log),value.logSha256);assert.deepEqual(countsOf(log.toString('utf8')),value.counts);
  const protectedOriginalMap={};
  const originalRoots={'original':'artifacts/WB-06/final-a7ea56d5-6360-44b0-8bf3-08ce510d7d6d',
    'failed-resume':'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022',
    'first-diagnostic':'artifacts/WB-06/readiness-diagnostic-11c6ecb4-4587-47ea-9a0a-104813918056'};
  for(const [key,digest] of Object.entries(value.evidenceBefore)){
    const slash=key.indexOf('/'),prefix=key.slice(0,slash),name=key.slice(slash+1);
    assert.ok(Object.hasOwn(originalRoots,prefix));assert.ok(name&&!name.includes('/')&&!name.includes('\\'));
    const path=`${originalRoots[prefix]}/${name}`;repositoryPath(path);assert.match(digest,/^[a-f0-9]{64}$/u);protectedOriginalMap[path]=digest;
  }
  assert.deepEqual(await mapHashes(Object.keys(protectedOriginalMap),pathOptions),protectedOriginalMap);
  return {statusSha256:await hashFile(join(nativeDir,'status.json')),receiptSha256:await hashFile(join(nativeDir,'native-target.isolated.json')),
    logSha256:value.logSha256,runId:value.runId,counts:value.counts,clean:true,protectedOriginalMap};
}
function natives(){
  const output=readCommand('powershell.exe',['-NoProfile','-Command',
    "$ErrorActionPreference='Stop'; @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(SidecarHost|MineruHost|MarkItDownHost|PathBroker|AppContainerHarness|SecretPrompt)\\.exe$' -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match '2026案件脱敏软件|wb05-final-temp-|wb05-packaged-') } | Select-Object ProcessId,ParentProcessId,Name,CreationDate) | ConvertTo-Json -Compress"]);
  const value=output.trim()?JSON.parse(output):[];return Array.isArray(value)?value:[value];
}
async function directories(){
  const result={};for(const name of ['.runtime','.runtime/case-engine-recovery','.runtime/t032-native-fixture']){
    result[name]=(await readdir(join(repo,name),{withFileTypes:true})).filter(item=>item.isDirectory()).map(item=>item.name).sort();
  }return result;
}
export async function mapHashes(paths,options={}){
  const map={};for(const name of paths){const path=repositoryPath(name);await safePath(path,{file:true,...options});map[name]=await hashFile(path);}return map;
}
export async function verifyProtectedMap(expected,options={}){
  assert.ok(expected&&typeof expected==='object'&&!Array.isArray(expected),'protected map object required');
  for(const [name,digest] of Object.entries(expected)){repositoryPath(name);assert.match(digest,/^[a-f0-9]{64}$/u);}
  assert.deepEqual(await mapHashes(Object.keys(expected),options),expected,'protected digest mismatch');return true;
}
async function rawInputs(report,{old=false,pathOptions={}}={}){
  const sources=[canonicalReport,`artifacts/WB-05/packaged-acceptance-${report.runId}.json`];
  for(const phase of report.phases){
    assert.ok(['extract','first','publish','restart'].includes(phase.name));
    const prefix=`artifacts/WB-05/packaged-${phase.name}-${report.runId}`;
    assert.equal(resolve(phase.outputPath),join(repo,prefix+'.log'));
    assert.equal(await hashFile(join(repo,prefix+'.log')),phase.outputSha256);
    sources.push(prefix+'.log');if(phase.name!=='extract'){
      assert.deepEqual(await json(join(repo,prefix+'.json'),pathOptions),phase.transcript,'independent raw phase differs');sources.push(prefix+'.json');
    }
    if(['publish','restart'].includes(phase.name)){
      assert.equal(resolve(phase.transcript.screenshot.path),join(repo,prefix+'.png'));
      assert.equal(await hashFile(join(repo,prefix+'.png')),phase.transcript.screenshot.sha256);sources.push(prefix+'.png');
    }
  }
  assert.deepEqual(await readFile(join(repo,sources[0])),await readFile(join(repo,sources[1])),'independent raw report differs');
  if(old)sources.push('artifacts/WB-06/refresh-8a730e9c-b371-4022-9606-4eb276662e57/run-packaged-acceptance.log',
    'artifacts/WB-06/refresh-8a730e9c-b371-4022-9606-4eb276662e57/status.json');
  const entries={};for(const name of sources){
    const source=repositoryPath(name),nonEmpty=/\.(json|png)$/u.test(name);await safePath(source,{...pathOptions,file:true,nonEmpty});
    if(name.endsWith('.json'))await json(source,pathOptions);
    if(name.endsWith('.png')){const bytes=await readFile(source);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(bytes.length>4000);}
    entries[name]={sha256:await hashFile(source),bytes:(await stat(source)).size,nonEmpty};
  }return entries;
}
async function automaticProtected(native,pathOptions={}){
  return {...await mapHashes(['artifacts/T09.1/full-regression-acceptance.json','artifacts/T09.1/full-regression-mutations.json',
    'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022/interruption.json',
    ...['status.json','native-target.log','native-target.isolated.json'].map(name=>relative(repo,join(nativeDir,name)).replaceAll('\\','/'))],pathOptions),
    ...native.protectedOriginalMap};
}
async function candidateInput(candidatePath,pathOptions={}){
  const candidate=await json(candidatePath,pathOptions);
  assert.equal(candidate.schemaVersion,1);assert.equal(candidate.task,'WB-06');assert.equal(candidate.rootCandidateCommitted,true);
  assert.match(candidate.head,/^[a-f0-9]{40}$/u);assert.equal(candidate.head,head());
  assert.ok(Number.isFinite(Date.parse(candidate.createdAt)));const committedAt=readCommand('git',['show','-s','--format=%cI',candidate.head]).trim();
  assert.ok(Date.parse(candidate.createdAt)>=Date.parse(committedAt),'candidate must be written after candidate commit');
  assert.ok(candidate.sources&&typeof candidate.sources==='object'&&!Array.isArray(candidate.sources));
  assert.equal(Object.keys(candidate.sources).length,candidate.sourceCount);assert.ok(Number.isSafeInteger(candidate.sourceCount)&&candidate.sourceCount>0);
  for(const [name,hash] of Object.entries(candidate.sources)){repositoryPath(name);assert.match(hash,/^[a-f0-9]{64}$/u);}
  assert.equal(sha(JSON.stringify(candidate.sources)),candidate.inventorySha256);
  const actual=await captureInventory(repo);assert.deepEqual(actual,candidate.sources);assert.equal(sha(JSON.stringify(actual)),candidate.inventorySha256);
  await verifyProtectedMap(candidate.protectedMap??{},pathOptions);
  for(const name of [canonicalReport,zipRelative])assert.ok(!Object.hasOwn(candidate.protectedMap??{},name),'refreshed canonical output cannot be protected');
  return candidate;
}
export async function preflight({candidatePath=join(here,'candidate.json'),pathOptions={}}={}){
  assert.equal(await absent(join(here,'status.json')),true,'execution scope already used');
  const candidate=await candidateInput(candidatePath,pathOptions),native=await nativeGate(candidate,pathOptions);
  const automaticMap=await automaticProtected(native,pathOptions);await verifyProtectedMap(automaticMap,pathOptions);
  const old=await json(join(repo,canonicalReport),pathOptions);assert.equal(old.runId,oldRunId);assert.equal(old.status,'passed');
  assert.equal(old.archive.path,zipRelative);assert.equal(old.archive.before,oldZipSha);assert.equal(old.archive.after,oldZipSha);
  assert.deepEqual(old.phases.map(row=>row.name),['extract','first','publish','restart']);
  const raws=await rawInputs(old,{old:true,pathOptions});
  await safePath(zip,{...pathOptions,file:true,nonEmpty:true,parent:portable});assert.equal(await hashFile(zip),oldZipSha);
  for(const path of [backup,staged]){await safePath(path,{...pathOptions,missing:true,parent:portable});assert.equal(await absent(path),true);}
  for(const name of ['previous-package','current-package'])assert.equal(await absent(join(here,name)),true);
  return {mode:'read-only-preflight',verified:true,runId,head:candidate.head,sourceCount:candidate.sourceCount,
    inventorySha256:candidate.inventorySha256,candidateSha256:await hashFile(candidatePath),protectedMap:candidate.protectedMap??{},
    automaticProtectedCount:Object.keys(automaticMap).length,oldRawCount:Object.keys(raws).length,oldZipSha256:oldZipSha,
    nativePrerequisite:native.runId,nativeQueried:false,packageInvoked:false,statusWritten:false,
    closed:false,formalAcceptance:false,productionReady:false,powerLossTested:false};
}
async function copyRawSet(report,targetName,{old=false}={}){
  const raw=await rawInputs(report,{old}),target=join(here,targetName);await mkdir(target);
  const entries={};let index=0;
  for(const [name,row] of Object.entries(raw)){
    const source=repositoryPath(name);await safePath(source,{file:true,nonEmpty:row.nonEmpty});
    const targetFile=join(target,`${String(++index).padStart(2,'0')}-${basename(name)}`);await safePath(targetFile,{missing:true});
    const hash=row.sha256,bytes=row.bytes;
    await copyFile(source,targetFile,constants.COPYFILE_EXCL);assert.equal(await hashFile(targetFile),hash);assert.equal((await stat(targetFile)).size,bytes);
    entries[name]={copy:relative(here,targetFile).replaceAll('\\','/'),sha256:hash,bytes,nonEmpty:row.nonEmpty};
  }
  await save(`${targetName}-manifest.json`,{runId:report.runId,entries});return entries;
}
async function preservedCopies(entries,{original=true}={}){
  for(const [name,row] of Object.entries(entries)){
    const copy=join(here,row.copy);await safePath(copy,{file:true,nonEmpty:row.nonEmpty});assert.equal(await hashFile(copy),row.sha256);
    assert.equal((await stat(copy)).size,row.bytes);
    if(original&&name!==canonicalReport)assert.equal(await hashFile(repositoryPath(name)),row.sha256,`historical raw changed: ${name}`);
  }
}
async function invariant(candidate){
  assert.equal(head(),candidate.head,'HEAD changed');
  const current=await captureInventory(repo);assert.deepEqual(current,candidate.sources,'current source map drift');
  assert.equal(Object.keys(current).length,candidate.sourceCount);assert.equal(sha(JSON.stringify(current)),candidate.inventorySha256);
  assert.equal(await hashFile(join(here,'candidate.json')),state.candidateSha256,'external candidate changed');
  assert.equal(await hashFile(fileURLToPath(import.meta.url)),state.driverSha256,'driver changed');
  assert.deepEqual(await mapHashes(Object.keys(candidate.protectedMap??{})),candidate.protectedMap??{},'protected raw changed');
  if(state.automaticProtectedMap)assert.deepEqual(await mapHashes(Object.keys(state.automaticProtectedMap)),state.automaticProtectedMap,'automatic protected raw changed');
  if(state.previousRaw)await preservedCopies(state.previousRaw);
  return current;
}
async function checkpoint(candidate,name){
  await invariant(candidate);const native=natives(),workspace=await directories();
  assert.deepEqual(native,[],'native residue or concurrent native work');assert.deepEqual(workspace,state.workspaceBefore,'new workspace directories');
  state.checkpoints??=[];state.checkpoints.push({name,at:new Date().toISOString(),native,workspace});await save('status.json',state);
}
function launch(name,args,{isolated=false}={}){
  const logPath=join(here,name+'.log'),receiptPath=join(here,name+'.isolated.json');
  const wrapper=isolated?`import {runWithIsolatedTemp} from ${JSON.stringify(pathToFileURL(join(repo,'tools/regression/run-isolated-wb05-final.mjs')).href)};import {testEnvironment} from ${JSON.stringify(pathToFileURL(join(repo,'tools/regression/test-process.mjs')).href)};const r=await runWithIsolatedTemp({command:process.execPath,args:${JSON.stringify(args)},cwd:${JSON.stringify(repo)},env:testEnvironment({...process.env,pnpm_config_verify_deps_before_run:'warn'}),receiptPath:${JSON.stringify(receiptPath)}});console.log(JSON.stringify(r));process.exitCode=r.exitCode;`:null;
  const fd=openSync(logPath,'wx');let row;const startedAt=new Date().toISOString();
  try{row=spawnSync(process.execPath,isolated?['--input-type=module','-e',wrapper]:args,
    {cwd:repo,windowsHide:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}
  const step={name,args,isolated,startedAt,endedAt:new Date().toISOString(),exitCode:row.status,signal:row.signal,
    error:row.error?String(row.error.stack??row.error):null,log:relative(here,logPath),receipt:isolated?relative(here,receiptPath):null};
  state.steps.push(step);return step;
}
async function requireLaunch(step){
  step.logSha256=await hashFile(join(here,step.log));await save('status.json',state);
  assert.equal(step.error,null);assert.equal(step.exitCode,0,step.name);assert.equal(step.signal,null);
  if(step.isolated){step.rawReceipt=await json(join(here,step.receipt));step.receiptSha256=await hashFile(join(here,step.receipt));await verifyReceipt(step.rawReceipt);}
  await save('status.json',state);
}

export async function runRefresh(){
// No resumption/overwrite: a failed attempt needs root review and a new execution scope.
assert.equal(await absent(join(here,'status.json')),true,'execution scope already used');
let candidate=null;
await save('status.json',state);
try{
  candidate=await candidateInput(join(here,'candidate.json'));
  const actual=await captureInventory(repo);assert.deepEqual(actual,candidate.sources);assert.equal(sha(JSON.stringify(actual)),candidate.inventorySha256);
  state.head=candidate.head;state.sourceCount=candidate.sourceCount;state.inventorySha256=candidate.inventorySha256;
  state.candidateSha256=await hashFile(join(here,'candidate.json'));state.driverSha256=await hashFile(fileURLToPath(import.meta.url));
  state.nativePrerequisite=await nativeGate(candidate);
  state.automaticProtectedMap=await automaticProtected(state.nativePrerequisite);
  state.nativeBefore=natives();assert.deepEqual(state.nativeBefore,[]);state.workspaceBefore=await directories();
  state.protectedBefore=await mapHashes(Object.keys(candidate.protectedMap??{}));assert.deepEqual(state.protectedBefore,candidate.protectedMap??{});
  assert.ok(!Object.hasOwn(candidate.protectedMap??{},canonicalReport),'canonical package report is refreshed, not protected');
  await save('sources-before.json',actual);await save('status.json',state);
  await checkpoint(candidate,'pre-archive');
  const old=await json(join(repo,canonicalReport));assert.equal(old.runId,oldRunId);assert.equal(old.status,'passed');
  assert.equal(old.archive.path,zipRelative);assert.equal(old.archive.before,oldZipSha);assert.equal(old.archive.after,oldZipSha);
  assert.deepEqual(old.phases.map(row=>row.name),['extract','first','publish','restart']);
  // Deliberately no current-package check of this now-stale, historical report.
  state.previousRaw=await copyRawSet(old,'previous-package',{old:true});
  state.previousIdentity={runId:old.runId,sourceBindings:Object.keys(old.sourceBindingsBefore).length,
    payloadBindings:Object.keys(old.packageBindings).length,archive:old.archive};await save('status.json',state);
  await safePath(zip,{file:true,nonEmpty:true,parent:portable});assert.equal(await hashFile(zip),oldZipSha);
  const oldBytes=(await stat(zip)).size;await safePath(backup,{missing:true,parent:portable});assert.equal(await absent(backup),true);
  await safePath(staged,{missing:true,parent:portable});assert.equal(await absent(staged),true);
  // One verified file rename inside releases/portable, never a directory move or broad deletion.
  await rename(zip,backup);await safePath(backup,{file:true,nonEmpty:true,parent:portable});assert.equal(await hashFile(backup),oldZipSha);
  assert.equal((await stat(backup)).size,oldBytes);state.oldZip={path:relative(repo,backup).replaceAll('\\','/'),bytes:oldBytes,sha256:oldZipSha};
  await save('status.json',state);await checkpoint(candidate,'old-zip-preserved');
  const builder=`import {buildPortable} from ${JSON.stringify(pathToFileURL(join(repo,'tools/portable/build-portable.mjs')).href)};const b=await buildPortable('full',{rootDir:${JSON.stringify(repo)},out:${JSON.stringify(staged)}});console.log(JSON.stringify({profile:b.profile.id,archive:b.archive,archiveBytes:b.archiveBytes,archiveSha256:b.archiveSha256,totals:b.totals}));`;
  const build=launch('build-package',['--input-type=module','-e',builder]);await requireLaunch(build);
  await safePath(staged,{file:true,nonEmpty:true,parent:portable});const built=JSON.parse((await readFile(join(here,build.log),'utf8')).trim());
  assert.equal(built.profile,'full');assert.equal(resolve(built.archive),staged);assert.equal((await stat(staged)).size,built.archiveBytes);
  assert.match(built.archiveSha256,/^[a-f0-9]{64}$/u);assert.equal(await hashFile(staged),built.archiveSha256);assert.notEqual(built.archiveSha256,oldZipSha);
  state.builtIdentity=built;await save('status.json',state);await checkpoint(candidate,'package-built-no-native');
  assert.equal(await absent(zip),true);await safePath(zip,{missing:true,parent:portable});await safePath(staged,{file:true,nonEmpty:true,parent:portable});
  await rename(staged,zip);await safePath(zip,{file:true,nonEmpty:true,parent:portable});assert.equal(await hashFile(zip),built.archiveSha256);
  assert.equal((await stat(zip)).size,built.archiveBytes);assert.equal(await hashFile(backup),oldZipSha);
  await checkpoint(candidate,'canonical-new-zip');
  const packaged=launch('actual-package',['tools/wb05/run-packaged-acceptance.mjs'],{isolated:true});await requireLaunch(packaged);
  const fresh=await json(join(repo,canonicalReport));assert.notEqual(fresh.runId,oldRunId);assert.match(fresh.runId,/^[a-f0-9-]{36}$/u);
  assert.ok(Date.parse(fresh.startedAt)>=Date.parse(packaged.startedAt));assert.equal(fresh.archive.before,built.archiveSha256);
  assert.equal(fresh.archive.after,built.archiveSha256);assert.equal(fresh.status,'passed');assert.equal(fresh.productionReady,false);
  assert.deepEqual(fresh.phases.map(row=>row.name),['extract','first','publish','restart']);
  for(const phase of fresh.phases){assert.equal(phase.exitCode,0);assert.equal(phase.signal,null);assert.equal(phase.timedOut,false);
    assert.equal(phase.abandoned,false);assert.equal(phase.launchError,null);}
  assert.equal(fresh.cleanup.absent,true);assert.equal(fresh.cleanup.nativeJournalCount,0);assert.equal(fresh.cleanup.caseLeaseCount,0);
  assert.equal(await absent(fresh.cleanup.path),true);assert.equal(Object.keys(fresh.sourceBindingsBefore).length,303);
  state.currentRaw=await copyRawSet(fresh,'current-package');state.newPackageRunId=fresh.runId;
  state.currentIdentity={runId:fresh.runId,archive:fresh.archive,sourceBindings:Object.keys(fresh.sourceBindingsBefore).length,
    payloadBindings:Object.keys(fresh.packageBindings).length};await save('status.json',state);await checkpoint(candidate,'actual-package-passed');
  const targeted=launch('ten-contracts',['--test','--test-reporter=tap','--test-concurrency=1',...files],{isolated:true});await requireLaunch(targeted);
  targeted.counts=countsOf(await readFile(join(here,targeted.log),'utf8'));assert.ok(targeted.counts.tests>0);
  assert.equal(targeted.counts.pass,targeted.counts.tests);for(const key of ['fail','cancelled','skipped','todo'])assert.equal(targeted.counts[key],0);
  state.targetedFiles=files;await save('status.json',state);await checkpoint(candidate,'ten-contracts-passed');
  // The explicit current verifier runs only after the actual refresh and targeted contracts.
  const {verifyCurrentV2Package}=await import(pathToFileURL(join(repo,'tools/wb05/current-package-evidence.mjs')).href);
  const verified=await verifyCurrentV2Package(repo);assert.equal(verified.runId,fresh.runId);assert.equal(verified.archive.before,built.archiveSha256);
  const {selectedWB05Payload}=await import(pathToFileURL(join(repo,'tools/wb05/packaged-payload.mjs')).href);
  assert.equal(Object.keys(verified.packageBindings).length,selectedWB05Payload(repo).length);
  await preservedCopies(state.currentRaw);await preservedCopies(state.previousRaw);
  state.currentPackageVerified=true;state.status='checks-passed';
}catch(error){state.status='incomplete';state.failure=String(error.stack??error);}
finally{
  try{
    if(candidate&&state.candidateSha256){
      const after=await invariant(candidate);await save('sources-after.json',after);state.sourcesEqual=true;
      state.protectedAfter=await mapHashes(Object.keys(candidate.protectedMap??{}));state.protectedEqual=true;
      state.automaticProtectedAfter=await mapHashes(Object.keys(state.automaticProtectedMap??{}));state.automaticProtectedEqual=true;
      state.nativeAfter=natives();state.workspaceAfter=await directories();assert.deepEqual(state.nativeAfter,[]);
      assert.deepEqual(state.workspaceAfter,state.workspaceBefore);
      if(state.oldZip){await safePath(backup,{file:true,nonEmpty:true,parent:portable});assert.equal(await hashFile(backup),oldZipSha);assert.equal((await stat(backup)).size,state.oldZip.bytes);}
      if(state.currentRaw)await preservedCopies(state.currentRaw);
      state.oldRawPreserved=Boolean(state.previousRaw);state.cleanupObserved=true;
    }
  }catch(error){state.status='incomplete';state.failure=[state.failure,String(error.stack??error)].filter(Boolean).join('\n');}
  state.endedAt=new Date().toISOString();await save('status.json',state);
}
console.log(JSON.stringify({status:state.status,runId,newPackageRunId:state.newPackageRunId,
  closed:false,formalAcceptance:false,productionReady:false,failure:state.failure}));
process.exitCode=state.status==='checks-passed'?0:1;

}
if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);assert.ok(args.length===0||(args.length===1&&args[0]==='--preflight'),'only --preflight is accepted');
  if(args[0]==='--preflight'){
    const {protectedMap,...receipt}=await preflight();console.log(JSON.stringify({...receipt,protectedCount:Object.keys(protectedMap).length}));
  }else await runRefresh();
}
