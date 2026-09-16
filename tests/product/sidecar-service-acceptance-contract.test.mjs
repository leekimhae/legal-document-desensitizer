import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('T03.2 real Main service evidence binds conversion, cancellation and resource cleanup to current sources', async () => {
  const root = new URL('../..', import.meta.url);
  const artifact = new URL('artifacts/T03.2/sidecar-service-acceptance.json', root);
  assert.equal(existsSync(artifact), true, 'real Main sidecar acceptance evidence has not been captured');
  const evidence = JSON.parse(await readFile(artifact));
  assert.equal(evidence.schemaVersion, 1);
  assert.equal(evidence.task, 'T03.2');
  assert.equal(evidence.status, 'passed');
  assert.equal(evidence.syntheticOnly, true);
  assert.equal(evidence.temporaryRemoved, true);
  assert.deepEqual(Object.keys(evidence.formats).sort(), ['docx', 'html', 'pdf', 'txt']);
  for (const result of Object.values(evidence.formats)) {
    assert.equal(result.metadataOnly, true);
    assert.equal(result.sourceHashVerified, true);
    assert.equal(result.outputHashVerified, true);
    assert.equal(result.privateContentVerified, true);
    assert.ok(result.bytes > 0);
    assert.match(result.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(result.progress, ['starting', 'checking', 'converting']);
    assert.deepEqual(result.cleanup, { caseJournalAbsent: true, nativeJournalAbsent: true, serviceWaitedForNativeCleanup: true });
  }
  for (const [key, code] of [['cancellation', 'CANCELLED'], ['timeout', 'TIMEOUT']]) {
    assert.equal(evidence[key].code, code);
    assert.equal(evidence[key].noOutput, true);
    assert.deepEqual(evidence[key].cleanup, { caseJournalAbsent: true, nativeJournalAbsent: true, serviceWaitedForNativeCleanup: true });
  }
  assert.equal(evidence.cancellation.triggeredAt, 'converting');
  assert.deepEqual(evidence.recovery, { cleanRecovery: true, idempotent: true, jobsPreserved: true });
  assert.ok(evidence.limitations.includes('Crash recovery and forced process-tree termination are exercised by the separate native acceptance.'));
  const required = ['desktop/electron/sidecar/service.ts', 'desktop/electron/sidecar/supervisor.ts',
    'desktop/electron/sidecar/host-transport.ts', 'desktop/electron/ipc/sidecar-codec.ts',
    'desktop/electron/ipc/strict-json.ts', 'desktop/shared/sidecar-contract.ts', 'desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/sidecar_worker.py', 'tools/windows/build-sidecar-host.mjs',
    'tools/acceptance/run-sidecar-service.mjs'];
  for (const path of required) assert.ok(evidence.sourceSha256[path], path);
  for (const [path, expected] of Object.entries(evidence.sourceSha256)) {
    const source = (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n');
    assert.equal(createHash('sha256').update(source).digest('hex'), expected, `${path}: stale acceptance`);
  }
  for (const binary of ['SidecarHost.exe', 'PathBroker.exe']) assert.match(evidence.nativeBinarySha256[binary], /^[a-f0-9]{64}$/);
});
