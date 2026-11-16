import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('../../artifacts/WB-08/r4-full-candidate-20261113/full16-20261116-01/',import.meta.url));
const bytes=file=>fs.readFileSync(base+file);
const read=file=>JSON.parse(bytes(file).toString('utf8').replace(/^\uFEFF/u,''));
const sha=b=>createHash('sha256').update(b).digest('hex');

test('R16 result follows the original third-step guard failure and leaves seven steps unexecuted',()=>{
 const result=read('r4-result.json'),error=read('first-error.json'),receipt=read('first-error-bridge-receipt.json');
 assert.deepEqual(result.steps.map(row=>row.status),['PASS','PASS','FAIL',...Array(7).fill('UNKNOWN')]);
 assert.equal(result.firstFailureStep,3);assert.equal(result.status,'FAIL');assert.equal(receipt.success,false);
 assert.match(receipt.error,/phase=read-review-data.*CONTROL_NOT_AVAILABLE 读取本案复核数据/u);
 assert.equal(sha(bytes('first-error-bridge-receipt.json')),'da31294f1909f4ac5f2beacd7037e5469e3ba2da06686bdd30672140def44376');
 assert.equal(error.sourceReceiptSha256,sha(bytes('first-error-bridge-receipt.json')));
 assert.equal(result.steps.slice(3).some(row=>row.businessEntryExecuted),false);
 assert.equal(result.step3.groupExplicitSubmissions,0);assert.equal(result.step3.resolveExplicitSubmissions,0);
 assert.equal(result.step3.usableReviewSnapshotValidated,false);assert.equal(result.round17Started,false);
});
test('first two PASS values are backed by six identical stored sources and the independent content audit',()=>{
 const proof=read('step01-materials.json'),audit=read('step02-audit/step02-audit.json'),native=read('bridge-r4-full16-observe.json').output[0];
 assert.equal(proof.status,'PASS');assert.equal(proof.product.mainPid,5872);assert.equal(proof.materials.length,6);
 for(const m of proof.materials){assert.equal(m.status,'PASS');assert.equal(m.sourceSha256,m.storedSha256);assert.equal(m.sourceBytes,m.storedBytes);}
 assert.equal(audit.status,'PASS');assert.equal(audit.materialCount,6);assert.equal(audit.originalsVerified,16);assert.equal(audit.orientation.status,'PASS');
 assert.ok(audit.materials.every(m=>m.content.status==='PASS'));const scan=audit.materials.find(m=>m.name.startsWith('06-'));
 assert.equal(scan.durationMs,188583);assert.deepEqual(scan.content.pages.map(p=>[p.page,p.blocks,p.rotation]),[[1,7,0],[2,7,0]]);
 assert.equal(native.accessViolation,false);assert.equal(native.stopClicked,false);assert.equal(native.diagnostics[0].exited[0].pid,8364);assert.equal(native.diagnostics[0].exited[0].exitCode,0);
});
test('original offscreen guard state is preserved even though the later stop snapshot shows a ready button',()=>{
 const original=read('original-failing-control-state.json'),later=read('bridge-r4-full16-stop-evidence.json').output[0].currentView;
 assert.equal(original.control[0].name,'读取本案复核数据');assert.equal(original.control[0].enabled,true);assert.equal(original.control[0].offscreen,true);
 assert.equal(original.sourceSha256,'67f3f79dd0374bbe809c126b798af9eb015e57206e70714fc67f99ebac958383');
 const ready=later.rows.find(row=>row.name==='读取本案复核数据');assert.equal(ready.enabled,true);assert.equal(ready.offscreen,false);
 assert.equal(read('step03-current-scan-valid.json').valid,true);assert.equal(read('step03-current-scan-audit.json').step3Pass,false);
});
test('normal failure close is tied to the original PID and start time without counting as restart acceptance',()=>{
 const identity=read('normal-close-identity-check.json'),close=read('bridge-r16-control-close-after-failure.json'),result=read('r4-result.json');
 assert.equal(identity.status,'PASS');assert.equal(identity.pid,5872);assert.equal(identity.expectedStartedUtc,'2026-11-16T09:23:23.5616994Z');assert.equal(identity.session,1);
 assert.equal(close.success,true);assert.equal(close.output[0].before.pid,5872);assert.equal(close.output[0].status,'CLOSED');
 assert.equal(close.output[0].normalCloseRequested,true);assert.equal(close.output[0].forceUsed,false);assert.deepEqual(close.output[0].remaining,[]);
 assert.equal(close.output[0].r4Step09Executed,false);assert.equal(result.steps[8].status,'UNKNOWN');
});
test('final archive verification keeps the earlier schema-assertion failure and honest legacy size coverage',()=>{
 const failed=read('closeout-return-01/archive-verification.json'),verified=read('closeout-return-01/archive-verification-final.json'),result=read('r4-result.json');
 assert.equal(failed.status,'FAIL');assert.equal(failed.error,'OLD_BYTES_DIFFER_FROM_ORIGINAL_R15');assert.equal(verified.status,'PASS');
 assert.equal(verified.archiveBytes,1261468);assert.equal(verified.members,320);
 assert.equal(sha(bytes('closeout-return-01/r4-attempt16-stopped-evidence-20261116.zip')),'a6c41bb1a9416f324d68198e25a3af4614c06d68dbbabf87cd486d1a70494f43');
 assert.equal(verified.archiveSha256,result.archive.sha256);assert.equal(verified.crc,'PASS');assert.equal(verified.exactMemberSet,'PASS');assert.equal(verified.allMemberSha256,'PASS');
 assert.equal(verified.sourceSnapshotsStable,true);assert.equal(verified.oldDirectories,86);assert.equal(verified.legacyOldPinCoverage.sha256ComparedToOriginal,4);assert.equal(verified.legacyOldPinCoverage.originalSizeBaselinesRecorded,0);
 assert.equal(verified.recoveredPlaintextInArchive,false);assert.equal(verified.businessResult,'FAIL');assert.equal(result.formalGatesPromoted,false);
 assert.equal(sha(bytes('closeout-verification/verify-r16-evidence.py')),result.finalVerifierSha256);
});
test('completed read-only collector task is removed only after its exact plan arguments are verified',()=>{
 const cleanup=read('closeout-return-01/scheduled-task-closeout.json'),plan=read('closeout-preparation/transport-plan.json');
 assert.equal(cleanup.task,'WB08-R16-closeout-20261116-01');assert.equal(cleanup.task,plan.ordinaryTask.name);
 assert.equal(cleanup.status,'OWN_COMPLETED_TASK_UNREGISTERED');assert.equal(cleanup.stateBefore,'Ready');assert.equal(cleanup.lastTaskResult,0);
 assert.equal(cleanup.actualArgumentsSha256,sha(Buffer.from(plan.ordinaryTask.arguments,'utf8')));assert.equal(cleanup.actualArgumentsSha256,cleanup.expectedArgumentsSha256);
 assert.equal(cleanup.productStarted,false);assert.equal(cleanup.caseFilesChanged,false);assert.ok(cleanup.definitionXml.length>0);
});
