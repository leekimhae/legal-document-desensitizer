import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

test('T02.4 policy evidence binds real CLI decisions, Main reads, cleanup and generated artifacts',async()=>{
  const evidence=JSON.parse(await readFile('artifacts/T02.4/policy-acceptance.json'));
  assert.equal(evidence.task,'T02.4');assert.equal(evidence.status,'passed');assert.equal(evidence.temporaryRemoved,true);
  assert.deepEqual(Object.keys(evidence.checks).sort(),['validDeclarationsEligible','unknownPathRejected','rawDataRejected','missingReviewRejected','privateFieldRejected','duplicateRejected','otherReleaseRejected','generatedInstructionsReadable','unknownDiskFileDenied','modifiedInstructionsDenied','pointerProjectionSafe','changedPointerDenied'].sort());
  for(const value of Object.values(evidence.checks))assert.equal(value,true);
  assert.equal(Object.keys(evidence.sourceSha256).length,11);
  for(const [path,expected]of Object.entries(evidence.sourceSha256)){
    const text=(await readFile(path,'utf8')).replace(/\r\n/g,'\n');assert.equal(createHash('sha256').update(text).digest('hex'),expected,`${path}: stale policy evidence`);
  }
});
