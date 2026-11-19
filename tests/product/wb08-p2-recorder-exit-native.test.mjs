import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

const fixture = 'tests/product/fixtures/wb08-p2-exit-native.ps1';
const candidate = 'tools/wb08/p2-recorder';
const scenarios = ['live', 'new', 'exit'];
const warmupKeys = ['AcquirePin', 'Query', 'Owner', 'WindowApi', 'ProviderMetadata',
  'ExitProof', 'ReleaseTemporaryPin', 'Total'];

function probe(root, args) {
  const child = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', fixture,
    '-ModuleRoot', path.resolve(root), ...args,
  ], {encoding: 'utf8', timeout: 60_000, windowsHide: true});
  assert.equal(child.status, 0, child.stderr || String(child.error));
  return JSON.parse(child.stdout);
}

if (process.argv[2] === '--measure') {
  const root = process.argv[3] ?? candidate;
  const timing = process.argv.includes('--warmup-timing') ? ['-WarmupTiming'] : [];
  const cold = Array.from({length: 24}, (_, index) => probe(root, ['-Scenario', scenarios[index % 3], ...timing]));
  const hot = probe(root, ['-Count', '288', '-Priming', '12']);
  const gap81 = scenarios.map(scenario => probe(root, ['-Scenario', scenario, '-SyntheticGapMs', '81']));
  console.log(JSON.stringify({cold, hot, gap81}));
} else {
  test('native first-candidate chain checks live, newly launched and exited cmd and reaps all handles',
    {skip: process.platform !== 'win32'}, () => {
      const {rows, warmupRemaining, warmMs, warmupSegments} = probe(candidate, ['-Count', '3']);
      assert.equal(warmupRemaining, 0);
      assert.equal(warmupSegments, null);
      assert.ok(warmMs < 300, JSON.stringify({warmMs}));
      for (const [index, row] of rows.entries()) {
        assert.equal(row.scenario, scenarios[index]);
        assert.equal(row.failure, null, JSON.stringify(row));
        assert.equal(row.exitChecked, true);
        assert.equal(row.exited, index === 2);
        assert.equal(row.verified, true);
        assert.ok(row.sinceSnapshotAtExitMs < 100, JSON.stringify(row));
        assert.ok(row.birthLeadMs <= 0);
        if (index === 2) {
          assert.ok(row.exitLeadMs <= 0);
          assert.equal(row.exactFiletimeUtc, true);
        }
      }
    });

  test('native warmup returns only the closed timing fields and retains its boolean success contract',
    {skip: process.platform !== 'win32'}, () => {
      const {warmupSegments, warmMs, warmupRemaining} = probe(candidate, ['-WarmupTiming']);
      assert.equal(warmupRemaining, 0);
      assert.deepEqual(Object.keys(warmupSegments), warmupKeys);
      for (const value of Object.values(warmupSegments)) assert.ok(Number.isFinite(value) && value >= 0);
      const measured = warmupKeys.slice(0, -1).reduce((sum, key) => sum + warmupSegments[key], 0);
      assert.ok(measured <= warmupSegments.Total && warmupSegments.Total <= warmMs);
    });
}
