import test from 'node:test';
import assert from 'node:assert/strict';
import {historical,frozen,sha,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
test('T02.5 historical v1 recovery window is pinned to the accepted pre-WB05 run',()=>{
 const evidence=historical('artifacts/T02.5/recovery-window.json');assert.equal(evidence.task,'T02.5');assert.equal(evidence.status,'passed');
 assert.deepEqual(evidence.checks,{startupRecoversBeforeRequests:true,keyboardReopenRestoresCommittedMaterial:true,uncommittedBatchRemoved:true,noHalfPublication:true,corruptionBlocksProcessing:true,noPrivateErrorData:true});
 for(const file of ['desktop/native/PathBroker.cs','desktop/electron/workspace/recovery-io.ts','desktop/electron/import/import-recovery.ts','desktop/electron/paths/path-recovery.ts','tests/product/crash-recovery.test.mjs'])assert.ok(evidence.sourceSha256[file]);
 recordedHistoricalBindings(evidence.sourceSha256);assert.equal(evidence.screenshots.length,2);
 for(const shot of evidence.screenshots){const png=frozen('artifacts/T02.5/'+shot.file);assert.equal(sha(png),shot.sha256);assert.equal(png.readUInt32BE(16),shot.width);assert.equal(png.readUInt32BE(20),shot.height);}
});
test('WB05 current v2 delivery independently requires real restart, signing and authorized readback',async()=>{await verifyCurrentV2Package();});
