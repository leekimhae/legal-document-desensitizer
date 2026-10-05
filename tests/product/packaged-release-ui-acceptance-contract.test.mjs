import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolve } from 'node:path';
import { packagedReleaseUiOutcome, requiredUiPackageBindings, requiredUiSources } from '../../tools/portable/packaged-release-ui-report.mjs';
import { verifyArchiveIdentity } from '../../tools/portable/archive-identity.mjs';
import { EXCLUSIONS, PROFILES } from '../../tools/portable/profile.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';
import { verifyPackagedCheckerRepair,verifyPackagedClosingRecords } from '../../tools/portable/packaged-checker-repair.mjs';

// This contract consumes only a successful new UI producer. The older IPC-only
// proof cannot supply any phase, screenshot or pass status for this journey.
test('current independent portable UI journey binds real controls and restarted material reading to current delivery', async () => {
  const report = JSON.parse(await readFile('artifacts/WB-04/packaged-release-ui.json', 'utf8'));
  const result = packagedReleaseUiOutcome(report); assert.equal(result.ok, true, result.message);
  if(report.checkerRepair){
    const original=await verifyPackagedCheckerRepair(report,resolve('.'));
    assert.equal(report.cleanup.path,original.cleanup.path,'closing must clean the original measured package root');
    await verifyPackagedClosingRecords(report,resolve('.'));
  }
  await verifyArchiveIdentity(report.archive, resolve('releases/portable/legal-redactor-portable-full-0.1.0.zip'));
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  for (const path of requiredUiSources) assert.ok(report.sourceHashes[path], `missing actual UI source: ${path}`);
  for (const [path, digest] of Object.entries(report.sourceHashes)) {
    const bytes = await readFile(path);
    const normalized = /\.(?:ts|js|mjs|py|cs|json|html|css)$/iu.test(path)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes;
    assert.equal(sha(normalized), digest, `UI journey source no longer current: ${path}`);
  }
  for (const path of requiredUiPackageBindings) assert.ok(report.packageBindings[path], `missing delivered UI tree: ${path}`);
  const selected = selectRoots(PROFILES.find((profile) => profile.id === 'full').roots
    .filter((item) => item.role === 'app' || item.role === 'native' || item.role === 'engine'),
  { exclusions: EXCLUSIONS, rootDir: resolve('.') }).selected;
  assert.deepEqual(Object.keys(report.packageBindings).sort(), selected.map((item) => item.path).sort(),
    'UI proof must cover the complete delivered application, renderer, native and engine tree');
  for (const [path, binding] of Object.entries(report.packageBindings)) {
    assert.equal(binding.packaged, binding.current, `UI delivered payload differs: ${path}`);
    assert.equal(sha(await readFile(path)), binding.current, `UI delivered payload is stale: ${path}`);
  }
  for (const phase of report.phases) {
    const rawPath = `artifacts/WB-04/packaged-release-ui-${phase.name}-${report.runId}.json`;
    assert.deepEqual(JSON.parse(await readFile(rawPath, 'utf8')), phase.transcript,
      `new UI raw phase differs from assessed receipt: ${phase.name}`);
  }
  for (const phase of report.phases.slice(1)) {
    assert.equal(phase.transcript.packageEntry.sha256, report.packageBindings['out/main/index.js'].packaged);
    const screenshot = phase.transcript.screenshot;
    const expected = resolve(`artifacts/WB-04/packaged-release-ui-${phase.name}-${report.runId}.png`);
    assert.equal(resolve(screenshot.path), expected, 'screenshot is not from this independent UI run');
    const bytes = await readFile(expected);
    assert.ok(bytes.length > 4000, 'UI publication screenshot must contain the actual delivered window');
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(sha(bytes), screenshot.sha256, 'UI window screenshot differs from its receipt');
  }
  await assert.rejects(lstat(report.cleanup.path), { code: 'ENOENT' }, 'successful UI run must remove its owned external root');
});
