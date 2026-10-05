import assert from 'node:assert/strict';
import { spawn,execFileSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { readFile,writeFile,mkdir,mkdtemp,readdir,lstat,realpath } from 'node:fs/promises';
import { dirname,join,resolve,relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { runners,verifyManifest,verifyEvidence } from './release-sign-recovery-window-report.mjs';
import { phaseOutcome } from './release-ipc-window-report.mjs';
import { releasePhaseBudgetMs } from '../../desktop/electron/release-ipc-acceptance-budget.ts';
import { finishReleaseWindow } from './release-window-cleanup.mjs';
import { phaseBudgetMs } from './release-sensitive-budget.mjs';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),artifacts=join(repo,'artifacts/WB-04b');
const runId=randomUUID(),sha=b=>createHash('sha256').update(b).digest('hex');
await mkdir(artifacts,{recursive:true});
const reuseArgument=process.argv.find(arg=>arg.startsWith('--input-root='));
const root=reuseArgument?resolve(reuseArgument.slice('--input-root='.length)):await mkdtemp(join(repo,'.wb04a-release-'));
assert.match(relative(repo,root).replaceAll('\\','/'),/^\.wb04a-release-[A-Za-z0-9]+$/u);
const rootInfo=await lstat(root),rootReal=await realpath(root);assert.equal(rootInfo.isSymbolicLink(),false);assert.equal(rootReal,root);
const sources=execFileSync('git',['-c','core.autocrlf=false','-c','core.quotepath=false','ls-files','--','desktop','python-core/desensitizer_core','contracts','references','tests/product/fixtures','tests/fixtures/T03.4','package.json'],{cwd:repo,encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/u);
sources.push(...execFileSync('git',['-c','core.autocrlf=false','-c','core.quotepath=false','ls-files','--','tools/acceptance','tools/review/atomic_release_harness.py'],{cwd:repo,encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/u));
sources.push(...runners,'tools/acceptance/release-sensitive-controls.mjs','tools/acceptance/release-sign-recovery-window-report.mjs',
  'tools/acceptance/run-release-sign-recovery-window.mjs','desktop/electron/release-sign-recovery-acceptance.ts',
  'tools/acceptance/verify-release-sign-recovery-window.mjs',
  'tools/acceptance/release-sensitive-budget.mjs','tools/portable/journey/ui-controls.mjs',
  'tools/portable/packaged-sensitive-report.mjs',
  'out/main/index.js','out/preload/index.js','out/renderer/index.html','out/native/SidecarHost.exe','out/native/PathBroker.exe',
  'out/native/SecretPrompt.exe','out/native/SidecarIntegrity.cs','.runtime/python/python.exe');
for(const directory of ['out/main/chunks','out/renderer/assets'])for(const name of await readdir(join(repo,directory)))sources.push(`${directory}/${name}`);
const paths=[...new Set(sources)].sort();
const hashes=async()=>Object.fromEntries(await Promise.all(paths.map(async name=>[name,sha(await readFile(join(repo,name)))])));
const manifest={version:1,runners,sources:await hashes()},manifestName=`sensitive-manifest-${runId}.json`,manifestPath=join(artifacts,manifestName);
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');const manifestSha256=sha(await readFile(manifestPath));
await verifyManifest(manifestPath,manifestSha256,repo);
const report={task:'WB-04b',runId,status:'running',failure:null,startedAt:new Date().toISOString(),manifestSha256,manifestPath:manifestName,
  sourceHashes:manifest.sources,sourceHashesAfter:null,phases:[],cleanup:{absent:false,nativeJournalCount:null,caseLeaseCount:null},
  closing:{phase:'closing',measurement:false,exitCode:null},scope:'Local Windows synthetic; real renderer controls, actual native worker, independent process restart'};
if(reuseArgument){
  const checkpoint=await readFile(join(root,'before-sensitive-manifest.json')),golden=JSON.parse(checkpoint);
  assert.equal(golden.caseRoot,JSON.parse(await readFile(join(root,'saved.json'),'utf8')).caseRoot);
  for(const [name,digest] of Object.entries(golden.files))assert.equal(sha(await readFile(join(golden.caseRoot,name))),digest,`input checkpoint drift: ${name}`);
  const checkpointName=`sensitive-input-${runId}.json`;await writeFile(join(artifacts,checkpointName),checkpoint);
  const originalArg=process.argv.find(arg=>arg.startsWith('--initializer-report='));assert.ok(originalArg,'input reuse needs actual initializer evidence');
  const originalPath=resolve(artifacts,originalArg.slice('--initializer-report='.length));assert.equal(dirname(originalPath),artifacts);
  const originalRaw=await readFile(originalPath),original=JSON.parse(originalRaw);assert.equal(original.task,'WB-04b');assert.equal(original.cleanup.path,root);
  const initialization=original.phases[0];assert.equal(initialization.phase,'prepare');assert.equal(initialization.exitCode,0);assert.equal(initialization.status,'passed');
  report.fixture={mode:'reused-original-initialization',checkpointPath:checkpointName,checkpointSha256:sha(checkpoint),files:Object.keys(golden.files).length,
    initializerReportPath:relative(artifacts,originalPath),initializerReportSha256:sha(originalRaw),initializerRunId:original.runId,
    initializerParentExit:original.status==='passed'?0:1,initializationPhaseExit:initialization.exitCode,
    scope:'Original initialization completed; its parent failed loading the next QA entry. Fresh preparation verifies the same published bytes without OCR/reinitialization.'};
}
const reportPath=join(artifacts,`sensitive-window-${runId}.json`),persist=()=>writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
await persist();
async function child(phase){
  const start=new Date().toISOString();
  const env={...process.env,WB04A_RELEASE_ROOT:root,WB04A_RELEASE_RUN_ID:runId,WB04A_RELEASE_PHASE:'publish',
    WB04B_PHASE:phase,WB04B_MANIFEST:manifestPath,WB04B_MANIFEST_SHA:manifestSha256,WB04B_REUSE_INPUT:reuseArgument?'1':'0'};
  delete env.ELECTRON_RENDERER_URL;delete env.ELECTRON_RUN_AS_NODE;
  console.log(`[wb04b parent] ${phase} starting`);
  const exit=await new Promise((resolve,reject)=>{
    const proc=spawn(electron,[join(repo,runners[0]),`--user-data-dir=${join(root,'profile-'+phase)}`,'--disable-gpu'],{cwd:repo,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const chunks=[];let timedOut=false;
    const append=b=>{chunks.push(b);process.stdout.write(b);};proc.stdout.on('data',append);proc.stderr.on('data',append);
    const timer=setTimeout(()=>{timedOut=true;proc.kill();},phase==='prepare'&&!reuseArgument?releasePhaseBudgetMs.publish:phaseBudgetMs(phase));
    proc.once('error',error=>{clearTimeout(timer);reject(error);});
    proc.once('close',(code,signal)=>{clearTimeout(timer);const raw=Buffer.concat(chunks);resolve({pid:proc.pid,code,signal,timedOut,raw,output:raw.toString('utf8')});});
  });
  const outputPath=`sensitive-${phase}-child-${runId}.log`;await writeFile(join(artifacts,outputPath),exit.raw);
  assert.equal(exit.code,0,`${phase} exit ${exit.code}; ${exit.output.slice(-1200)}`);assert.equal(exit.signal,null);assert.equal(exit.timedOut,false);
  const artifactPath=`sensitive-${phase}-${runId}.json`;
  if(phase==='prepare'&&!reuseArgument){
    const verdict=phaseOutcome(exit.output,exit,'publish',runId);assert.equal(verdict.ok,true,verdict.message);
    const originalPath=join(repo,'artifacts/WB-04',`release-publish-${runId}.json`),raw=await readFile(originalPath),original=JSON.parse(raw);
    assert.equal(original.readings.pid,exit.pid);assert.deepEqual(original.checks,verdict.verdict.checks);
    const prepared={task:'WB-04b',runId,phase,pid:exit.pid,manifestSha256,status:'passed',checks:['published-input'],
      timeline:[{seq:1,stage:'published-input',event:'started',pid:exit.pid,at:start},{seq:2,stage:'published-input',event:'completed',pid:exit.pid,at:new Date().toISOString()}],
      preparation:{artifactPath:originalPath,sha256:sha(raw),originalChecks:original.checks}};
    await writeFile(join(artifacts,artifactPath),JSON.stringify(prepared,null,2)+'\n');
  }
  const raw=await readFile(join(artifacts,artifactPath)),artifact=JSON.parse(raw);
  assert.equal(artifact.pid,exit.pid);assert.equal(artifact.runId,runId);assert.equal(artifact.manifestSha256,manifestSha256);
  report.phases.push({...artifact,exitCode:exit.code,signal:exit.signal,timedOut:exit.timedOut,
    artifactPath,artifactSha256:sha(raw),outputPath,outputSha256:sha(exit.raw)});await persist();
}
try{
  for(const phase of ['prepare','actions','restart','fault']){await verifyManifest(manifestPath,manifestSha256,repo);await child(phase);}
  report.sourceHashesAfter=await hashes();assert.deepEqual(report.sourceHashesAfter,report.sourceHashes);
  const retained=await finishReleaseWindow(root,false);assert.equal(retained.nativeJournalCount,0);assert.equal(retained.caseLeaseCount,0);
  const preassessment=await verifyEvidence({...report,status:'passed',cleanup:{...retained,absent:true}},artifacts,repo,{pendingClosing:true});
  assert.equal(preassessment.ok,true,preassessment.message);
  const now=await lstat(root);assert.equal(now.isSymbolicLink(),false);assert.equal(now.dev,rootInfo.dev);assert.equal(now.ino,rootInfo.ino);assert.equal(await realpath(root),rootReal);
  report.cleanup=await finishReleaseWindow(root,true);report.status='passed';await persist();
  const closing=await new Promise((resolve,reject)=>{const p=spawn(process.execPath,[join(repo,'tools/acceptance/verify-release-sign-recovery-window.mjs'),reportPath],{cwd:repo,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let out='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;p.kill();},60000);
    p.stdout.on('data',b=>{out+=b;});p.stderr.on('data',b=>{out+=b;});
    p.once('error',error=>{clearTimeout(timer);reject(error);});p.once('close',(code,signal)=>{clearTimeout(timer);resolve({pid:p.pid,code,signal,output:out,timedOut});});});
  await writeFile(join(artifacts,`sensitive-closing-${runId}.log`),closing.output);assert.equal(closing.code,0,closing.output);assert.equal(closing.signal,null);assert.equal(closing.timedOut,false);
  report.closing={...report.closing,exitCode:closing.code,pid:closing.pid,outputPath:`sensitive-closing-${runId}.log`,outputSha256:sha(await readFile(join(artifacts,`sensitive-closing-${runId}.log`)))};
  const closed=await verifyEvidence(report,artifacts,repo);assert.equal(closed.ok,true,closed.message);
}catch(error){report.status='failed';report.failure=error.stack??String(error);report.sourceHashesAfter=await hashes().catch(()=>null);
  report.cleanup=await finishReleaseWindow(root,false).catch(error=>({absent:false,error:String(error)}));process.exitCode=1;
}finally{report.finishedAt=new Date().toISOString();await persist();if(report.status==='passed')await writeFile(join(artifacts,'sensitive-window-current.json'),await readFile(reportPath));
  console.log(JSON.stringify({task:'WB-04b',runId,status:report.status,reportPath,cleanup:report.cleanup,failure:report.failure}));}
