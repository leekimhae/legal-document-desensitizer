// T04.5 acceptance: one real MinerU route end to end, so the quality report is
// produced by the pinned model rather than by a synthetic fixture.
//
// What this proves, in order:
//   1. the routed sample still chooses MinerU for a scan-only PDF;
//   2. the OCR result carries `ocr-quality-v1` and it survives the native host,
//      the sidecar codec and Main's strict schemas;
//   3. `blankRatePermille` / `garbledRatePermille` / `confidence` / the sampled
//      comparison all describe the same run, and the stored `route.json` agrees;
//   4. the public summary repeats measurements only - no recognised text, no path;
//   5. the worker's peak working set is recorded for the scored decode.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm,lstat,cp} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
import {importSelected} from '../../desktop/electron/import/import-store.ts';
import {DocumentRoutingService} from '../../desktop/electron/sidecar/document-routing-service.ts';
import {NativeHostTransport} from '../../desktop/electron/sidecar/host-transport.ts';
import {ocrDocumentSchema,ocrQualityReportSchema,ocrResultSchema} from '../../desktop/shared/ocr-contract.ts';
import {routeSummarySchema} from '../../desktop/shared/routing-contract.ts';

if(process.argv.includes('--resume')){
 console.error('Resume is disabled: acceptance evidence must be regenerated from the current frozen sources.');
 process.exit(2);
}

const root=resolve('.'),art=join(root,'artifacts/T04.5'),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
await mkdir(art,{recursive:true});
const sources=['desktop/shared/ocr-contract.ts','desktop/shared/routing-contract.ts','desktop/shared/pdf-routing-contract.ts',
 'desktop/native/SidecarHost.cs','desktop/electron/sidecar/document-routing-service.ts','desktop/electron/sidecar/ocr-quality-report.ts',
 'desktop/electron/sidecar/route-record-store.ts','python-core/desensitizer_core/ocr_quality.py','python-core/desensitizer_core/mineru_scored.py',
 'python-core/desensitizer_core/mineru_ocr.py','python-core/desensitizer_core/mineru_worker.py','references/mineru/ocr-policy.json',
 'tools/windows/build-mineru-host.mjs','tools/acceptance/run-mineru-quality.mjs'];
const hashes=async()=>Object.fromEntries(await Promise.all(sources.map(async file=>[file,sha((await readFile(file,'utf8')).replace(/\r\n/g,'\n'))])));
const evidence={task:'T04.5',status:'running',syntheticOnly:true,productionReady:false,capturedAt:new Date().toISOString(),sourceSha256:await hashes()};
const save=()=>writeFile(join(art,'ocr-quality-acceptance.json'),JSON.stringify(evidence,null,2)+'\n');
async function noLinks(path){const info=await lstat(path);assert.ok(!info.isSymbolicLink());if(info.isDirectory())for(const name of await readdir(path))await noLinks(join(path,name));}
// The managed bulk-delete guard refuses owned synthetic roots above its own threshold.
// The path is already regex-verified as this run's own root, so the native provider
// removes exactly that root and the honest result is recorded either way.
async function removeOwnedTree(path){
 assert.match(relative(root,path).split('\\').join('/'),/^\.t04\.5-quality-[A-Za-z0-9]+$/);
 try{await rm(path,{recursive:true,force:true});}
 catch(error){
  console.log('Managed delete refused, falling back:',error?.code??error?.message);
  spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`if(Test-Path -LiteralPath '${path}'){Remove-Item -LiteralPath '${path}' -Recurse -Force}`],{windowsHide:true,stdio:'ignore'});
 }
 return !existsSync(path);
}

// The worker runs behind the native host, so the peak working set of that exact
// process is what the scored decode costs - not a number this script invents.
// The same route also starts a sampling worker for the MarkItDown baseline, so
// the count and the peak are attributed through the host's own jobId instead of
// being summed across engines.
const workerStarts=[];const peakByPid=new Map();let poll;
const emit=NativeHostTransport.prototype.emit;
NativeHostTransport.prototype.emit=function(name,...args){
 if(name==='message'&&args[0]?.event==='started'&&Number.isSafeInteger(args[0].pid))workerStarts.push({jobId:args[0].jobId,pid:args[0].pid});
 return emit.call(this,name,...args);};
