import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..'),root=resolve(remote,'../../..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const rows=[
 {source:'C:/Users/29628/Desktop/WB08-torch-dll-3a773ca0a94d45dd88ace0723d2deb14.json',path:'result.json',bytes:5195,sha256:'d1e082a110b31c96245d3788a4617c67e16adfa082a9bcd65f9a5369a3b8c9a1'},
 {source:'C:/Users/29628/Desktop/WB08-torch-dll-intent-3a773ca0a94d45dd88ace0723d2deb14.json',path:'intent.json',bytes:373,sha256:'8d2068e2eb15d9295837a1ca086fcd27c7d940bd05909b7c8f5b5155c34d76a6'},
];
for(const row of rows){const raw=readFileSync(row.source);assert.equal(raw.length,row.bytes);assert.equal(sha(raw),row.sha256);if(existsSync(join(dir,row.path)))assert.equal(sha(readFileSync(join(dir,row.path))),row.sha256);else copyFileSync(row.source,join(dir,row.path));}
const history=join(dir,'handoff-c16bde67');mkdirSync(history,{recursive:true});
const frozenFiles=['WB08-torch-dll-probe-e51b9c7b.zip','torch-dll-probe-handoff.json','torch-dll-probe/probe-contract.json','torch-dll-probe/runner.ps1'];
for(const path of frozenFiles){const name=path.split('/').at(-1),raw=execFileSync('git',['show','c16bde67:artifacts/WB-08/remote-ui-20261013/'+path],{cwd:root,maxBuffer:1048576});const target=join(history,name);if(existsSync(target))assert.equal(sha(readFileSync(target)),sha(raw));else writeFileSync(target,raw);}
const result=json(join(dir,'result.json')),intent=json(join(dir,'intent.json')),handoff=json(join(remote,'torch-dll-probe-handoff.json'));
for(const key of ['runId','jobId','productSourceCommit','contractSha256'])assert.equal(result[key],intent[key]);
assert.equal(result.contractSha256,handoff.contractSha256);assert.equal(result.runId,'3a773ca0a94d45dd88ace0723d2deb14');
const metadata=result.operation.metadata;assert.deepEqual(metadata.dllAttempts,[{dll:'c10.dll',api:'LoadLibraryExW',succeeded:false,winerror:1114}]);assert.deepEqual(metadata.error,{kind:'OSError',errno:22,winerror:1114});
assert.equal(handoff.zipBytes,85811);assert.equal(handoff.zipSha256,'2e1abceb4557eb5cf2f70abf72d30b34858a2d3489ae3879ace71e68d31e2194');
const receipt={schemaVersion:1,purpose:'WB08TorchDllTargetEvidence',files:rows,runId:result.runId,jobId:result.jobId,atUtc:result.atUtc,candidateSourceCommit:result.productSourceCommit,contractSha256:result.contractSha256,identityMatched:true,currentHelperZipBytes:handoff.zipBytes,currentHelperZipSha256:handoff.zipSha256,previousFrozenCommit:'c16bde67',previousFrozenZipBytes:85774,previousFrozenZipSha256:'aa726bdaa98cdc436f5be1063971a634fd66c02864026301fa2bcb7c059cfe3c',previousFrozenContractSha256:'2bbaaf9bd340f1459fbcb0c81efd1313046500525bcdda6ed891097b998cec7c',handoffDriftDetected:true,handoffDriftScope:'Post-commit helper-root-equals-product-root preflight rejection plus tests, hashes, logs and repackaging; wrapper/native observer assets unchanged. Old bytes recovered from Git without resetting current files.',phase:metadata.stage,dllAttempts:metadata.dllAttempts,exception:metadata.error,metadataElapsedMs:metadata.elapsedMs,elapsedScope:'Whole diagnostic observation with integrity checks, not DLL loading time.',torchImportPassed:false,originalInitializationPassed:false,loadedDllOrDependencyFailureLocated:true,specificFailingDependencyIdentified:false,underlyingCauseVerified:false,ordinaryTokenControlRun:false,modelLoadingReached:false,caseAccessed:false,productModified:false,ownedDiagnosticCleanupVerified:result.ownedCleanupVerified,ownedCleanupScope:'3a773ca0a94d45dd88ace0723d2deb14 only: tree/ownSID/profile/root verified; no global or full ACL baseline assertion.',globalCleanupVerified:false,baselineAccessEqual:null,functionalAcceptance:false,cleanEnvironmentVerified:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09HandoffReady:false};
writeFileSync(join(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
const observedPath=join(remote,'observed-run.json'),observed=json(observedPath);
observed.torchDllProbeObservation={status:'TORCH_IMPORT_FAILED',evidence:'diagnostics/torch-dll-result/receipt.json',runId:result.runId,phase:'import-torch',dll:'c10.dll',api:'LoadLibraryExW',winerror:1114,loadedDllOrDependencyFailureLocated:true,underlyingCauseVerified:false,torchImportPassed:false,ownedDiagnosticCleanupVerified:true,globalCleanupVerified:false,handoffDriftRecorded:true,functionalAcceptance:false};
writeFileSync(observedPath,JSON.stringify(observed,null,2)+'\n');
console.log(JSON.stringify({archived:rows.length,oldSnapshotFiles:frozenFiles.length,dll:'c10.dll',winerror:1114,ownedCleanupVerified:true,globalCleanupVerified:false,handoffDriftRecorded:true}));
