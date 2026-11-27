import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const C03_DIR = resolve(ROOT, 'artifacts/WB-08/candidate-10-c03-guest-20261127');
const C02_DIR = resolve(ROOT, 'artifacts/WB-08/candidate-10-c02-b09-guest-20261127');
const C01_DIR = resolve(ROOT, 'artifacts/WB-08/candidate-10-c01-b07-guest-20261127');

test('Candidate 10 C03 guest receipt proves Host-Only WSAEACCES direct firewall rejection and clean restore', () => {
  const net = JSON.parse(readFileSync(resolve(C03_DIR, 'c03-network-wsaeacces.json'), 'utf8'));
  assert.equal(net.internetDefaultRoutesCount, 0);
  assert.equal(net.baselineBeforeRules.electron.connected, true);
  assert.equal(net.baselineBeforeRules.pythonMain.connected, true);
  assert.equal(net.appliedRulesCount, 7);
  assert.equal(net.blockedAttempts.electron.connected, false);
  assert.equal(net.blockedAttempts.electron.code, 'EACCES');
  assert.equal(net.blockedAttempts.pythonMain.connected, false);
  assert.equal(net.blockedAttempts.pythonMain.winerror, 10013);
  assert.equal(net.blockedAttempts.pythonPaddle.connected, false);
  assert.equal(net.blockedAttempts.pythonPaddle.winerror, 10013);
  assert.equal(net.remainingRulesAfterRestore, 0);
});

test('Candidate 10 C03 guest receipt proves 6/6 real DPI cells (125% & 150%) with PNG screenshots on 3840x2160', () => {
  const dpi = JSON.parse(readFileSync(resolve(C03_DIR, 'c03-dpi-6cells.json'), 'utf8'));
  assert.equal(dpi.cellsCount, 6);
  assert.equal(dpi.cells.length, 6);
  assert.deepEqual(dpi.candidateProcsAfter, []);
  for (const cell of dpi.cells) {
    assert.equal(cell.observedScalePercent, cell.targetScale);
    assert.equal(cell.foreground, true);
    assert.ok(cell.pngBytes > 50000, `${cell.pngFile} must be a non-trivial PNG screenshot`);
    assert.equal(existsSync(resolve(C03_DIR, cell.pngFile)), true, `Missing archived PNG ${cell.pngFile}`);
  }
  const maxCell = dpi.cells.find((c) => c.targetScale === 150 && c.logical === '1920x1080');
  assert.equal(maxCell.outerWidth, 2880);
  assert.equal(maxCell.outerHeight, 1620);
});

test('Candidate 10 C02 B09 guest receipt proves two distinct Main PIDs, AppContainer execution, and zero lingering ACL/journals/procs', () => {
  const b09 = JSON.parse(readFileSync(resolve(C02_DIR, 'c02-b09-two-main-result.json'), 'utf8'));
  assert.equal(b09.twoDistinctMainPids, true);
  assert.notEqual(b09.main1.pid, b09.main2.pid);
  assert.equal(b09.main1.sidecar.exitCode, 0);
  assert.equal(b09.main1.mineru.exitCode, 0);
  assert.equal(b09.main2.sidecarRecover.exitCode, 0);
  assert.equal(b09.main2.mineruRecover.exitCode, 0);
  assert.equal(b09.lingeringJournals, 0);
  assert.deepEqual(b09.candidateProcsAfter, []);
  for (const v of Object.values(b09.preAclAppContainerCount)) assert.equal(v, 0);
  for (const v of Object.values(b09.postAclAppContainerCount)) assert.equal(v, 0);
});

test('Candidate 10 C01 B07 guest receipt is VERIFIED / CLOSED / exit 0 with independent verifyEvidence PASS and clean guest', async () => {
  const result = JSON.parse(readFileSync(resolve(C01_DIR, 'result.json'), 'utf8'));
  const verify = JSON.parse(readFileSync(resolve(C01_DIR, 'verify-evidence-result.json'), 'utf8'));
  const cleanup = JSON.parse(readFileSync(resolve(C01_DIR, 'cleanup.json'), 'utf8'));
  const exitText = readFileSync(resolve(C01_DIR, 'exit-code.txt'), 'utf8').trim();

  assert.equal(exitText, '0');
  assert.equal(result.status, 'VERIFIED');
  assert.equal(result.appExit, 'CLOSED');
  assert.equal(result.candidate.zipSha256, '5d13edfe9fc1789c9bc58056e2fa23a5e5d4ea429a954f49a9c4ab77f447b6d6');
  assert.equal(result.candidate.payloadManifestSha256, '667e7b5eda1e122898a043eacd35c3c7e947fb4a40633fe527c2df577ba7134a');
  assert.equal(verify.independentVerify, 'PASS');
  assert.deepEqual(cleanup.candidateProcs, []);
  assert.equal(cleanup.lingeringTasks, 0);
});