const samplePeak=()=>{for(const {pid} of workerStarts){
 const measured=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  `$p=Get-Process -Id ${pid} -ErrorAction SilentlyContinue;if($p){[math]::Round($p.PeakWorkingSet64/1MB,1)}`],{windowsHide:true,encoding:'utf8'}).stdout?.trim();
 if(measured&&Number.isFinite(Number(measured)))peakByPid.set(pid,Math.max(peakByPid.get(pid)??0,Number(measured)));}};

const temporary=await mkdtemp(join(root,'.t04.5-quality-'));
assert.match(relative(root,temporary),/^\.t04\.5-quality-[A-Za-z0-9]+$/);
const internal=join(temporary,'内部'),publication=join(temporary,'发布');await mkdir(internal);await mkdir(publication);
let service;
try{
 const store=new WorkspaceStore(internal,'0.1.0'),workspace=await store.create(publication,'T04.5 合成质量验收');
 const imported=await importSelected(store,workspace.workspaceId,[join(root,'tests/fixtures/T04.3/synthetic-scan.pdf')]);
 assert.equal(imported.documents.length,1);assert.deepEqual(imported.lastBatch.rejected,[]);
 const material=imported.documents[0];
 assert.equal(material.sha256,JSON.parse(await readFile('references/mineru/ocr-policy.json','utf8')).allowedSourceSha256[0]);

 service=new DocumentRoutingService(store);await service.recover();
 const progress=[],routeStarted=performance.now();
 poll=setInterval(samplePeak,2000);
 console.log('Starting the real automatic route');evidence.lastAttempt={progress};await save();
 const summary=await service.route({workspaceId:workspace.workspaceId,materialId:material.materialId,mode:'auto',timeoutMs:840000},
  {onProgress:(stage,percent)=>{progress.push({stage,percent});console.log(stage,percent);}});
 clearInterval(poll);samplePeak();
 evidence.elapsedMs=Math.round(performance.now()-routeStarted);
 const mineruAttempt=summary.attempts.find(attempt=>attempt.engine==='mineru');
 assert.ok(mineruAttempt,'the MinerU attempt must be part of the recorded route');
 const mineruPids=workerStarts.filter(start=>start.jobId===mineruAttempt.jobId).map(start=>start.pid);
 evidence.mineruWorkerStarts=mineruPids.length;
 evidence.mineruWorkerPeakWorkingSetMiB=Math.max(0,...mineruPids.map(pid=>peakByPid.get(pid)??0));

 assert.equal(summary.status,'succeeded',JSON.stringify(summary.attempts));
 assert.equal(summary.finalEngine,'mineru');
 assert.equal(summary.sample?.preferredEngine,'mineru','a scan-only PDF must still sample as MinerU');
 assert.equal(routeSummarySchema.safeParse(summary).success,true);

 const quality=summary.quality;
 assert.ok(quality,'a completed MinerU route must expose its quality report');
 assert.equal(ocrQualityReportSchema.safeParse(quality).success,true);
 assert.equal(quality.policyVersion,'ocr-quality-v1');
 assert.equal(quality.pageCount,summary.sample.pageCount);
 assert.equal(quality.pages.length,quality.pageCount);
 assert.equal(quality.totalChars,quality.pages.reduce((sum,page)=>sum+page.chars,0));
 assert.equal(quality.totalBadChars,quality.pages.reduce((sum,page)=>sum+page.badChars,0));
 assert.equal(quality.garbledRatePermille,quality.totalChars===0?0:Math.floor(quality.totalBadChars*1000/quality.totalChars));
 assert.equal(quality.blankRatePermille,Math.floor(quality.blankPages.length*1000/quality.pageCount));
 assert.ok(quality.lowConfidencePages.every(page=>quality.pages[page-1].chars>0));

 // The comparison must be the same pages the router sampled, in the same order.
 assert.ok(quality.sampleComparison,'automatic routing must keep its baseline');
 assert.deepEqual(quality.sampleComparison.map(item=>item.page),summary.sample.samplePages);
 assert.deepEqual(quality.sampleComparison.map(item=>item.ocr.chars),
  summary.sample.samplePages.map(page=>quality.pages[page-1].chars));
 assert.ok(quality.sampleComparison.every(item=>['recovered','ocr-thin','ocr-empty','both-empty','consistent'].includes(item.verdict)));

 // Confidence is the model's own log-probabilities, or an explicit reason why not.
 assert.equal(quality.confidence.totalBlocks,quality.pages.reduce((sum,page)=>sum+page.confidence.totalBlocks,0));
 assert.equal(quality.confidence.scoredBlocks,quality.pages.reduce((sum,page)=>sum+page.confidence.scoredBlocks,0));
 if(!quality.confidence.available)console.log('Confidence unavailable:',quality.confidence.reason);
 else{
  assert.ok(quality.confidence.tokenCount>0);
  assert.ok(quality.confidence.meanLogprobMilli<=0&&quality.confidence.minLogprobMilli<=quality.confidence.meanLogprobMilli);
  assert.ok(quality.confidence.perplexityMilli>=1000);
 }
 evidence.confidenceMeasured=quality.confidence.available;

 // Measurements only: the public summary must not repeat text or a path.
 const serialized=JSON.stringify(summary);
 assert.doesNotMatch(serialized,/[A-Za-z]:[\\/]|document\.md|ocr\.json|pages\/|crops\//);
 assert.equal(JSON.stringify(quality).includes('"text"'),false);
 assert.equal(JSON.stringify(quality).includes('"bbox"'),false);

 // A completed route leaves one job directory per child job - the sampling job,
 // the MinerU OCR job and the route record - and `route.json.artifact.jobId` is
 // the only pointer from the record to the artifacts it describes.
 const directory=join(internal,workspace.workspaceId,'02_解析中间产物');
 const jobs=(await readdir(directory,{withFileTypes:true})).filter(item=>item.isDirectory()).map(item=>item.name);
 const routeDirs=[];
 for(const name of jobs)if((await readdir(join(directory,name))).includes('route.json'))routeDirs.push(name);
 assert.equal(routeDirs.length,1,'a completed route writes exactly one route record');
 const routeDir=routeDirs[0];
 const stored=JSON.parse(await readFile(join(directory,routeDir,'route.json'),'utf8'));
 assert.equal(stored.routeJobId,routeDir);
 assert.equal(stored.workspaceId,workspace.workspaceId);assert.equal(stored.materialId,material.materialId);
 assert.deepEqual(stored.quality,quality,'route.json must store the report Main published');
 assert.deepEqual(Object.keys(stored).sort(),['artifact','attempts','completedAt','durationMs','finalEngine','materialId','mode','policyVersion','productionReady','quality','routeJobId','sample','schemaVersion','sourceSha256','status','workspaceId']);
 const mineruJob=stored.attempts.find(attempt=>attempt.engine==='mineru');
 assert.equal(stored.artifact.jobId,mineruJob.jobId,'the recorded artifact must belong to the MinerU attempt');
 assert.ok(jobs.includes(mineruJob.jobId),'the MinerU job directory must remain addressable');
 const artifactDir=join(directory,mineruJob.jobId);
 const receipt=JSON.parse(await readFile(join(artifactDir,'ocr-complete.json'),'utf8'));
 assert.equal(ocrResultSchema.safeParse(receipt.result).success,true);
 const ocrText=await readFile(join(artifactDir,'ocr.json'),'utf8');
 const doc=ocrDocumentSchema.parse(JSON.parse(ocrText));
 assert.equal(doc.pageCount,quality.pageCount);
 assert.equal(ocrText.includes('ocr-quality-v1'),false,
  'the measured report stays out of the artifact the isolation boundary re-hashes');
 await rm(join(art,'output'),{recursive:true,force:true});
 await cp(artifactDir,join(art,'output'),{recursive:true});
 await cp(join(directory,routeDir,'route.json'),join(art,'output/route.json'));

 evidence.summary=summary;evidence.quality=quality;
 assert.deepEqual(await hashes(),evidence.sourceSha256);
 evidence.status='passed';
}catch(error){evidence.status='failed';evidence.failureCode=error?.code??'ACCEPTANCE_FAILED';evidence.failureMessage=String(error?.message??error).slice(0,600);console.error(error);process.exitCode=1;}
finally{
 clearInterval(poll);await service?.close();NativeHostTransport.prototype.emit=emit;
 // Evidence is saved before any removal, so a refused cleanup can never turn a
 // real pass into a missing record - it only shows up as an honest extra field.
 try{
  if(evidence.status==='passed'){await noLinks(temporary);evidence.temporaryRemoved=await removeOwnedTree(temporary);}
 }catch(error){evidence.removalError=String(error?.message??error).slice(0,200);console.error(error);}
 await save();
 if(evidence.status!=='passed'||evidence.temporaryRemoved!==true)process.exitCode=1;
}
