import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolve } from 'node:path';
import { packagedReleaseOutcome } from '../../tools/portable/packaged-release-ipc-report.mjs';
import { verifyPackagedCheckerRepair, verifyPackagedClosingRecords } from '../../tools/portable/packaged-checker-repair.mjs';
import { verifyArchiveIdentity } from '../../tools/portable/archive-identity.mjs';
import { EXCLUSIONS, PROFILES } from '../../tools/portable/profile.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';

test('current portable journey has real publication and restarted isolated reading through delivered IPC', async () => {
  const report = JSON.parse(await readFile('artifacts/WB-04/packaged-release-ui.json', 'utf8'));
  const result = packagedReleaseOutcome(report); assert.equal(result.ok, true, result.message);
  // The current actual-control journey contains the same IPC publication/restart/read proofs.
  // Preserve every IPC assertion and also verify its checker-only independent closing provenance.
  if (report.checkerRepair) {
    const original = await verifyPackagedCheckerRepair(report, resolve('.'));
    assert.equal(report.cleanup.path, original.cleanup.path);
    await verifyPackagedClosingRecords(report, resolve('.'));
  }
  await verifyArchiveIdentity(report.archive, resolve('releases/portable/legal-redactor-portable-full-0.1.0.zip'));
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  assert.match(report.sourceHashes['desktop/electron/case/region-artifact-store.ts'] ?? '', /^[a-f0-9]{64}$/u,
    'missing region artifact source binding');
  assert.match(report.sourceHashes['desktop/electron/workspace/recovery-io.ts'] ?? '', /^[a-f0-9]{64}$/u,
    'missing bounded recovery IO source binding');
  for (const [path, digest] of Object.entries(report.sourceHashes)) {
    const bytes = await readFile(path);
    const normalized = /\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(path)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes;
    assert.equal(sha(normalized), digest, `journey source binding: ${path}`);
  }
  for (const path of ['out/main/index.js', 'out/preload/index.js', 'out/native/SidecarHost.exe',
    'out/native/PathBroker.exe', 'out/native/MineruHost.exe',
    'python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/publish/atomic_release.py',
    'python-core/desensitizer_core/publish/agent_access.py']) {
    const binding = report.packageBindings[path]; assert.ok(binding, `missing delivered ${path}`);
  }
  const selected = selectRoots(PROFILES.find((profile) => profile.id === 'full').roots
    .filter((item) => item.role === 'app' || item.role === 'native' || item.role === 'engine'),
  { exclusions: EXCLUSIONS, rootDir: resolve('.') }).selected;
  assert.deepEqual(Object.keys(report.packageBindings).sort(), selected.map((item) => item.path).sort(),
    'delivered bindings must cover the complete current application, renderer, native and engine tree');
  for (const [path, binding] of Object.entries(report.packageBindings)) {
    assert.equal(binding.packaged, binding.current, `delivered payload differs: ${path}`);
    assert.equal(sha(await readFile(path)), binding.current, `delivered version no longer current: ${path}`);
  }
  assert.equal(report.phases[1].transcript.packageEntry.sha256, report.packageBindings['out/main/index.js'].packaged);
  assert.equal(report.phases[2].transcript.packageEntry.sha256, report.packageBindings['out/main/index.js'].packaged);
  for (const phase of report.phases.slice(1)) {
    const screenshot = phase.transcript.screenshot;
    const bytes = await readFile(screenshot.path);
    assert.ok(bytes.length > 4_000, 'publication page screenshot must contain the actual window');
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(sha(bytes), screenshot.sha256, 'publication page image is bound to the actual journey');
  }
});
