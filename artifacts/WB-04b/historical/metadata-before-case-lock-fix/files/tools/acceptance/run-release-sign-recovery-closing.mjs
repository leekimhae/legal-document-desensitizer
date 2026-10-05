import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile,writeFile,lstat,realpath } from 'node:fs/promises';
import { dirname,join,resolve,relative,isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvidence } from './release-sign-recovery-window-report.mjs';
import { finishReleaseWindow } from './release-window-cleanup.mjs';

// Repair the checker only; original failed parent and all measured bytes remain immutable.
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),artifacts=join(repo,'artifacts/WB-04b');
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const originalPath=resolve(process.argv[2]??''),archivePath=resolve(process.argv[3]??'');
assert.equal(dirname(originalPath),artifacts);assert.equal(dirname(archivePath),artifacts);
const raw=await readFile(originalPath),original=JSON.parse(raw),report=structuredClone(original);
const sources=['tools/acceptance/release-sign-recovery-window-report.mjs','tools/acceptance/run-release-sign-recovery-closing.mjs'];
report.checkerRepair={kind:'duplicate-sign-refusal-classification',originalReportPath:relative(artifacts,originalPath),
  originalReportSha256:sha(raw),archivedCheckerPath:relative(artifacts,archivePath),
  sources:Object.fromEntries(await Promise.all(sources.map(async name=>[name,sha(await readFile(join(repo,name)))]))),
  startedAt:new Date().toISOString(),scope:'Reassess unchanged completed measurement after checker-only correction; original parent exit 1 retained'};
const root=resolve(original.cleanup.path),rel=relative(repo,root);
assert.ok(!isAbsolute(rel));assert.match(rel.replaceAll('\\','/'),/^\.wb04a-release-[A-Za-z0-9]+$/u);
const info=await lstat(root),physical=await realpath(root);assert.equal(info.isSymbolicLink(),false);assert.equal(physical,root);
const retained=await finishReleaseWindow(root,false);assert.equal(retained.nativeJournalCount,0);assert.equal(retained.caseLeaseCount,0);
report.status='passed';report.failure=null;report.cleanup={...retained,absent:true};
const pre=await verifyEvidence(report,artifacts,repo,{pendingClosing:true});assert.equal(pre.ok,true,pre.message);
const now=await lstat(root);assert.equal(now.dev,info.dev);assert.equal(now.ino,info.ino);assert.equal(await realpath(root),physical);
report.cleanup=await finishReleaseWindow(root,true);
const reportPath=join(artifacts,`sensitive-window-${report.runId}-closing-repair.json`);
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
const outputPath=`sensitive-closing-${report.runId}-repair.log`;
const child=await new Promise((resolve,reject)=>{
  const p=spawn(process.execPath,[join(repo,'tools/acceptance/verify-release-sign-recovery-window.mjs'),reportPath],
    {cwd:repo,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='',timedOut=false;const timer=setTimeout(()=>{timedOut=true;p.kill();},60000);
  p.stdout.on('data',bytes=>{output+=bytes;});p.stderr.on('data',bytes=>{output+=bytes;});
  p.once('error',error=>{clearTimeout(timer);reject(error);});
  p.once('close',(exitCode,signal)=>{clearTimeout(timer);resolve({pid:p.pid,exitCode,signal,timedOut,output});});
});
await writeFile(join(artifacts,outputPath),child.output);
assert.equal(child.exitCode,0,child.output);assert.equal(child.signal,null);assert.equal(child.timedOut,false);
report.closing={phase:'closing',measurement:false,pid:child.pid,exitCode:child.exitCode,outputPath,outputSha256:sha(Buffer.from(child.output))};
report.checkerRepair.finishedAt=new Date().toISOString();
const final=await verifyEvidence(report,artifacts,repo);assert.equal(final.ok,true,final.message);
await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');await writeFile(join(artifacts,'sensitive-window-current.json'),await readFile(reportPath));
console.log(JSON.stringify({task:'WB-04b',status:'passed',runId:report.runId,measurementRepeated:false,
  originalParentExit:1,closing:report.closing,cleanup:report.cleanup,reportPath}));
