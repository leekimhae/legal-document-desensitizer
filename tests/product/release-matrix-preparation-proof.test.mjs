import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

for (const name of ['adoption', 'cancel']) {
  const source = await readFile(`tools/acceptance/run-release-${name}-matrix.mjs`, 'utf8');
  const guard = /(?<guard>assert\.equal\(proof\.runId,[\s\S]*?)prepared\.reviewedCasePrepared\s*=\s*true/u.exec(source)?.groups.guard;
  assert.ok(guard, `${name} must validate the original preparation receipt before launching its matrix`);
  const validate = new Function('assert', 'proof', 'prepared', name === 'cancel' ? 'preparationRunId' : 'runId', guard);
  const runId = '00000000-0000-4000-8000-000000000001';
  const prepared = { pid: 26284 };
  const receipt = () => ({ runId, status: 'observed', readings: { pid: prepared.pid },
    checks: { reviewedCasePrepared: true } });

  test(`${name} accepts the producer's actual nested preparation PID`, () => {
    assert.doesNotThrow(() => validate(assert, receipt(), prepared, runId));
  });
  test(`${name} refuses a wrong nested PID even when an unrelated top-level PID matches`, () => {
    const proof = receipt(); proof.pid = prepared.pid; proof.readings.pid += 1;
    assert.throws(() => validate(assert, proof, prepared, runId));
  });
  test(`${name} refuses a missing nested PID instead of trusting a top-level substitute`, () => {
    const proof = receipt(); proof.pid = prepared.pid; delete proof.readings.pid;
    assert.throws(() => validate(assert, proof, prepared, runId));
  });
  test(`${name} refuses a preparation receipt from another run`, () => {
    const proof = receipt(); proof.runId = '00000000-0000-4000-8000-000000000002';
    assert.throws(() => validate(assert, proof, prepared, runId));
  });
}
