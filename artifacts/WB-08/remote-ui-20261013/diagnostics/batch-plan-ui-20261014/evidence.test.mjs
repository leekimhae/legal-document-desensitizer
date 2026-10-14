import assert from 'node:assert/strict';import test from 'node:test';import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../../../..'),read=p=>readFileSync(resolve(dir,p)),receipt=JSON.parse(read('receipt.json'));
test('batch plan original retains exact bytes fingerprint and dimensions',()=>{
 const raw=read('batch-plan.png');assert.equal(raw.length,422799);assert.equal(createHash('sha256').update(raw).digest('hex'),'651ae3c8bacc105373de850a3b9539a714bdfe78295731424cf3ca52a353b653');assert.equal(raw.readUInt32BE(16),2302);assert.equal(raw.readUInt32BE(20),1266);assert.equal(receipt.sourceAndCopyByteEqual,true);
});
test('visible plan binds selected organization scope one change and one already effective occurrence',()=>{
 assert.deepEqual(receipt.plan.selectedValues,['organization']);assert.equal(receipt.plan.affectedCount,1);assert.equal(receipt.plan.unchangedCount,1);assert.equal(receipt.plan.selectedCountDerivedFromVisibleCounts,2);
 assert.deepEqual(receipt.plan.affected,[{rowId:'16d40107-4aa5-44fd-ba5c-988df688537c#16d40107-4aa5-44fd-ba5c-988df688537c:66',stateBefore:'undecided',nextKind:'confirm',nextToken:'【企业1】'}]);
 const ledger=JSON.parse(read('../../observed-run.json'));assert.equal(ledger.batchPlanUiObservation.affectedCount,1);assert.equal(ledger.firstItemEditRestoreUiObservation.batchApplicationVerified,false);
});
test('plan observation never becomes raw scope apply audit preview or whole acceptance',()=>{
 for(const flag of ['workspaceIdentityInThisImageVerified','rawScopeDigestVerified','rawPlanSnapshotVerified','batchAppliedVerified','postApplyCountsVerified','rawBatchAuditVerified','rawDecisionJournalVerified','previewVerified','globalCleanupVerified','functionalAcceptance','cleanEnvironmentVerified','offlineAcceptance','formalAcceptance','distributionAllowed','productionReady','wb09Ready'])assert.equal(receipt[flag],false);
 const ledger=JSON.parse(read('../../observed-run.json'));for(const flag of Object.values(ledger.gates))assert.equal(flag,false);
});
test('guide applies only the recorded plan once and then reads rather than reapplying a zero-change plan',()=>{
 const guide=read('next-step.md').toString();for(const t of ['确认并写入批量决定','查看批量影响计划','仅在没有写入/回读错误','影响0处、已生效2处','不要再次点击批量写入','不重复应用'])assert.ok(guide.includes(t));
 const docs=readFileSync(resolve(root,'docs/verification/WB-08-验收.md'),'utf8');assert.ok(docs.includes('批量计划窗口实收：影响1、已生效1')&&docs.includes('计划不等于批量已执行'));
});
