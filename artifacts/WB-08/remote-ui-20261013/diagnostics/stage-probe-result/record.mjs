import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const dir=fileURLToPath(new URL('.',import.meta.url)),remote=resolve(dir,'../..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
const rows=[
 {source:'C:/Users/29628/Desktop/WB08-mineru-stage-intent-429a197efd094f07ab08df391a82eab3.json',path:'intent.json',bytes:376,sha256:'8a962024424960b7939c6a9d62313b624e49c2be6f4b4b668d515bb8ded04a1a'},
 {source:'C:/Users/29628/Desktop/WB08-mineru-stage-429a197efd094f07ab08df391a82eab3.json',path:'result.json',bytes:5584,sha256:'0b9902e9e77d3b0a6c6c2e0e9e96b190c9875156dc09e1a32be854013e799951'},
];
for(const row of rows){const raw=readFileSync(row.source);assert.equal(raw.length,row.bytes);assert.equal(digest(raw),row.sha256);if(existsSync(join(dir,row.path)))assert.equal(digest(readFileSync(join(dir,row.path))),row.sha256);else copyFileSync(row.source,join(dir,row.path));}
const intent=readJson(join(dir,'intent.json')),result=readJson(join(dir,'result.json'));
const handoff=readJson(join(remote,'mineru-stage-probe-handoff.json'));
for(const key of ['runId','jobId','productSourceCommit','contractSha256'])assert.equal(intent[key],result[key]);
assert.equal(result.contractSha256,handoff.contractSha256);assert.equal(result.productSourceCommit,handoff.productSourceCommit);
assert.equal(result.runId,'429a197efd094f07ab08df391a82eab3');
assert.equal(result.accountScopeVerified,true);assert.equal(result.targetIdentityVerified,true);
const metadata=result.operation.metadata;
assert.equal(metadata.stage,'import-torch');assert.deepEqual(metadata.error,{kind:'OSError',errno:22,winerror:1114});
assert.equal(result.operation.initialized,false);assert.equal(metadata.status,'failed');
const receipt={schemaVersion:1,purpose:'WB08MineruStageProbeTargetEvidence',files:rows,runId:result.runId,jobId:result.jobId,candidateSourceCommit:result.productSourceCommit,contractSha256:result.contractSha256,identityMatched:true,accountScopeReported:true,targetFixedFilesReported:true,diagnosticStatus:result.status,initializationPassed:false,phase:'import-torch',adapterLine:171,adapterSha256:'c774ca534a587cadab833a9cbe733f6ac2d579cb1bf73bc3cb9a401bc21f9d86',exception:metadata.error,workerExitCode:result.operation.workerExitCode,workerStderrBytes:result.operation.workerStderrBytes,hostExitCode:result.operation.hostExitCode,metadataElapsedMs:metadata.elapsedMs,elapsedScope:'Whole diagnostic observation including checks; not torch import duration.',modelWeightsLoadingReached:false,specificDllIdentified:false,underlyingCauseVerified:false,caseAccessed:false,originalRuntimeCopied:false,modelInstalled:false,productModified:false,ownedDiagnosticCleanupVerified:result.ownedCleanupVerified,ownedDiagnosticCleanupScope:'Run 429a197efd094f07ab08df391a82eab3 only: host-reported tree/own-SID cleanup plus controller profile/recovery/root absence; no ACL baseline equality.',globalCleanupVerified:false,baselineAccessEqual:null,materialOcrPassed:false,functionalAcceptance:false,cleanEnvironmentVerified:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09HandoffReady:false,errorMeaningSource:'https://learn.microsoft.com/en-us/windows/win32/debug/system-error-codes--1000-1299-'};
writeFileSync(join(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
const runPath=join(remote,'observed-run.json'),run=readJson(runPath);
run.initializationProbeObservation={status:'INITIALIZATION_FAILED',evidence:'diagnostics/stage-probe-result/receipt.json',runId:result.runId,phase:receipt.phase,exception:receipt.exception,initialized:false,ownedDiagnosticCleanupVerified:true,globalCleanupVerified:false,specificDllIdentified:false,underlyingCauseVerified:false,caseAccessed:false,functionalAcceptance:false};
writeFileSync(runPath,JSON.stringify(run,null,2)+'\n');
console.log(JSON.stringify({archived:rows.length,bytes:rows.reduce((n,row)=>n+row.bytes,0),phase:receipt.phase,initializationPassed:false,ownedDiagnosticCleanupVerified:true,globalCleanupVerified:false}));
