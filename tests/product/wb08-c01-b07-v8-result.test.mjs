import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { currentReleaseId, observePublication } from '../../artifacts/WB-08/c01-b07-guest-v8-result-20261126/automation/publish-status.mjs';
import { verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';

const v1 = '24aab431-0968-4b64-8a3c-3184c64fe82a';
const v2 = '0de645e6-fdd0-4ba0-b8a2-cb6ed28e02ec';
const archive = new URL('../../artifacts/WB-08/c01-b07-guest-v8-result-20261126/', import.meta.url);
const bytes = name => readFileSync(new URL(name, archive));
const receipt = name => JSON.parse(bytes(name));
const pin = data => ({ bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });

function releasePage({ status, banner, locked = false, alert = false }) {
  const elements = {
    '[data-release-panel] [data-release-tab="publish"] > p': [
      { textContent: status }, { textContent: '安全检查：尚未运行' },
    ],
    '[data-release-panel] [data-release-tab="publish"] button': [
      { textContent: '读取发布状态', disabled: locked },
    ],
    '[data-release-panel] > p[role="status"]': [{ textContent: banner }],
  };
  return {
    querySelector(selector) {
      if (selector === '[data-release-panel] > p[role="alert"]') return alert ? {} : null;
      if (selector === '[data-release-panel]') return { textContent: `回退到已发布版本 ${v1}` };
      throw new Error(`Unexpected selector ${selector}`);
    },
    querySelectorAll(selector) {
      assert.ok(Object.hasOwn(elements, selector), selector);
      return elements[selector];
    },
  };
}

test('v8 rejects the rollback label, unrelated UUIDs, and incomplete or invalid release status', () => {
  const banner = `已发布版本 ${v1}。`;
  for (const status of ['当前版本：尚未发布', `当前版本：${v1.slice(0, -1)}`,
    `当前版本：${v1.replace('-4b64-', '-1b64-')}`, `其他版本：${v1}`, `当前版本：${v1} 延伸文字`]) {
    assert.equal(currentReleaseId(releasePage({ status, banner }), null), null);
  }
  const status = `当前版本：${v1}`;
  assert.equal(currentReleaseId(releasePage({ status, banner: '回退到已发布版本' }), null), null);
  assert.equal(currentReleaseId(releasePage({ status, banner, alert: true }), null), null);
  assert.equal(currentReleaseId(releasePage({ status, banner, locked: true }), null), null);
  assert.equal(currentReleaseId(releasePage({ status, banner }), null), v1);
});

test('v8 requires a distinct V2 UUID and a success banner for the same release', () => {
  assert.equal(currentReleaseId(releasePage({ status: `当前版本：${v1.toUpperCase()}`, banner: `已发布版本 ${v1}。` }), v1), null);
  assert.equal(currentReleaseId(releasePage({ status: `当前版本：${v2}`, banner: `已发布版本 ${v1}。` }), v1), null);
  assert.equal(currentReleaseId(releasePage({ status: `当前版本：${v2}`, banner: `已发布版本 ${v2}。` }), v1), v2);
});

test('v8 starts observing before one publish click and waits for the changed DOM', async () => {
  let page = releasePage({ status: `当前版本：${v1}`, banner: `已发布版本 ${v1}。` });
  let notify;
  let clicks = 0;
  let disconnects = 0;
  const panel = {};
  const context = {
    panel,
    button: { click() { assert.ok(notify); clicks++; } },
    readReleaseId: () => currentReleaseId(page, v1),
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(target) { assert.equal(target, panel); notify = this.callback; }
      disconnect() { disconnects++; }
    },
    clearTimeout,
    setTimeout,
  };
  const observed = runInNewContext(`(${observePublication.toString()})(panel, button, readReleaseId, 100)`, context);
  notify();
  assert.equal(disconnects, 0);
  page = releasePage({ status: `当前版本：${v2}`, banner: `已发布版本 ${v2}。` });
  notify();
  assert.equal(await observed, v2);
  assert.equal(clicks, 1);
  assert.equal(disconnects, 1);
});

