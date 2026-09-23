import assert from 'node:assert/strict';
import test from 'node:test';
import { phaseOutcome, requiredPhaseChecks } from '../../tools/acceptance/case-ipc-window-report.mjs';

const runId = '94bcb799-4754-4d53-95d6-9c0bf95e44c4';
const answer = (phase, checks = Object.fromEntries(requiredPhaseChecks[phase].map((key) => [key, true]))) =>
  JSON.stringify({ task: 'WB-03', phase, runId, status: 'passed', checks });

test('WB-03 phase requires its own verdict, run identity, and complete checks', () => {
  assert.equal(phaseOutcome('[wb03] manual plan\n', { code: 0 }, 'write', runId).ok, false);
  assert.equal(phaseOutcome(answer('restart'), { code: 0 }, 'write', runId).ok, false);
  assert.equal(phaseOutcome(answer('write').replace(runId, 'other'), { code: 0 }, 'write', runId).ok, false);
  const short = Object.fromEntries(requiredPhaseChecks.write.slice(1).map((key) => [key, true]));
  assert.equal(phaseOutcome(answer('write', short), { code: 0 }, 'write', runId).ok, false);
  assert.equal(phaseOutcome(answer('write'), { code: 9 }, 'write', runId).ok, false);
  assert.equal(phaseOutcome(answer('write'), { code: 0, timedOut: true }, 'write', runId).ok, false);
});

test('WB-03 phase accepts only exact positive check sets', () => {
  for (const phase of ['write', 'restart', 'verify-revoked']) {
    const result = phaseOutcome(`[wb03] ready\n${answer(phase)}\n`, { code: 0 }, phase, runId);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.verdict.runId, runId);
  }
  const extra = { ...Object.fromEntries(requiredPhaseChecks.write.map((key) => [key, true])), skipped: true };
  assert.equal(phaseOutcome(answer('write', extra), { code: 0 }, 'write', runId).ok, false);
});
