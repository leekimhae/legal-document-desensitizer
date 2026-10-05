import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {spawn} from 'node:child_process';
const repo=resolve('.'),artifacts=join(repo,'artifacts/WB-04b'),sha=b=>createHash('sha256').update(b).digest('hex'),json=o=>JSON.stringify(o,null,2)+'\n';
const sourceNames=['tools/acceptance/release-sign-recovery-metadata-alignment.mjs','tools/acceptance/run-release-sign-recovery-metadata-closing.mjs','tools/acceptance/release-sign-recovery-window-report.mjs',
 'tools/portable/packaged-sensitive-report.mjs','tools/portable/packaged-release-ui-report.mjs','tools/portable/packaged-release-ipc-report.mjs','tools/portable/packaged-checker-repair.mjs'];
if(process.argv[2]==='--check'){
 const reportPath=resolve(process.argv[3]);assert.ok(reportPath.startsWith(artifacts+'\\'));
 const r=JSON.parse(await readFile(reportPath,'utf8'));
 for(const path of sourceNames)assert.equal(sha(await readFile(join(repo,path))),r.metadataAlignment.sources[path]);
 // Verify QA module bytes before importing the independent evidence checker.
 const {verifyMetadataAlignedEvidence}=await import('./release-sign-recovery-metadata-alignment.mjs');
 const result=await verifyMetadataAlignedEvidence(r,artifacts,repo,{pendingMetadataClosing:true});assert.equal(result.ok,true,result.message);
 console.log(JSON.stringify({task:'WB-04b',phase:'metadata-closing',measurement:false,status:'passed',pid:process.pid,
  runId:r.runId,manifestSha256:r.manifestSha256,currentPinSha256:r.metadataAlignment.currentPinSha256,
  originalReportSha256:r.metadataAlignment.originalReportSha256,scope:'Only independently measured portable-delivery QA metadata changes; all current product/build bytes and original process evidence remain verified'}));
}else{
 const current=JSON.parse(await readFile(join(artifacts,'sensitive-window-current.json'),'utf8'));
 const originalReportPath=`sensitive-window-${current.runId}-closing-repair.json`;
 const originalRaw=await readFile(join(artifacts,originalReportPath)),r=JSON.parse(originalRaw);
 const measured=structuredClone(current);delete measured.metadataAlignment;
 assert.deepEqual(measured,r,'metadata rerun must preserve the identical original measured proof');
 const sources=Object.fromEntries(await Promise.all(sourceNames.map(async path=>[path,sha(await readFile(join(repo,path)))])));
 r.metadataAlignment={kind:'portable-delivery-metadata-only',originalReportPath,originalReportSha256:sha(originalRaw),
  measuredPinArchivePath:`bound-source-bytes-${r.runId.slice(0,8)}/contracts/release/portable-delivery-v1.json`,
  priorRepairCheckerArchivePath:`metadata-prior-checker-${r.runId}.mjs`,
  currentPinSha256:sha(await readFile(join(repo,'contracts/release/portable-delivery-v1.json'))),
  deliveryArtifactSha256:sha(await readFile(join(repo,'artifacts/T09.5/release-acceptance.json'))),
  packageReportSha256:sha(await readFile(join(repo,'artifacts/WB-04/packaged-release-ui.json'))),sources,closing:null};
 const pendingPath=join(artifacts,`sensitive-metadata-pending-${r.runId}.json`);await writeFile(pendingPath,json(r));
 const child=spawn(process.execPath,[join(repo,sourceNames[1]),'--check',pendingPath],{cwd:repo,windowsHide:true,stdio:['ignore','pipe','pipe']});
 const chunks=[];child.stdout.on('data',b=>chunks.push(b));child.stderr.on('data',b=>chunks.push(b));
 let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill();},120000);
 const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}))}).finally(()=>clearTimeout(timer));
 const raw=Buffer.concat(chunks),outputPath=`sensitive-metadata-closing-${r.runId}.log`;await writeFile(join(artifacts,outputPath),raw);
 assert.equal(exit.code,0,raw.toString('utf8'));assert.equal(exit.signal,null);assert.equal(timedOut,false);
 r.metadataAlignment.closing={pid:child.pid,exitCode:exit.code,signal:exit.signal,timedOut,outputPath,outputSha256:sha(raw)};
 const {verifyMetadataAlignedEvidence}=await import('./release-sign-recovery-metadata-alignment.mjs');
 const result=await verifyMetadataAlignedEvidence(r,artifacts,repo);assert.equal(result.ok,true,result.message);
 const path=join(artifacts,`sensitive-window-${r.runId}-metadata-alignment.json`);
 await writeFile(path,json(r));await writeFile(join(artifacts,'sensitive-window-current.json'),json(r));
 console.log(JSON.stringify({task:'WB-04b',status:'passed',measurementRunId:r.runId,metadataClosingPid:child.pid,metadataClosingExit:exit.code,
  report:relative(repo,path),scope:result.message}));
}
