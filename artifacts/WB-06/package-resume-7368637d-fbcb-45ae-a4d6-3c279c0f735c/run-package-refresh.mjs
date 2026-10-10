// DRAFT: root must review this file, commit the candidate, then supply candidate.json.
// Does not build source, rewrite historical evidence, close WB-06, or start WB-07.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream,openSync,closeSync,constants} from 'node:fs';
import {readFile,writeFile,readdir,lstat,stat,realpath,mkdir,copyFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve,relative,sep,isAbsolute,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {runtimePathBudget} from './runtime-path-budget.mjs';
export {runtimePathBudget};
import {captureInventory,sha} from '../prepare-fix-20261009/source-inventory.mjs';

const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const runId='7368637d-fbcb-45ae-a4d6-3c279c0f735c';
const previousScope='artifacts/WB-06/package-prepare-7fea9ea2-30d2-492f-8e00-f6021819fb59';
const previousDir=join(repo,previousScope),previousRunId='7fea9ea2-30d2-492f-8e00-f6021819fb59';
const checkpointHead='54d6d2100edd8e2e8ba6bdefd2045b8157d46742';
const expectedZipSha='ace66b6d4fead79c49c06ef9ce5a7a5c761ec9d9e7f1cee2ead58a1c040e02f9',expectedZipBytes=2386286284;
const wrapperPath=join(here,'run-isolated-short.mjs');
const nativeDir=join(repo,'artifacts/WB-06/native-prepare-8d278542-dbb3-49fd-b9e0-2b3744c91fc8');
const oldRunId='b4ff6652-70aa-4b45-ab04-67ab8bf97c98';
const oldZipSha='75731a69bfbb013b4873f9182f9de2eb36fc6fc285b09c939eaa9bab3ae22d5b';
const canonicalReport='artifacts/WB-05/packaged-acceptance.json';
const zipRelative='releases/portable/legal-redactor-portable-full-wb05-candidate.zip';
const portable=join(repo,'releases/portable'),zip=join(repo,zipRelative);
const staged=join(portable,`legal-redactor-portable-full-wb06-staging-${previousRunId}.zip`);
const backup=join(portable,`legal-redactor-portable-full-wb05-candidate.previous-${oldRunId}-${previousRunId}.zip`);
const files=['ipc-acceptance-contract','journey-acceptance-contract','packaged-release-ipc-acceptance-contract',
  'packaged-release-ui-acceptance-contract','recovery-acceptance-contract','release-discard-window-acceptance-contract',
  'release-matrices-acceptance-contract','release-sign-recovery-acceptance-contract','security-acceptance-contract','shell-acceptance-contract']
  .map(name=>`tests/product/${name}.test.mjs`);
export const contractFiles=files;
const json=async(path,options={})=>{await safePath(path,{...options,file:true,nonEmpty:true});return JSON.parse(await readFile(path,'utf8'));};
const hashFile=path=>new Promise((done,fail)=>{const hash=createHash('sha256');createReadStream(path)
  .on('data',bytes=>hash.update(bytes)).on('error',fail).on('end',()=>done(hash.digest('hex')));});
const absent=async path=>{try{await lstat(path);return false;}catch(error){if(error.code!=='ENOENT')throw error;return true;}};
const save=(name,value)=>writeFile(join(here,name),JSON.stringify(value,null,2)+'\n');
const state={task:'WB-06',scope:'actual-package-prerequisite-with-reused-source-locked-archive',runId,
  status:'running',closed:false,formalAcceptance:false,productionReady:false,powerLossTested:false,
  wb07Started:false,startedAt:new Date().toISOString(),endedAt:null,steps:[],failure:null,cleanupObserved:false};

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
    await safePath(join(repo,prefix+'.log'),{file:true,...pathOptions});
    assert.equal(await hashFile(join(repo,prefix+'.log')),phase.outputSha256);
    sources.push(prefix+'.log');if(phase.name!=='extract'){
      assert.deepEqual(await json(join(repo,prefix+'.json'),pathOptions),phase.transcript,'independent raw phase differs');sources.push(prefix+'.json');
    }
    if(['publish','restart'].includes(phase.name)){
      assert.equal(resolve(phase.transcript.screenshot.path),join(repo,prefix+'.png'));
      await safePath(join(repo,prefix+'.png'),{file:true,nonEmpty:true,...pathOptions});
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
export function verifyArchiveIdentity(value){
  assert.equal(value.path,zipRelative,'archive path mismatch');assert.equal(value.bytes,expectedZipBytes,'archive bytes mismatch');
  assert.equal(value.sha256,expectedZipSha,'archive digest mismatch');return true;
}
export async function runtimeLockedPaths({pathOptions={}}={}){
  const specifications=[['markitdown','references/markitdown/runtime-lock.json','.runtime/markitdown-0.1.7'],
    ['mineru','references/mineru/runtime-lock.json','.runtime/mineru-3.4.5-cpu']];
  const runtimes=[];
  for(const [name,lockPath,packagePath] of specifications){
    const path=repositoryPath(lockPath);await safePath(path,{file:true,nonEmpty:true,...pathOptions});const bytes=await readFile(path),value=JSON.parse(bytes);
    assert.ok(Array.isArray(value.files)&&value.files.length>0);runtimes.push({name,packagePath,lockPath,lockSha256:sha(bytes),paths:value.files.map(row=>row.path)});
  }
  return runtimes;
}
export function verifyReusedBuildEvidence({candidate,previous,build,buildLogSha256,before,after}){
  assert.equal(previous.runId,previousRunId);assert.equal(previous.status,'incomplete');
  assert.equal(previous.sourceCount,candidate.sourceCount);assert.equal(previous.inventorySha256,candidate.inventorySha256);
  assert.deepEqual(before,candidate.sources,'build source inventory mismatch');assert.deepEqual(after,candidate.sources,'build source inventory mismatch');
  assert.deepEqual(build,previous.builtIdentity,'build receipt differs');assert.equal(build.profile,'full');assert.equal(resolve(build.archive),staged);
  verifyArchiveIdentity({path:zipRelative,bytes:build.archiveBytes,sha256:build.archiveSha256});
  const matches=previous.steps.filter(step=>step.name==='build-package');assert.equal(matches.length,1);const step=matches[0];
  assert.equal(step.exitCode,0,'build step exit mismatch');assert.equal(step.signal,null);assert.equal(step.error,null);assert.equal(step.log,'build-package.log');
  assert.equal(buildLogSha256,step.logSha256,'build log digest mismatch');return true;
}
async function checkpointProtected(){
  const output=readCommand('git',['diff-tree','--no-commit-id','--name-only','-r','-z',checkpointHead]);
  const paths=output.split('\0').filter(Boolean);assert.equal(paths.length,46,'checkpoint file membership drift');const map={};
  for(const name of paths){repositoryPath(name);assert.notEqual(name,canonicalReport);
    const row=spawnSync('git',['show',checkpointHead+':'+name],{cwd:repo,encoding:null,windowsHide:true,maxBuffer:16*1024*1024});
    assert.equal(row.error,undefined);assert.equal(row.status,0);assert.equal(row.signal,null);map[name]=sha(row.stdout);
  }
  return map;
}
async function automaticProtected(native,pathOptions={}){
  const prior=await json(join(previousDir,'candidate.json'),pathOptions);
  await verifyProtectedMap(prior.protectedMap,pathOptions);
  const checkpoint=await checkpointProtected();await verifyProtectedMap(checkpoint,pathOptions);
  const paths=readCommand('git',['ls-tree','-r','--name-only','-z',checkpointHead,'--',previousScope]).split('\0').filter(Boolean);
  return {...await mapHashes(['artifacts/T09.1/full-regression-acceptance.json','artifacts/T09.1/full-regression-mutations.json',
    'artifacts/WB-06/resume-a97a0b7d-d9ad-4e53-96d9-11ca5ca6c022/interruption.json',...paths,
    ...['status.json','native-target.log','native-target.isolated.json'].map(name=>relative(repo,join(nativeDir,name)).replaceAll('\\','/'))],pathOptions),
    ...prior.protectedMap,...checkpoint,...native.protectedOriginalMap};
}
async function reusedBuildGate(candidate,pathOptions={}){
  const previous=await json(join(previousDir,'status.json'),pathOptions),buildPath=join(previousDir,'build-package.log');
  const oldCandidate=await json(join(previousDir,'candidate.json'),pathOptions);
  assert.deepEqual(oldCandidate.sources,candidate.sources,'built candidate source map mismatch');
  assert.equal(oldCandidate.sourceCount,candidate.sourceCount);assert.equal(oldCandidate.inventorySha256,candidate.inventorySha256);
  await safePath(buildPath,{file:true,nonEmpty:true,...pathOptions});const buildLogSha256=await hashFile(buildPath),build=JSON.parse((await readFile(buildPath,'utf8')).trim());
  const before=await json(join(previousDir,'sources-before.json'),pathOptions),after=await json(join(previousDir,'sources-after.json'),pathOptions);
  verifyReusedBuildEvidence({candidate,previous,build,buildLogSha256,before,after});
  const failedReceipt=await json(join(previousDir,'actual-package.isolated.json'),pathOptions);
  assert.equal(failedReceipt.exitCode,1);assert.equal(failedReceipt.removed,false);
  assert.equal(await absent(failedReceipt.tempRoot),true,'original failed owned temp still present; root cleanup required');
  const failed=await json(join(repo,'artifacts/WB-05/packaged-acceptance-07873ee3-3621-4d9b-a023-230be123bf81.json'),pathOptions);
  assert.equal(failed.runId,'07873ee3-3621-4d9b-a023-230be123bf81');assert.equal(failed.status,'failed');
  assert.equal(await absent(failed.cleanup.path),true,'original failed package root still present; root cleanup required');
  await safePath(zip,{file:true,nonEmpty:true,parent:portable,...pathOptions});
  const archive={path:zipRelative,bytes:(await stat(zip)).size,sha256:await hashFile(zip)};verifyArchiveIdentity(archive);
  assert.equal(previous.oldZip.path,relative(repo,backup).replaceAll('\\','/'));assert.equal(previous.oldZip.sha256,oldZipSha);
  await safePath(backup,{file:true,nonEmpty:true,parent:portable,...pathOptions});assert.equal(await hashFile(backup),oldZipSha);assert.equal((await stat(backup)).size,previous.oldZip.bytes);
  await safePath(staged,{missing:true,parent:portable,...pathOptions});assert.equal(await absent(staged),true,'old staging unexpectedly exists');
  const manifest=await json(join(previousDir,'previous-package-manifest.json'),pathOptions);assert.equal(manifest.runId,oldRunId);assert.equal(Object.keys(manifest.entries).length,13);
  assert.deepEqual(manifest.entries,previous.previousRaw);assert.equal(previous.previousIdentity.runId,oldRunId);
  for(const [name,row] of Object.entries(manifest.entries)){
    repositoryPath(name);assert.equal(typeof row.copy,'string');assert.ok(row.copy.startsWith('previous-package/')&&!row.copy.includes('..')&&!row.copy.includes('\\'));
    const copy=join(previousDir,row.copy);await safePath(copy,{file:true,nonEmpty:row.nonEmpty,...pathOptions});assert.equal(await hashFile(copy),row.sha256);assert.equal((await stat(copy)).size,row.bytes);
    if(name!==canonicalReport){const original=repositoryPath(name);await safePath(original,{file:true,nonEmpty:row.nonEmpty,...pathOptions});assert.equal(await hashFile(original),row.sha256);}
  }
  const old=await json(join(previousDir,manifest.entries[canonicalReport].copy),pathOptions);assert.equal(old.runId,oldRunId);assert.equal(old.status,'passed');
  assert.deepEqual(old.archive,{path:zipRelative,before:oldZipSha,after:oldZipSha});assert.deepEqual(old.phases.map(row=>row.name),['extract','first','publish','restart']);
  return {schemaVersion:1,sourceRunId:previousRunId,statusPath:previousScope+'/status.json',statusSha256:await hashFile(join(previousDir,'status.json')),
    buildLogPath:previousScope+'/build-package.log',buildLogSha256,buildStep:{name:'build-package',exitCode:0,signal:null,error:null},
    candidatePath:previousScope+'/candidate.json',candidateSha256:await hashFile(join(previousDir,'candidate.json')),candidateHead:oldCandidate.head,
    sourcesBeforePath:previousScope+'/sources-before.json',sourcesBeforeSha256:await hashFile(join(previousDir,'sources-before.json')),
    sourcesAfterPath:previousScope+'/sources-after.json',sourcesAfterSha256:await hashFile(join(previousDir,'sources-after.json')),
    sourceCount:candidate.sourceCount,inventorySha256:candidate.inventorySha256,archive,oldZip:previous.oldZip,builtIdentity:build,
    previousIdentity:previous.previousIdentity,previousManifestPath:previousScope+'/previous-package-manifest.json',previousManifestSha256:await hashFile(join(previousDir,'previous-package-manifest.json')),previousRaw:manifest.entries};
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
  const reused=await reusedBuildGate(candidate,pathOptions);
  const parent=resolve(tmpdir());await safePath(parent,{parent:dirname(parent),...pathOptions});assert.equal((await lstat(parent)).isDirectory(),true);
  const pathBudget=runtimePathBudget({parent,runtimes:await runtimeLockedPaths({pathOptions})});
  for(const name of ['previous-package','current-package'])assert.equal(await absent(join(here,name)),true);
  return {mode:'read-only-preflight',verified:true,runId,head:candidate.head,sourceCount:candidate.sourceCount,
    inventorySha256:candidate.inventorySha256,candidateSha256:await hashFile(candidatePath),protectedMap:candidate.protectedMap??{},
    automaticProtectedCount:Object.keys(automaticMap).length,oldRawCount:13,reusedBuiltArchive:reused,pathBudget,
    nativePrerequisite:native.runId,nativeQueried:false,packageInvoked:false,statusWritten:false,
    closed:false,formalAcceptance:false,productionReady:false,powerLossTested:false};
}
async function copyPreviousRaw(reused){
  const target=join(here,'previous-package');await mkdir(target);const entries={};
  for(const [name,row] of Object.entries(reused.previousRaw)){
    const source=join(previousDir,row.copy),destination=join(here,row.copy);await safePath(source,{file:true,nonEmpty:row.nonEmpty});await safePath(destination,{missing:true});
    await copyFile(source,destination,constants.COPYFILE_EXCL);assert.deepEqual(await readFile(destination),await readFile(source));
    assert.equal(await hashFile(destination),row.sha256);assert.equal((await stat(destination)).size,row.bytes);
    entries[name]={...row,originalCopy:relative(repo,source).replaceAll('\\','/')};
  }
  await save('previous-package-manifest.json',{runId:oldRunId,entries});return entries;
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
    if(row.originalCopy){await safePath(repositoryPath(row.originalCopy),{file:true,nonEmpty:row.nonEmpty});assert.equal(await hashFile(repositoryPath(row.originalCopy)),row.sha256);}
    if(original&&name!==canonicalReport){await safePath(repositoryPath(name),{file:true,nonEmpty:row.nonEmpty});assert.equal(await hashFile(repositoryPath(name)),row.sha256,`historical raw changed: ${name}`);}
  }
}
async function invariant(candidate){
  assert.equal(head(),candidate.head,'HEAD changed');
  const current=await captureInventory(repo);assert.deepEqual(current,candidate.sources,'current source map drift');
  assert.equal(Object.keys(current).length,candidate.sourceCount);assert.equal(sha(JSON.stringify(current)),candidate.inventorySha256);
  assert.equal(await hashFile(join(here,'candidate.json')),state.candidateSha256,'external candidate changed');
  assert.equal(await hashFile(fileURLToPath(import.meta.url)),state.driverSha256,'driver changed');
  assert.equal(await hashFile(wrapperPath),state.wrapperSha256,'wrapper changed');
  assert.equal(await hashFile(join(here,'runtime-path-budget.mjs')),state.pathBudgetHelperSha256,'path budget helper changed');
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
  const fd=openSync(logPath,'wx');let row;const startedAt=new Date().toISOString();
  try{row=spawnSync(process.execPath,isolated?[wrapperPath,name]:args,
    {cwd:repo,windowsHide:true,stdio:['ignore',fd,fd]});}finally{closeSync(fd);}
  const step={name,args,isolated,startedAt,endedAt:new Date().toISOString(),exitCode:row.status,signal:row.signal,
    error:row.error?String(row.error.stack??row.error):null,log:relative(here,logPath),receipt:isolated?relative(here,receiptPath):null};
  state.steps.push(step);return step;
}
async function requireLaunch(step){
  step.logSha256=await hashFile(join(here,step.log));await save('status.json',state);
  // Retain failed receipts too; a nonzero child must never appear cleaned merely
  // because the later native/workspace baseline happened to match.
  if(step.isolated&&await absent(join(here,step.receipt))===false){
    step.rawReceipt=await json(join(here,step.receipt));step.receiptSha256=await hashFile(join(here,step.receipt));await save('status.json',state);
  }
  assert.equal(step.error,null);assert.equal(step.exitCode,0,step.name);assert.equal(step.signal,null);
  if(step.isolated){
    await verifyReceipt(step.rawReceipt);
    assert.match(basename(step.rawReceipt.tempRoot),/^w-[A-Za-z0-9]{6}$/u);
    assert.equal(step.rawReceipt.pathBudget.parent,state.pathBudget.parent);
    assert.equal(step.rawReceipt.pathBudget.ownedRoot,step.rawReceipt.tempRoot);
    assert.deepEqual(step.rawReceipt.pathBudget.runtimes,state.pathBudget.runtimes);
    assert.equal(step.rawReceipt.pathBudget.fileCount,state.pathBudget.fileCount);assert.ok(step.rawReceipt.pathBudget.maximum.length<260);
  }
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
  state.wrapperSha256=await hashFile(wrapperPath);state.pathBudgetHelperSha256=await hashFile(join(here,'runtime-path-budget.mjs'));await save('status.json',state);
  await checkpoint(candidate,'source-and-history-locked');
  state.reusedBuiltArchive=await reusedBuildGate(candidate);state.builtIdentity=state.reusedBuiltArchive.builtIdentity;state.oldZip=state.reusedBuiltArchive.oldZip;
  state.previousIdentity=state.reusedBuiltArchive.previousIdentity;await save('status.json',state);await checkpoint(candidate,'built-archive-reuse-verified');
  state.previousRaw=await copyPreviousRaw(state.reusedBuiltArchive);await save('status.json',state);await checkpoint(candidate,'previous-thirteen-raw-preserved');
  const parent=resolve(tmpdir());await safePath(parent,{parent:dirname(parent)});assert.equal((await lstat(parent)).isDirectory(),true);
  state.pathBudget=runtimePathBudget({parent,runtimes:await runtimeLockedPaths()});await save('status.json',state);await checkpoint(candidate,'full-runtime-path-budget-verified');
  const built=state.builtIdentity;
  const packaged=launch('actual-package',['tools/wb05/run-packaged-acceptance.mjs'],{isolated:true});await requireLaunch(packaged);
  const fresh=await json(join(repo,canonicalReport));assert.notEqual(fresh.runId,oldRunId);assert.match(fresh.runId,/^[a-f0-9-]{36}$/u);
  assert.ok(Date.parse(fresh.startedAt)>=Date.parse(packaged.startedAt));assert.equal(fresh.archive.before,built.archiveSha256);
  assert.equal(fresh.archive.after,built.archiveSha256);assert.equal(fresh.status,'passed');assert.equal(fresh.productionReady,false);
  assert.deepEqual(fresh.phases.map(row=>row.name),['extract','first','publish','restart']);
  for(const phase of fresh.phases){assert.equal(phase.exitCode,0);assert.equal(phase.signal,null);assert.equal(phase.timedOut,false);
    assert.equal(phase.abandoned,false);assert.equal(phase.launchError,null);}
  assert.equal(fresh.cleanup.absent,true);assert.equal(fresh.cleanup.nativeJournalCount,0);assert.equal(fresh.cleanup.caseLeaseCount,0);
  assert.equal(await absent(fresh.cleanup.path),true);assert.equal(Object.keys(fresh.sourceBindingsBefore).length,303);
  state.currentRaw=await copyRawSet(fresh,'current-package');assert.equal(Object.keys(state.currentRaw).length,11);state.newPackageRunId=fresh.runId;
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
  await preservedCopies(state.currentRaw);await preservedCopies(state.previousRaw);await checkpoint(candidate,'current-package-verifier-passed');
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
      state.oldRawPreserved=Boolean(state.previousRaw);
      const isolated=state.steps.filter(step=>step.isolated);
      state.cleanupObserved=isolated.length===2&&isolated.every(step=>step.rawReceipt?.removed===true&&step.rawReceipt?.managedCacheRemoved===true);
      if(state.cleanupObserved)for(const step of isolated)await verifyReceipt(step.rawReceipt);
      if(state.status==='checks-passed')assert.equal(state.cleanupObserved,true,'isolated temp cleanup not observed');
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
    const {protectedMap,reusedBuiltArchive,...receipt}=await preflight();console.log(JSON.stringify({...receipt,reusedBuiltArchive:{...reusedBuiltArchive,previousRawCount:Object.keys(reusedBuiltArchive.previousRaw).length,previousRaw:undefined},protectedCount:Object.keys(protectedMap).length}));
  }else await runRefresh();
}
