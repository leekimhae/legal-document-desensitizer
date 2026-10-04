import assert from 'node:assert/strict';
import test from 'node:test';
import { discardWindowOutcome, discardWindowChecks } from '../../tools/acceptance/release-discard-window-report.mjs';

const fixture = () => ({ status: 'passed', fixture: { checkpoint: 'version-committed', exitCode: 70 },
  phases: ['setup', 'pending', 'discard', 'restart'].map((phase, index) => ({ phase,
    pid: 100 + index, exitCode: 0, checks: Object.fromEntries(discardWindowChecks[phase].map((key) => [key, true])) })),
  sourceHashes: Object.fromEntries(['desktop/electron/window.ts', 'desktop/electron/case/region-artifact-store.ts',
    'desktop/electron/workspace/recovery-io.ts',
    'desktop/electron/release/release-controller.ts', 'desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/sidecar_worker.py'].map((path) => [path, 'a'.repeat(64)])),
  sourceHashesAfter: Object.fromEntries(['desktop/electron/window.ts', 'desktop/electron/case/region-artifact-store.ts',
    'desktop/electron/workspace/recovery-io.ts',
    'desktop/electron/release/release-controller.ts', 'desktop/native/SidecarHost.cs',
    'python-core/desensitizer_core/sidecar_worker.py'].map((path) => [path, 'a'.repeat(64)])),
  evidencePreservedBeforeDiscard: true, pointerUnchangedAfterDiscard: true,
  versionsPreservedAfterDiscard: true, cleanup: { absent: true, nativeJournalCount: 0 }, failure: null });

test('discard refuses bounded recovery IO omitted from both snapshots', () => {
  const report = fixture(); assert.equal(discardWindowOutcome(report).ok, true);
  delete report.sourceHashes['desktop/electron/workspace/recovery-io.ts'];
  delete report.sourceHashesAfter['desktop/electron/workspace/recovery-io.ts'];
  assert.equal(discardWindowOutcome(report).ok, false);
});
test('first-publication discard requires distinct clean processes, current sources and evidence preservation', () => {
  assert.equal(discardWindowOutcome(fixture()).ok, true);
  for (const mutate of [
    (r) => { r.phases[2].checks.discardThroughSidecar = false; },
    (r) => { r.phases[3].pid = r.phases[2].pid; },
    (r) => { r.phases[3].exitCode = 1; },
    (r) => { r.sourceHashesAfter['desktop/electron/window.ts'] = 'b'.repeat(64); },
    (r) => { delete r.sourceHashes['desktop/native/SidecarHost.cs']; delete r.sourceHashesAfter['desktop/native/SidecarHost.cs']; },
    (r) => { delete r.sourceHashes['desktop/electron/case/region-artifact-store.ts']; delete r.sourceHashesAfter['desktop/electron/case/region-artifact-store.ts']; },
    (r) => { r.evidencePreservedBeforeDiscard = false; },
    (r) => { r.pointerUnchangedAfterDiscard = false; },
    (r) => { r.versionsPreservedAfterDiscard = false; },
    (r) => { r.cleanup.absent = false; },
    (r) => { r.cleanup.nativeJournalCount = 1; },
  ]) {
    const report = fixture(); mutate(report);
    assert.equal(discardWindowOutcome(report).ok, false);
  }
});
