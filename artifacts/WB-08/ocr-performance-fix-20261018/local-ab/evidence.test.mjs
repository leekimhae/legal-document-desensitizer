import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dirname,resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../../../..');
const json=file=>JSON.parse(readFileSync(resolve(here,file),'utf8'));
const selection=json('evidence-selection.json');
const screen=json('release-screen-review.json');
const generic=json('live-comparison-pdf.json');
const sourceCommit='1366e43ea37a22d7f3265a90085456e339d61d3c';
const hash=raw=>createHash('sha256').update(raw).digest('hex');

test('selected finished diagnostics retain exact byte sizes and SHA without copying full artifacts',()=>{
 assert.ok(selection.files.length>=6);
 for(const row of selection.files){
  const file=resolve(here,row.path),local=relative(here,file);
  assert.ok(local&&!local.startsWith('..')&&!isAbsolute(local));
  assert.doesNotMatch(row.path,/\.(?:pdf|docx|png|exe|zip|onnx|safetensors)$/i);
  const raw=readFileSync(file);assert.equal(raw.length,row.bytes,row.path);assert.equal(hash(raw),row.sha256,row.path);
 }
 assert.ok(selection.files.some(row=>row.path==='final-evidence-manifest.json'));
 const canonical=json('final-evidence-manifest.json');assert.equal(canonical.decision,'DO_NOT_SHIP');assert.equal(canonical.screenPassed,false);assert.equal(canonical.thresholdPercent,10);assert.equal(canonical.references.length,32);assert.deepEqual(canonical.rawOcrOrImagesToCopy,[]);
 assert.equal(selection.rawReferenceCount,32);assert.equal(selection.rawReferenceFingerprintsValidatedAtCopy,true);
 for(const row of selection.files){const original=canonical.references.find(item=>item.path===row.sourcePath);if(original){assert.equal(row.bytes,original.bytes);assert.equal(row.sha256,original.sha256);}}
 assert.equal(selection.rawOcrTextCopied,false);assert.equal(selection.fullPackageCopied,false);assert.equal(selection.deviceIdentifiersCopied,false);
});

test('predeclared at-least-ten-percent principal signal rejects the observed interval reduction',()=>{
 const expected=[['routeMs',393104,337299],['attemptMs',349828,299109],['recognizingToWritingMs',141788,127885]];
 assert.equal(screen.screen.minimumSignalPercent,10);
 for(const [name,before,after] of expected){const row=screen.screen.timings.find(item=>item.name===name);assert.equal(row.before,before);assert.equal(row.after,after);assert.ok(Math.abs(row.reductionPercent-(before-after)/before*100)<1e-12);}
 assert.equal(screen.screen.recognitionSignal,false);assert.equal(screen.screen.observedPythonOSPeakWorkingSetSignal,false);assert.equal(screen.screen.performanceScreenPassed,false);assert.equal(screen.readyForParentReview,false);
 assert.ok((141788-127885)/141788*100<10);
});

test('OS peak and sampled private bytes remain separate without a material memory-benefit claim',()=>{
 const peak=screen.screen.observedPythonOSPeakWorkingSet,privateBytes=screen.screen.sampledPythonPrivate;
 assert.equal(peak.before,7976665088);assert.equal(peak.after,7977885696);assert.ok(peak.after>peak.before);
 assert.equal(privateBytes.before,10000625664);assert.equal(privateBytes.after,9991409664);
 assert.ok(Math.abs(privateBytes.reductionPercent-(10000625664-9991409664)/10000625664*100)<1e-12);
 assert.equal(screen.screen.privateSamplingComparable,true);assert.match(screen.screen.privateRule,/never substitute/);
 assert.equal(selection.materialMemoryGainProven,false);assert.equal(selection.swapMeasured,false);
});

test('failed driver history remains distinct from a valid OCR data baseline and uncaptured candidate',()=>{
 assert.equal(screen.baseline.rawDriverExitCode,4);assert.equal(screen.baseline.driverGatePassed,false);assert.equal(screen.baseline.visualGate,false);
 assert.equal(screen.candidate.rawDriverExitCode,0);assert.equal(screen.candidate.driverGatePassed,true);assert.equal(screen.candidate.visualGate,false);assert.equal(screen.candidate.visualCapture,'not-requested');
 assert.equal(selection.history.mixedFourTxtStartupTimeoutPreserved,true);assert.equal(selection.history.baselinePdfRawDriverExitCode,4);assert.equal(selection.history.baselineIsOcrDataOnly,true);
 assert.equal(selection.history.candidateVisualPassClaimed,false);
});

test('general compare pass never overrides NO SHIP or the unrun installer tests',()=>{
 assert.equal(generic.passed,true);assert.equal(generic.qualityIdentical,true);assert.equal(screen.screen.qualityIdentical,true);
 assert.equal(selection.status,'LOCAL_AB_SCREEN_FAILED_NO_SHIP');assert.equal(selection.decision,'DO_NOT_SHIP');
 assert.equal(selection.sourceCommit,sourceCommit);assert.equal(selection.tRemainsOnIntegrityPatch,'c3a96dd0770094fec36cf60e9a99ec94c4d29831');
 assert.equal(selection.preparedInstallerTests,29);assert.equal(selection.installerTestsRun,false);assert.equal(selection.contractFinalized,false);assert.equal(selection.deliveryZipCreated,false);
 for(const gate of Object.values(selection.acceptance))assert.equal(gate,false);
 for(const gate of Object.values(screen.gates))assert.equal(gate,false);
});

test('selective bindings and current documents preserve the final scope and decision',()=>{
 assert.equal(screen.binding.sourceCommit,sourceCommit);assert.equal(screen.binding.selectedPackageFileCount,17);assert.equal(screen.binding.authorizedPayloadFileCount,5);
 assert.equal(screen.binding.manifestSha256,'607a0ae64440ccd2555e3a6f59d572824d62d9dae1bcc259b0eb23e146d8fef5');assert.match(screen.binding.scope,/not all/);
 assert.deepEqual(screen.excludedTiming,['driverElapsedMs','batchObservedMs']);
 const ledger=json('ledger.json');assert.equal(ledger.baseRunNotStarted,false);assert.equal(ledger.candidateRunNotStarted,false);assert.equal(ledger.currentState.candidateFinished,true);
 for(const file of ['docs/verification/WB08-OCR提速-20261018.md','docs/产品设计与分阶段任务书.md','docs/操作日志.md']){
  const text=readFileSync(resolve(root,file),'utf8');assert.match(text,/LOCAL_AB_SCREEN_FAILED_NO_SHIP/);assert.match(text,/DO_NOT_SHIP/);assert.match(text,/>=10%/);assert.match(text,/9\.805484/);assert.match(text,/29.*未运行/);assert.match(text,/c3a96dd0/);
 }
});