test('v8 exposes the inspector only on the first matching packaged Main launch', t => {
  const directory = mkdtempSync(join(tmpdir(), 'wb08-v8-inspector-'));
  const probe = join(directory, 'run.mjs');
  t.after(() => {
    unlinkSync(probe);
    rmdirSync(directory);
  });
  writeFileSync(probe, `
    import assert from 'node:assert/strict';
    import { spawn } from 'node:child_process';
    import { join } from 'node:path';
    const run = process.argv[4];
    const packageRoot = join(run, 'package', 'CaseRedactor-Paddle');
    const executable = join(packageRoot, 'runtime', 'electron', 'electron.exe');
    const options = { cwd: packageRoot };
    const args = [packageRoot, '--user-data-dir=' + join(run, 'profile'), '--remote-debugging-pipe'];
    assert.deepEqual(spawn('other.exe', args, options), ['other.exe', args, options]);
    assert.deepEqual(spawn(executable, [], options), [executable, [], options]);
    assert.deepEqual(spawn(executable, args, options),
      [executable, [packageRoot, '--inspect=127.0.0.1:19377', ...args.slice(1)], options]);
    assert.deepEqual(spawn(executable, args, options), [executable, args, options]);
  `);
  const stub = `import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    cp.spawn = (...args) => args;
    syncBuiltinESMExports();`;
  const preload = new URL('../../artifacts/WB-08/c01-b07-guest-v8-result-20261126/automation/main-inspector.mjs', import.meta.url);
  const child = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stub)}`,
    '--import', preload.href, probe, '--run', 'placeholder.zip', directory], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
});

test('v8 archived guest receipts preserve bytes and pass the fixture and grant privacy checks', () => {
  const manifest = receipt('evidence-manifest.json');
  assert.deepEqual(manifest.files.slice(0, 3).map(row => row.name), ['result.json', 'stderr.log', 'exit-code.txt']);
  assert.equal(manifest.privacy, 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE');
  for (const row of manifest.files) {
    const content = bytes(row.name);
    assert.equal(row.match, true);
    assert.equal(row.fixtureHits, 0);
    assert.deepEqual(row.host, row.guest);
    assert.deepEqual(pin(content), row.guest);
    assert.doesNotMatch(content.toString(), /"grantId"|"paragraphs"|"material"\s*:|case\.v8\.[a-f0-9]+@example\.test|【合成复核邮箱\d+】/u);
  }
});

test('v8 records the actual early stop after window discovery and before any published workspace', () => {
  const driver = receipt('ui-driver-result.json');
  assert.equal(driver.status, 'UNVERIFIED');
  assert.equal(driver.code, 'MAIN_UI_EVALUATION');
  assert.deepEqual(driver.stages.map(stage => stage.name), ['WAIT_INSPECTOR', 'CREATE_WORKSPACE', 'UI_DRIVER_STOPPED']);
  assert.deepEqual(receipt('ui-progress.json').stages, driver.stages);
  const state = receipt('route-provenance.json');
  assert.equal(state.workspaceCount, 0);
  assert.deepEqual(state.records, []);
  assert.deepEqual(state.flags, { publishedDirectory: false, v1Signal: false, v2PlanSignal: false });
});

test('v8 strict verifier rejects the archived probe result for the missing evidence chain', async () => {
  const result = receipt('result.json');
  const independent = receipt('verify-evidence-result.json');
  const manifest = receipt('evidence-manifest.json');
  assert.deepEqual([result.status, result.code, result.appExit], ['UNVERIFIED', 'OPERATOR_NOT_READY', 'CLOSED']);
  assert.equal(bytes('exit-code.txt').toString().trim(), '1');
  assert.equal(result.evidence, undefined);
  assert.equal(result.progress, undefined);
  await assert.rejects(verifyEvidence(result.evidence), { message: 'EVIDENCE_SHAPE' });
  assert.equal(independent.resultSha256, pin(bytes('result.json')).sha256);
  assert.equal(independent.probeStatus, result.status);
  assert.equal(independent.appExit, result.appExit);
  assert.deepEqual([independent.status, independent.code, independent.exitCode], ['FAIL', 'EVIDENCE_SHAPE', 1]);
  assert.equal(manifest.guestB07, 'BACKEND_UNVERIFIED');
});

test('v8 executed once in the ordinary session with the frozen candidate and probe', () => {
  const preflight = receipt('preflight.json');
  const manifest = receipt('evidence-manifest.json');
  const ordinary = receipt('ordinary-result.json');
  assert.deepEqual(preflight.network, [{ Name: 'Ethernet0', Status: 'Disconnected' }]);
  assert.equal(preflight.candidateProcessCount, 0);
  assert.equal(preflight.rootExists, false);
  assert.ok(preflight.cFreeBytes > 0);
  assert.equal(manifest.root, 'C:\\WB08B07v8');
  assert.equal(manifest.zipAccess, 'READ_ONLY');
  assert.equal(ordinary.formalStarts, 1);
  assert.equal(ordinary.account, 'DESKTOP-NTBK127\\小李');
  assert.equal(ordinary.session, 1);
  assert.equal(ordinary.elevated, false);
  assert.equal(ordinary.integrityRid, 8192);
  assert.equal(ordinary.electronVersion, '44.1.1');
  assert.equal(ordinary.zip.bytes, 553_912_983);
  assert.equal(ordinary.fixture.bom, false);
  assert.equal(ordinary.fixture.importCount, 2);
  const deployed = receipt('deployment.json').pins;
  const matches = (name, content) => {
    const { name: deployedName, ...deployedPin } = deployed.find(row => row.name === name);
    assert.equal(deployedName, name);
    assert.deepEqual(deployedPin, pin(content));
  };
  for (const file of ['evidence.mjs', 'renderer.mjs', 'run.mjs']) {
    const name = `tools/wb08/b07-probe/${file}`;
    const git = spawnSync('git', ['show', `94044ba5:${name}`]);
    assert.equal(git.status, 0);
    matches(name, git.stdout);
  }
  for (const name of ['ui-driver.mjs', 'publish-status.mjs', 'main-inspector.mjs', 'auto.ps1']) {
    matches(name, bytes(`automation/${name}`));
  }
});

test('v8 preserves the 49 cases, seven release roots and three archives, then removes the temporary task and staging', () => {
  const comparison = receipt('protection-comparison.json');
  for (const key of ['host', 'guest', 'namedArchives', 'historicalTasks']) assert.equal(comparison[key], 'MATCH');
  assert.deepEqual(comparison.guestDifferences, []);
  assert.equal(comparison.existingCases, 49);
  assert.equal(comparison.releaseRoots, 7);
  assert.deepEqual(bytes('host-before.json'), bytes('host-after.json'));
  assert.deepEqual(bytes('named-archives-before.json'), bytes('named-archives-after.json'));
  const named = receipt('named-archives-after.json');
  assert.deepEqual(named.archives.map(row => row.path), ['C:\\WB08独立验收-R4-20261113', 'C:\\WB08独立验收-20261113', 'C:\\PaddleManual-20261115']);
  assert.ok(named.archives.every(row => row.exists && row.tree.linkCount === 0 && row.tree.fileCount > 30_000));
  const before = receipt('guest-before.json');
  const after = receipt('guest-after.json');
  for (const key of comparison.guestFields) assert.deepEqual(before[key], after[key], key);
  assert.equal(after.v6Handoff.root.path, 'C:\\WB08B07v6');
  assert.equal(after.v7Handoff.root.path, 'C:\\WB08B07v7');
  const final = receipt('final-readback.json');
  assert.equal(final.candidateProcessCount, 0);
  assert.equal(final.uiControllerProcessCount, 0);
  assert.equal(final.remaining, false);
  assert.equal(final.transportScratch.remaining, false);
  assert.equal(receipt('cleanup.json').remaining, false);
  assert.equal(final.preExistingTasks.length, 19);
  assert.ok(final.preExistingTasks.every(task => task.state === 'Ready'));
  assert.equal(final.candidatePinsVerified, 15);
  assert.deepEqual(final.historicalTaskDefinitions, receipt('task-definitions-before.json').historicalTaskDefinitions);
});
