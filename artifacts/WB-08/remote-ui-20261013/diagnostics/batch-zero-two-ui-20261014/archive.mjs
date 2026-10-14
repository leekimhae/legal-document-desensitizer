import assert from 'node:assert/strict';import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-41d24577-a744-435c-a276-8432b4f711e5.png',raw=readFileSync(sourcePath),out=resolve(dir,'batch-zero-two.png');
assert.ok(!existsSync(out));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,out);assert.deepEqual(readFileSync(out),raw);
const receipt={schemaVersion:1,scope:'same-visible-batch-scope-zero-affected-two-effective-plan',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'batch-zero-two.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 plan:{kind:'replace',method:'confirm',axis:'category',selectedValues:['organization'],affectedCount:0,unchangedCount:2,affectedRowsVisible:0,applyButtonDisabled:false},
 visibleProcurementDecision:'confirm',suggestedToken:'【企业1】',actorInput:'WB08-验收员',
 priorUiCounts:{affected:1,unchanged:1},sameVisibleScopeAsPrior:true,countsChangedAsExpected:true,twoSelectedAlreadyEffectiveUi:true,
 workspaceIdentityInThisImageVerified:false,exactBatchWriteMethodVerified:false,rawScopeDigestVerified:false,rawBatchAuditVerified:false,rawDecisionJournalVerified:false,previewVerified:false,
 manualReadExecuted:false,manualSelectionTested:false,globalCleanupVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'read-manual-state-and-original-preview-once-without-writing-rules'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));
