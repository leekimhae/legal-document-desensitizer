import assert from 'node:assert/strict';
import { readFile,lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { verifyEvidence } from '../../tools/acceptance/release-sign-recovery-window-report.mjs';
import { verifyMetadataAlignedEvidence } from '../../tools/acceptance/release-sign-recovery-metadata-alignment.mjs';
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
