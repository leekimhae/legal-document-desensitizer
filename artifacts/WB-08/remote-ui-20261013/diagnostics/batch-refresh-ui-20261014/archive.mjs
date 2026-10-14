import assert from 'node:assert/strict';import {readFileSync,copyFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),sourcePath='C:/Users/29628/AppData/Local/Temp/codex-clipboard-3e2a3d70-2ba3-45a4-8352-51cb325e417f.png';
const raw=readFileSync(sourcePath),output=resolve(dir,'batch-refresh.png');assert.ok(!existsSync(output));assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');copyFileSync(sourcePath,output);assert.deepEqual(readFileSync(output),raw);
const receipt={schemaVersion:1,scope:'received-ui-with-plan-cleared-and-batch-selection-retained',sourceAndCopyByteEqual:true,
 asset:{sourcePath,path:'batch-refresh.png',bytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),width:raw.readUInt32BE(16),height:raw.readUInt32BE(20)},
 visibleProcurementDecision:'confirm',suggestedToken:'【企业1】',actorInput:'WB08-验收员',batch:{kind:'replace',method:'confirm',axis:'category',selectedValues:['organization'],planReadButtonVisible:true,planNumbersVisible:false,affectedListVisible:false,applyButtonVisible:false},
 consistentWithSourceRefresh:true,exactApplyExecutionVerified:false,postApplyCountsVerified:false,rawBatchAuditVerified:false,rawDecisionJournalVerified:false,
 functionalAcceptance:false,cleanEnvironmentVerified:false,offlineAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false,wb09Ready:false,
 nextAction:'read-same-scope-plan-once-without-writing-again'};
writeFileSync(resolve(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt.asset));
