import assert from 'node:assert/strict';
import { readFile,lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { verifyEvidence } from '../../tools/acceptance/release-sign-recovery-window-report.mjs';
import { verifyMetadataAlignedEvidence, metadataPackageOutcome } from '../../tools/acceptance/release-sign-recovery-metadata-alignment.mjs';
import { packagedSensitiveOutcome } from '../../tools/portable/packaged-sensitive-report.mjs';

test('current WB-04b native window binds four exited processes, raw sources, cleanup and separate closing',async()=>{
  const report=JSON.parse(await readFile('artifacts/WB-04b/sensitive-window-current.json','utf8'));
  const assessed=report.metadataAlignment
    ?await verifyMetadataAlignedEvidence(report,resolve('artifacts/WB-04b'),resolve('.'))
    :await verifyEvidence(report,resolve('artifacts/WB-04b'),resolve('.'));
  assert.equal(assessed.ok,true,assessed.message);
  await assert.rejects(lstat(report.cleanup.path),{code:'ENOENT'});
});
test('delivered WB-04b window includes sensitive controls, three claims and independent restart refusal',async()=>{
  const report=JSON.parse(await readFile('artifacts/WB-04/packaged-release-ui.json','utf8'));
  const assessed=packagedSensitiveOutcome(report);assert.equal(assessed.ok,true,assessed.message);
});

test('metadata-only closing rejects changed measurement, pin, peer evidence, source scope and raw closing',async()=>{
  const current=JSON.parse(await readFile('artifacts/WB-04b/sensitive-window-current.json','utf8'));
  assert.ok(current.metadataAlignment,'independent metadata alignment has not run');
  for(const change of [r=>{r.phases[1].checks=[...r.phases[1].checks,'forged-measurement']},
    r=>{r.metadataAlignment.currentPinSha256='0'.repeat(64)},
    r=>{r.metadataAlignment.packageReportSha256='0'.repeat(64)},
    r=>{r.metadataAlignment.deliveryArtifactSha256='0'.repeat(64)},
    r=>{r.metadataAlignment.sources['desktop/electron/release/release-controller.ts']='0'.repeat(64)},
    r=>{r.metadataAlignment.closing.outputSha256='0'.repeat(64)}]){
    const bad=structuredClone(current);change(bad);
    const assessed=await verifyMetadataAlignedEvidence(bad,resolve('artifacts/WB-04b'),resolve('.'));
    assert.equal(assessed.ok,false,'metadata proof must not hide the changed field');
  }
});

test('metadata closing independently rejects incomplete peer package journey and cleanup',async()=>{
  const report=JSON.parse(await readFile('artifacts/WB-04/packaged-release-ui.json','utf8'));
  const valid=await metadataPackageOutcome(report,resolve('.'));assert.equal(valid.ok,true,valid.message);
  for(const change of [r=>{r.cleanup.absent=false},r=>{r.phases[2].pid=r.phases[1].pid},
    r=>{delete r.phases[1].transcript.sensitive},r=>{r.checkerRepair.closing.outputSha256='0'.repeat(64)},
    r=>{r.sourceHashes['tools/portable/packaged-sensitive-report.mjs']='0'.repeat(64)},r=>{delete r.checkerRepair}]){
    const bad=structuredClone(report);change(bad);
    const result=await metadataPackageOutcome(bad,resolve('.'));assert.equal(result.ok,false,'peer package must have actual journey and closing');
  }
});
