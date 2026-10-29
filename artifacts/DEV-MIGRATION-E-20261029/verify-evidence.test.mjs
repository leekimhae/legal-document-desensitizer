import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const receipt = JSON.parse(readFileSync(new URL('./checks.json', import.meta.url), 'utf8'));
const digest = file => createHash('sha256').update(readFileSync(resolve(root, file))).digest('hex');

test('migration receipt binds the actual E drive checkout and inspected source bytes', () => {
  assert.equal(receipt.task, 'DEV-MIGRATION-E-20261029');
  assert.equal(receipt.root, realpathSync(root));
  assert.equal(receipt.compatibilityTarget, realpathSync(receipt.compatibilityRoot));
  assert.equal(receipt.compatibilityTarget, receipt.root);
  assert.equal(receipt.sourceHashes.length, 8);
  for (const entry of receipt.sourceHashes) assert.equal(digest(entry.file), entry.sha256, entry.file);
});

test('inspection preserves every pre-existing tracked dirty file and deletion', () => {
  assert.equal(receipt.preservedDirtyFiles.length, 24);
  for (const entry of receipt.preservedDirtyFiles) {
    assert.equal(existsSync(resolve(root, entry.file)), entry.exists, entry.file);
    if (entry.exists) assert.equal(digest(entry.file), entry.sha256, entry.file);
  }
});

test('direct package metadata does not conceal broken links and missing command entries', () => {
  assert.deepEqual(receipt.dependencies.map(item => item.entries.length), [12, 35]);
  for (const group of receipt.dependencies) {
    for (const entry of group.entries) assert.equal(entry.actual, entry.expected, entry.name);
  }
  assert.equal(receipt.linkScan.root.broken, 13);
  assert.equal(receipt.linkScan.demo.broken, 0);
  assert.equal(receipt.linkScan.root.absoluteOldRootLinks + receipt.linkScan.demo.absoluteOldRootLinks, 1618);
  assert.deepEqual(receipt.missingDevelopmentEntries, ['node_modules/.bin', 'node_modules/.modules.yaml']);
  assert.equal(receipt.healthy, false);
});

test('runtime inventory distinguishes missing files from presence and size checks', () => {
  const [markitdown, mineru] = receipt.inventory;
  assert.equal(markitdown.engine, 'markitdown');
  assert.deepEqual([markitdown.total, markitdown.present, markitdown.missingCount], [4211, 0, 4211]);
  assert.equal(mineru.engine, 'mineru');
  assert.deepEqual([mineru.total, mineru.present, mineru.missingCount, mineru.wrongSizeCount], [25764, 25764, 0, 0]);
  for (const item of receipt.inventory) {
    assert.equal(item.present + item.missingCount, item.total);
    assert.equal(item.completeHashCheck, false);
  }
  assert.equal(receipt.markitdownActivation.status, 1);
  assert.match(receipt.markitdownActivation.stderr, /MARKITDOWN_RUNTIME_INTEGRITY/);
});

test('failed normal entry points remain failures despite successful direct tool execution', () => {
  for (const item of receipt.launchCommands) {
    assert.equal(item.status, 1);
    assert.match(item.stderr, /electron-vite/);
  }
  assert.deepEqual(receipt.pnpmChecks.map(item => item.status), [1, 1, 0]);
  assert.match(receipt.pnpmChecks[0].raw, /tsc.*not recognized/);
  assert.match(receipt.pnpmChecks[1].raw, /oxlint.*not recognized/);
  assert.match(receipt.pnpmChecks[2].raw, /Schemas verified: 15/);
  const failedImport = receipt.buildToolImports.find(item => item.name === 'electron-vite');
  assert.equal(failedImport.status, 1);
  assert.match(failedImport.error, /picocolors/);
  for (const name of ['direct-typecheck-node', 'direct-typecheck-web', 'direct-lint']) {
    assert.equal(receipt.directChecks.find(item => item.name === name).status, 0);
  }
});

test('embedded interpreters and limited MinerU import smoke have actual output', () => {
  for (const name of ['python-base', 'mineru-python']) {
    const item = receipt.directChecks.find(entry => entry.name === name);
    assert.equal(item.status, 0);
    assert.match(JSON.parse(item.stdout).version, /^3\.12\.10 /);
  }
  assert.equal(receipt.mineruImportSmoke.status, 0);
  const result = JSON.parse(receipt.mineruImportSmoke.raw.trim());
  assert.equal(result.tensorSum, 6);
  assert.equal(result.torch, '2.10.0+cpu');
  assert.match(result.mineruModule, /mineru/);
});

test('desktop readiness only establishes existing build startup and leaves broader gates false', () => {
  assert.equal(receipt.desktopSmoke.status, 0);
  assert.equal(receipt.desktopSmoke.ready, true);
  assert.match(receipt.desktopSmoke.stdout, /"event":"t01\.1-ready"/);
  assert.equal(receipt.desktopSmoke.root, receipt.root);
  assert.equal(receipt.productSourceChanged, false);
  assert.equal(receipt.productionAcceptance, false);
  assert.equal(receipt.fullRegressionRun, false);
});

test('raw test output supports counts and retains the first sandbox failure', () => {
  for (const [item, tests, passed, failed] of [
    [receipt.nativeTests, 27, 27, 0], [receipt.demoTests, 81, 81, 0], [receipt.sandboxTests, 27, 16, 11],
  ]) {
    assert.deepEqual([item.tests, item.pass, item.fail, item.skipped, item.cancelled], [tests, passed, failed, 0, 0]);
    for (const key of ['tests', 'pass', 'fail']) assert.match(item.raw, new RegExp(`ℹ ${key} ${item[key]}(?:\\r?\\n|$)`));
  }
  assert.match(receipt.sandboxTests.raw, /EPERM/);
  assert.match(receipt.sandboxTests.raw, /FileLoadException/);
});
