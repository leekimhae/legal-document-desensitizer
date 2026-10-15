import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { BUNDLE, HERE, ROOT, fingerprint } from './asset-model.mjs';

const productCommit = '0787366bb4c89d2cff4c26b75900e63dfad5c2c2';
const args = ['artifacts/WB-08/mixed-region-fix-20261015/make-contract.mjs',
  '--source-commit', productCommit, '--finalize'];
function git(...command) {
  const result = spawnSync('git', command, { cwd: ROOT, windowsHide: true });
  assert.equal(result.status, 0, result.stderr.toString()); return result.stdout;
}
function frozenFiles() {
  const names = readdirSync(BUNDLE, { withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => resolve(BUNDLE, entry.name));
  const walk = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) walk(path); else names.push(path);
    }
  }; walk(resolve(BUNDLE, 'payload'));
  names.push(resolve(HERE, 'WB08-mixed-region-repair-0787366b.zip'),
    resolve(HERE, 'contract-source-binding.json'), resolve(HERE, 'payload-build.json'),
    resolve(HERE, 'package-verification.json'), resolve(HERE, 'asset-handoff.json'));
  return names.sort().map(path => ({ path, ...fingerprint(readFileSync(path)) }));
}

test('fixed product source finalizes at a later HEAD without changing any frozen bundle or report bytes', () => {
  const head = git('rev-parse', 'HEAD').toString().trim();
  assert.notEqual(head, productCommit, 'this regression needs the later tests/evidence HEAD');
  git('merge-base', '--is-ancestor', productCommit, head);
  const before = frozenFiles();
  const result = spawnSync(process.execPath, args, { cwd: ROOT, windowsHide: true, encoding: 'utf8', timeout: 180000 });
  // Check immutability even on a failing preflight.
  assert.deepEqual(frozenFiles(), before);
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout.trim());
  assert.equal(report.productSourceCommit, productCommit);
  assert.equal(report.sourceFinalized, true);
  assert.equal(report.sourceCommitIsPlaceholder, false);
  assert.equal(report.sourceFilesBound, 180);
  assert.equal(report.contract.sha256, '895f60134da8a8b52fecf23be1e6d7f851124f21d37ca0115fba865a5185d356');
  writeFileSync(resolve(HERE, 'repro-finalize-command-green.log'), result.stdout);
  const verification = { schemaVersion: 1, command: [process.execPath, ...args], head,
    fixedProductSourceCommit: productCommit, fixedCommitIsHeadAncestor: true,
    sourceFilesBound: report.sourceFilesBound, sourceDriftDetected: false,
    frozenArtifactsUnchanged: true, frozenFiles: before,
    nativeHostExecuted: false, productExecuted: false, realProfileCreated: false };
  writeFileSync(resolve(HERE, 'reproducible-source-binding.json'), JSON.stringify(verification, null, 2) + '\n');
});

test('source preflight rejects a missing commit and a commit outside the selected HEAD ancestry', async () => {
  const { assertSourceBinding } = await import('./source-binding.mjs');
  const head = git('rev-parse', 'HEAD').toString().trim();
  assert.throws(() => assertSourceBinding({ git, root: ROOT, sourceCommit: '0'.repeat(40),
    head, finalize: true, sourceSnapshot: [] }));
  assert.throws(() => assertSourceBinding({ git, root: ROOT, sourceCommit: head,
    head: productCommit, finalize: true, sourceSnapshot: [] }));
});

test('source preflight retains raw-byte, committed-text and per-path git diff gates', async () => {
  const { assertSourceBinding } = await import('./source-binding.mjs');
  const head = git('rev-parse', 'HEAD').toString().trim();
  const build = JSON.parse(readFileSync(resolve(HERE, 'staged-host-build.json')));
  const pin = build.sourceSnapshot.find(row => row.path === 'python-core/desensitizer_core/sidecar_worker.py');
  assert.ok(pin);
  assert.throws(() => assertSourceBinding({ git, root: ROOT, sourceCommit: productCommit,
    head, finalize: true, sourceSnapshot: [{ ...pin, sha256: '0'.repeat(64) }] }), /source changed after private build/);
  assert.throws(() => assertSourceBinding({ git, root: ROOT, sourceCommit: productCommit,
    head, finalize: true, sourceSnapshot: [{ ...pin, lfSha256: '0'.repeat(64) }] }), /source commit does not bind/);
  let diffObserved = false;
  const changedPathGit = (...command) => {
    if (command[0] === 'diff') { diffObserved = true; throw Error('TEST_PATH_DIFF'); }
    return git(...command);
  };
  assert.throws(() => assertSourceBinding({ git: changedPathGit, root: ROOT,
    sourceCommit: productCommit, head, finalize: true, sourceSnapshot: [pin] }), /TEST_PATH_DIFF/);
  assert.equal(diffObserved, true);
  assert.equal(existsSync(resolve(BUNDLE, 'repair-contract.json')), true);
});
