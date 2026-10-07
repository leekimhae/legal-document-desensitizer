import assert from 'node:assert/strict';
import test from 'node:test';
import {adoptionMatrixOutcome} from '../../tools/acceptance/release-adoption-matrix-report.mjs';
import {cancelMatrixOutcome} from '../../tools/acceptance/release-cancel-matrix-report.mjs';
import {historical,pinnedArtifact,recordedHistoricalBindings,verifyCurrentV2Package} from './fixtures/wb05-historical-contract.mjs';
for(const [name,outcome] of [['adoption',adoptionMatrixOutcome],['cancel',cancelMatrixOutcome]]){
 test(`historical v1 ${name} matrix retains frozen real-process outcomes and raw evidence`,()=>{
  const report=historical(`artifacts/WB-04/${name}-matrix.json`),result=outcome(report);assert.equal(result.ok,true,result.message);
  const required=['desktop/electron/case/case-controller.ts','desktop/electron/paths/path-grant-service.ts','desktop/electron/case/region-artifact-store.ts',
   'desktop/electron/workspace/recovery-io.ts','desktop/electron/paths/path-recovery.ts','desktop/native/SidecarHost.cs',
   'python-core/desensitizer_core/sidecar_worker.py','python-core/desensitizer_core/publish/atomic_release.py','out/preload/index.js','out/native/SidecarHost.exe'];
  for(const path of required)assert.match(report.sourceHashes[path]??'',/^[a-f0-9]{64}$/u,path);
  recordedHistoricalBindings(report.sourceHashes);assert.equal(report.cleanup.absent,true);
  if(name==='cancel'){
   for(const phase of report.phases){pinnedArtifact(phase.log,phase.logSha256);
    if(!phase.phase.startsWith('prepare'))continue;
    const proof=JSON.parse(pinnedArtifact(phase.proofPath,phase.proofSha256));
    assert.equal(proof.readings.pid,phase.pid);assert.equal(proof.status,'observed');assert.equal(proof.checks.reviewedCasePrepared,true);
   }
   assert.equal(report.runtime.pauseSeconds,3);assert.match(report.runtime.originalWorkerSha256,/^[a-f0-9]{64}$/u);recordedHistoricalBindings(report.runtime.sourceHashes);
  }
 });
}
test('WB05 current v2 delivery independently requires real publish/sign/restart and grant/read/revoke controls',async()=>{await verifyCurrentV2Package();});
