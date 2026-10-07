import assert from 'node:assert/strict';
import test from 'node:test';
import {discardWindowOutcome} from '../../tools/acceptance/release-discard-window-report.mjs';
import {historical,pinnedArtifact,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
test('historical v1 discard window uses the pinned accepted run rather than a mutable latest file',()=>{
 const report=historical('artifacts/WB-04/release-discard-window-da970168-b709-4844-8980-f4575d5ea3b8.json'),result=discardWindowOutcome(report);
 assert.equal(result.ok,true,result.message);assert.equal(report.task,'WB-04b');
 for(const name of ['desktop/electron/release-discard-window-wb04b-acceptance.ts','tools/acceptance/run-release-discard-window-wb04b.mjs'])assert.ok(Object.hasOwn(report.sourceHashes,name));
 assert.match(report.boundary,/Renderer -> preload -> IPC -> Main -> SidecarHost -> Python/u);recordedHistoricalBindings(report.sourceHashes);
 for(const phase of report.phases)pinnedArtifact(phase.artifactPath,phase.artifactSha256);
 assert.equal(report.cleanup.absent,true);
});
test('WB05 current v2 delivery independently requires a signed version to survive restart and controlled access',async()=>{await verifyCurrentV2Package();});
