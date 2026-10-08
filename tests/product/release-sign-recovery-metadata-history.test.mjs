import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { verifyMetadataAlignedEvidence, metadataPackageOutcome } from '../../tools/acceptance/release-sign-recovery-metadata-alignment.mjs';
import { packagedReleaseUiOutcome } from '../../tools/portable/packaged-release-ui-report.mjs';
import { withMetadataHistory } from './helpers/metadata-history-fixture.mjs';

test('historical QA metadata rejects changed measurement, pin, peer, scope and raw closing', async t => {
  await withMetadataHistory(t, async ({ window: current, repo }) => {
    const artifactRoot = resolve('artifacts/WB-04b');
    const valid = await verifyMetadataAlignedEvidence(current, artifactRoot, repo);
    assert.equal(valid.ok, true, valid.message);
    for (const change of [r => { r.phases[1].checks = [...r.phases[1].checks, 'forged-measurement']; },
      r => { r.metadataAlignment.currentPinSha256 = '0'.repeat(64); },
      r => { r.metadataAlignment.packageReportSha256 = '0'.repeat(64); },
      r => { r.metadataAlignment.deliveryArtifactSha256 = '0'.repeat(64); },
      r => { r.metadataAlignment.sources['desktop/electron/release/release-controller.ts'] = '0'.repeat(64); },
      r => { r.metadataAlignment.closing.outputSha256 = '0'.repeat(64); }]) {
      const bad = structuredClone(current); change(bad);
      const result = await verifyMetadataAlignedEvidence(bad, artifactRoot, repo);
      assert.equal(result.ok, false, 'historical fixture mutation must be refused');
    }
  });
});

test('historical QA closing rejects incomplete peer journey, cleanup and missing repair graph', async t => {
  await withMetadataHistory(t, async ({ packaged: report, repo }) => {
    const valid = await metadataPackageOutcome(report, repo); assert.equal(valid.ok, true, valid.message);
    for (const change of [r => { r.cleanup.absent = false; }, r => { r.phases[2].pid = r.phases[1].pid; },
      r => { delete r.phases[1].transcript.sensitive; }, r => { r.checkerRepair.closing.outputSha256 = '0'.repeat(64); },
      r => { r.sourceHashes['tools/portable/packaged-sensitive-report.mjs'] = '0'.repeat(64); },
      r => { delete r.checkerRepair; }]) {
      const bad = structuredClone(report); change(bad);
      const result = await metadataPackageOutcome(bad, repo);
      assert.equal(result.ok, false, 'peer mutation must be refused after a valid historical positive control');
    }
  });
});

test('historical QA uses its admitted temporary environment and restores it on exception', async t => {
  const originalTemp = tmpdir();
  const keys = ['TEMP', 'TMP', 'TMPDIR'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const privateTemp = join(originalTemp, 'metadata-history-private-environment');
  const sentinel = new Error('historical scoped exception');
  let report;
  try {
    for (const key of keys) process.env[key] = privateTemp;
    assert.equal(tmpdir(), privateTemp);
    await assert.rejects(withMetadataHistory(t, async ({ packaged, repo }) => {
      report = packaged;
      const admittedRoot = packaged.cleanup.path, admittedParent = dirname(admittedRoot);
      assert.equal(tmpdir(), admittedParent);
      for (const key of keys) assert.equal(process.env[key], privateTemp);
      const valid = await metadataPackageOutcome(packaged, repo);
      assert.equal(valid.ok, true, valid.message);
      const forged = structuredClone(packaged);
      forged.cleanup.path = join(privateTemp, basename(packaged.cleanup.path));
      assert.equal(packagedReleaseUiOutcome(forged).ok, false);
      packaged.cleanup.path = forged.cleanup.path;
      assert.equal(tmpdir(), admittedParent, 'mutable report must not change the admitted historical environment');
      packaged.cleanup.path = admittedRoot;
      throw sentinel;
    }), error => error === sentinel);
    assert.equal(tmpdir(), privateTemp, 'historical scope must restore the live tmpdir binding');
    assert.equal(packagedReleaseUiOutcome(report).ok, false, 'live validator must still refuse the historical root');
    for (const key of keys) assert.equal(process.env[key], privateTemp);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
  assert.equal(tmpdir(), originalTemp);
});
