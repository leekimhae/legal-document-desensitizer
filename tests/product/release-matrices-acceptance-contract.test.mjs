import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { adoptionMatrixOutcome } from '../../tools/acceptance/release-adoption-matrix-report.mjs';
import { cancelMatrixOutcome } from '../../tools/acceptance/release-cancel-matrix-report.mjs';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const [name, outcome] of [['adoption', adoptionMatrixOutcome], ['cancel', cancelMatrixOutcome]]) {
  test(`current ${name} matrix evidence binds real Main, original worker, native cleanup and fresh processes`, async () => {
    const artifact = resolve(`artifacts/WB-04/${name}-matrix.json`);
    assert.ok(existsSync(artifact), `${name} matrix has not actually run`);
    const report = JSON.parse(await readFile(artifact, 'utf8')), result = outcome(report);
    assert.equal(result.ok, true, result.message);
    const required = ['desktop/electron/case/case-controller.ts', 'desktop/electron/paths/path-grant-service.ts',
      'desktop/electron/case/region-artifact-store.ts',
      'desktop/electron/workspace/recovery-io.ts',
      'desktop/electron/paths/path-recovery.ts', 'desktop/native/SidecarHost.cs',
      'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/publish/atomic_release.py',
      'out/preload/index.js', 'out/native/SidecarHost.exe'];
    for (const path of required) assert.match(report.sourceHashes[path] ?? '', /^[a-f0-9]{64}$/u, path);
    for (const [path, expected] of Object.entries(report.sourceHashes)) {
      const bytes = await readFile(resolve(path));
      const current = /\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path)
        ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes;
      assert.equal(sha(current), expected, `source changed: ${path}`);
    }
    if (name === 'cancel') {
      for (const phase of report.phases) {
        assert.equal(sha(await readFile(phase.log)), phase.logSha256, `child output changed: ${phase.phase}`);
        if (!phase.phase.startsWith('prepare')) continue;
        const bytes = await readFile(phase.proofPath), proof = JSON.parse(bytes);
        assert.equal(sha(bytes), phase.proofSha256);
        assert.equal(proof.readings.pid, phase.pid);
        assert.equal(proof.status, 'observed');
        assert.equal(proof.checks.reviewedCasePrepared, true);
      }
      assert.equal(report.runtime.pauseSeconds, 3);
      assert.equal(sha(await readFile('python-core/desensitizer_core/sidecar_worker.py')),
        report.runtime.originalWorkerSha256);
      for (const [path, expected] of Object.entries(report.runtime.sourceHashes)) {
        if (path === 'python-core/desensitizer_core/sidecar_worker.py') continue;
        assert.equal(sha(await readFile(resolve(path))), expected, `private runtime changed business source: ${path}`);
      }
      assert.equal(existsSync(report.runtime.path), false);
    }
    assert.equal(existsSync(report.cleanup.path), false);
  });
}
