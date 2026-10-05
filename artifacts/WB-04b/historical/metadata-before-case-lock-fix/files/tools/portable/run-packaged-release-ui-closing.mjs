import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile,writeFile,lstat,realpath,readdir,rm } from 'node:fs/promises';
import { dirname,basename,join,resolve,relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { derivePackagedCheckerRepair,verifyPackagedCheckerRepair,verifyPackagedClosingRecords,repairSources,rawSha,sourceSha } from './packaged-checker-repair.mjs';
import { packagedSensitiveOutcome } from './packaged-sensitive-report.mjs';
import { verifySensitiveBootstrap } from './journey/verify-sensitive-bootstrap.mjs';
import { verifyArchiveIdentity } from './archive-identity.mjs';

const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),artifacts=join(repo,'artifacts/WB-04');
const mode=process.argv[2];
async function verify(report,pendingCleanup){
  await verifyPackagedCheckerRepair(report,repo);
  const candidate=pendingCleanup?{...report,cleanup:{...report.cleanup,absent:true}}:report;
  const verdict=packagedSensitiveOutcome(candidate);assert.equal(verdict.ok,true,verdict.message);
  await verifyArchiveIdentity(report.archive,join(repo,'releases/portable/legal-redactor-portable-full-0.1.0.zip'));
  for(const [name,digest] of Object.entries(report.checkerRepair.rawEvidence))assert.equal(rawSha(await readFile(resolve(repo,name))),digest,`raw evidence drift: ${name}`);
  for(const [name,binding] of Object.entries(report.packageBindings)){
    assert.equal(binding.packaged,binding.current);assert.equal(rawSha(await readFile(join(repo,name))),binding.current);
  }
  const manifest=await readFile(report.sensitiveBootstrap.path);assert.equal(rawSha(manifest),report.sensitiveBootstrap.sha256);
  if(pendingCleanup)await verifySensitiveBootstrap(report.sensitiveBootstrap.path,report.sensitiveBootstrap.sha256);
  else {assert.equal(existsSync(report.cleanup.path),false);await verifyPackagedClosingRecords(report,repo,{pendingClosing:mode==='--closing'});}
}
async function independent(path,phase){
  const outputPath=join(artifacts,`packaged-${phase}-${JSON.parse(await readFile(path,'utf8')).runId}.log`);
  const result=await new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[fileURLToPath(import.meta.url),`--${phase}`,path],{cwd:repo,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;p.kill();},60000);
    p.stdout.on('data',b=>{output+=b;});p.stderr.on('data',b=>{output+=b;});
    p.once('error',error=>{clearTimeout(timer);reject(error);});p.once('close',(exitCode,signal)=>{clearTimeout(timer);resolve({pid:p.pid,exitCode,signal,timedOut,output});});
  });
  await writeFile(outputPath,result.output);assert.equal(result.exitCode,0,result.output);assert.equal(result.signal,null);assert.equal(result.timedOut,false);
  return {phase,measurement:false,pid:result.pid,exitCode:result.exitCode,outputPath:relative(repo,outputPath),outputSha256:rawSha(Buffer.from(result.output))};
}
if(mode==='--preclosing'||mode==='--closing'){
  const report=JSON.parse(await readFile(process.argv[3],'utf8'));await verify(report,mode==='--preclosing');
  console.log(JSON.stringify({task:'WB-04b',phase:mode.slice(2),measurement:false,status:'passed',pid:process.pid,
    runId:report.runId,originalReportSha256:report.checkerRepair.originalReportSha256,bootstrapSha256:report.sensitiveBootstrap.sha256}));
}else{
  const originalPath=resolve(mode??''),archivePath=resolve(process.argv[3]??'');assert.equal(dirname(originalPath),artifacts);
  const raw=await readFile(originalPath),original=JSON.parse(raw),current={};
  for(const name of Object.keys(original.sourceHashes))current[name]=sourceSha(name,await readFile(join(repo,name)));
  const report=derivePackagedCheckerRepair(original,current),root=resolve(report.cleanup.path);
  assert.equal(dirname(root),resolve(tmpdir()));assert.match(basename(root),/^wb04a-packaged-ui-[A-Za-z0-9]+$/u);
  const info=await lstat(root),physical=await realpath(root);assert.equal(info.isSymbolicLink(),false);assert.equal(physical,root);
  const archiveRaw=await readFile(archivePath);
  const rawEvidence={};
  for(const phase of report.phases){
    const path=join(artifacts,`packaged-release-ui-${phase.name}-${report.runId}.json`),bytes=await readFile(path);
    assert.deepEqual(JSON.parse(bytes),phase.transcript);rawEvidence[relative(repo,path)]=rawSha(bytes);
    rawEvidence[relative(repo,phase.outputPath)]=rawSha(await readFile(phase.outputPath));
    for(const shot of [phase.transcript.screenshot,phase.transcript.sensitive?.screenshot].filter(Boolean)){
      const bytes=await readFile(shot.path);assert.equal(rawSha(bytes),shot.sha256);assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      rawEvidence[relative(repo,shot.path)]=rawSha(bytes);
    }
  }
  report.checkerRepair={kind:'signing-status-control',originalReportPath:relative(repo,originalPath),originalReportSha256:rawSha(raw),
    archivedCheckerPath:relative(repo,archivePath),archivedCheckerSha256:rawSha(archiveRaw),rawEvidence,
    verificationSources:Object.fromEntries(await Promise.all(repairSources.map(async name=>[name,rawSha(await readFile(join(repo,name)))]))),
    startedAt:new Date().toISOString(),scope:'Checker-only reassessment; all three measured application processes preserved; original parent exit1 retained'};
  const reportPath=join(artifacts,`packaged-release-ui-${report.runId}-closing-repair.json`);
  const persist=()=>writeFile(reportPath,JSON.stringify(report,null,2)+'\n');await persist();
  report.checkerRepair.preclosing=await independent(reportPath,'preclosing');
  assert.ok(!report.phases.some(p=>p.pid===report.checkerRepair.preclosing.pid));
  const workspaceId=report.phases[0].transcript.workspaceId;assert.match(workspaceId,/^[a-f0-9-]{36}$/u);
  const caseRoot=join(root,'localappdata/CaseRedactor/workspaces',workspaceId);
  assert.ok(relative(root,caseRoot)&&!relative(root,caseRoot).startsWith('..'));
  const paths=[join(root,'localappdata/CaseRedactor/workspaces/.sidecar-runtime'),join(root,'localappdata/CaseRedactor/workspaces/.mineru-runtime'),
    ...['first','publish','restart'].map(name=>join(root,`profile-${name}/engine/recovery`))];
  for(const path of paths)if(existsSync(path))assert.equal((await readdir(path)).length,0,`pending native journal: ${path}`);
  assert.equal(existsSync(join(caseRoot,'04_审计与恢复/.path-lease.json')),false);
  const now=await lstat(root);assert.equal(now.dev,info.dev);assert.equal(now.ino,info.ino);assert.equal(await realpath(root),physical);
  await rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:500});
  report.cleanup={...report.cleanup,absent:!existsSync(root),preserved:false};await persist();
  report.checkerRepair.closing=await independent(reportPath,'closing');
  assert.ok(!report.phases.some(p=>p.pid===report.checkerRepair.closing.pid));assert.notEqual(report.checkerRepair.closing.pid,report.checkerRepair.preclosing.pid);
  report.checkerRepair.finishedAt=new Date().toISOString();await verify(report,false);await persist();
  await writeFile(join(artifacts,'packaged-release-ui.json'),await readFile(reportPath));
  console.log(JSON.stringify({task:'WB-04b',status:'passed',runId:report.runId,measurementRepeated:false,originalParentExit:1,
    preclosing:report.checkerRepair.preclosing,closing:report.checkerRepair.closing,cleanup:report.cleanup,reportPath}));
}
