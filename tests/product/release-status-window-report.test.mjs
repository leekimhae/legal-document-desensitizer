import assert from 'node:assert/strict';
import test from 'node:test';
import { phaseOutcome, requiredPhaseChecks, reportOutcome } from '../../tools/acceptance/release-status-window-report.mjs';

const runId = '94bcb799-4754-4d53-95d6-9c0bf95e44c4';
const checked = (phase) => Object.fromEntries(requiredPhaseChecks[phase].map((name) => [name, true]));
const verdict = (phase, checks = checked(phase)) => JSON.stringify({ task: 'WB-04a',
  phase, runId, status: 'passed', checks });

test('release status phase needs its own zero-exit, exact positive verdict', () => {
  for (const phase of Object.keys(requiredPhaseChecks)) {
    assert.equal(phaseOutcome(`[wb04a] ready\n${verdict(phase)}\n`,
      { code: 0, signal: null, timedOut: false }, phase, runId).ok, true);
    assert.equal(phaseOutcome(verdict(phase), { code: 1 }, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase), { code: 0, timedOut: true }, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase).replace(runId, 'other'), { code: 0 }, phase, runId).ok, false);
    assert.equal(phaseOutcome(verdict(phase, { ...checked(phase), skipped: true }),
      { code: 0 }, phase, runId).ok, false);
    const short = { ...checked(phase) }; delete short[requiredPhaseChecks[phase][0]];
    assert.equal(phaseOutcome(verdict(phase, short), { code: 0 }, phase, runId).ok, false);
    assert.equal(phaseOutcome(`${verdict(phase)}\n${verdict(phase)}`,
      { code: 0 }, phase, runId).ok, false);
  }
  assert.equal(phaseOutcome('', { code: 0 }, 'unknown', runId).ok, false);
});

test('whole report needs every phase, distinct processes, source binding, and cleanup', () => {
  const phases = Object.keys(requiredPhaseChecks).map((phase, index) => ({ phase,
    exitCode: 0, pid: index + 100, checks: checked(phase) }));
  const report = { task: 'WB-04a', runId, status: 'passed', phases,
    fixture: { firstExitCode: 0, crashExitCode: 70, checkpoint: 'version-committed' },
    sourceHashes: { 'desktop/electron/release/release-controller.ts': 'a'.repeat(64) },
    sourceHashesAfter: { 'desktop/electron/release/release-controller.ts': 'a'.repeat(64) },
    cleanup: { absent: true }, failure: null };
  assert.equal(reportOutcome(report).ok, true);
  assert.equal(reportOutcome({ ...report, phases: phases.slice(1) }).ok, false);
  assert.equal(reportOutcome({ ...report, phases: phases.map((item) => ({ ...item, pid: 100 })) }).ok, false);
  assert.equal(reportOutcome({ ...report, sourceHashesAfter: { ...report.sourceHashes,
    'desktop/electron/release/release-controller.ts': 'b'.repeat(64) } }).ok, false);
  assert.equal(reportOutcome({ ...report, cleanup: { absent: false } }).ok, false);
  assert.equal(reportOutcome({ ...report, fixture: { ...report.fixture, crashExitCode: 0 } }).ok, false);
  assert.equal(reportOutcome({ ...report, status: 'failed' }).ok, false);
});
