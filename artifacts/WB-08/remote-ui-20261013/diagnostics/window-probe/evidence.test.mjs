import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
const directory = fileURLToPath(new URL('.', import.meta.url));
const json = (name) => JSON.parse(readFileSync(join(directory, name), 'utf8').replace(/^\uFEFF/, ''));

test('real isolated Hidden/Normal comparison records opposite visibility and owned cleanup without product acceptance', () => {
  const report = json('comparison.json');
  assert.equal(report.productImported, false); assert.equal(report.caseAccessed, false);
  assert.equal(report.nonOwnedProcessesStopped, false);
  assert.deepEqual(report.runs.map((run) => run.style), ['Hidden', 'Normal']);
  for (const file of report.files) assert.equal(createHash('sha256').update(readFileSync(join(directory, basename(file.path)))).digest('hex'), file.sha256);
  for (const run of report.runs) {
    assert.equal(run.exited, true); assert.equal(run.exitCode, 0); assert.equal(run.timedOut, false);
    assert.deepEqual(run.remainingOwnedProcesses, []); assert.equal(run.userDataRemoved, true);
    assert.equal(existsSync(run.ownedUserData), false);
    const result = json(basename(run.resultPath));
    assert.equal(result.pid, run.spawnPid); assert.equal(result.processExitCode, 0);
    const observations = result.events.filter((event) => ['ready', 'load', 'settled'].includes(event.phase));
    assert.equal(observations.length, 3);
    assert.ok(observations.every((event) => event.isVisible === (run.style === 'Normal')));
    // Samples after normal teardown have no live HWND and cannot assess visibility.
    const native = run.nativeSamples.filter((sample) => sample.windowExists);
    assert.ok(native.length > 0);
    assert.ok(native.every((sample) => sample.matchesSpawnPid && sample.windowVisible === (run.style === 'Normal')));
  }
  const initial = json('initial-attempt-cleanup.json');
  assert.equal(initial.initialAttempt.processExitCode, 2);
  assert.equal(initial.ownedProcessCount, 0); assert.equal(initial.removed, true);
  assert.equal(existsSync(initial.cleanedOwnedPath), false);
});
