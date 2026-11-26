import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { verifyEvidence } from '../../tools/wb08/b07-probe/evidence.mjs';
import test from 'node:test';
import { withEnabledControl } from '../../artifacts/WB-08/c01-b07-guest-v9-result-20261126/automation/ui-controls.mjs';
import { currentReleaseId } from '../../artifacts/WB-08/c01-b07-guest-v9-result-20261126/automation/publish-status.mjs';

function form() {
  let observer;
  const state = { workspace: 'busy', boardBusy: false, busy: false, element: null };
  const document = {
    documentElement: {},
    defaultView: {
      MutationObserver: class {
        constructor(callback) { this.callback = callback; }
        observe() { observer = this; }
        disconnect() { observer = null; }
      },
    },
    querySelector(selector) {
      if (selector === '#case-label') return state.element;
      if (selector === '[data-workspace-state="empty"]') return state.workspace === 'empty' ? {} : null;
      if (selector.includes('[data-workspace-state="busy"]')) {
        return state.workspace === 'busy' || state.busy || (selector.includes('[data-busy="true"]') && state.boardBusy) ? {} : null;
      }
      throw Error(selector);
    },
  };
  const change = () => observer?.callback();
  return { document, state, change };
}

test('v9 waits for the empty workspace and enabled case label, then types once', async () => {
  const { document, state, change } = form();
  const input = { disabled: true, matches: () => false, value: '' };
  state.element = input;
  let writes = 0;
  const typing = withEnabledControl(document, () => document.querySelector('#case-label'), element => {
    writes++;
    element.value = 'WB08-B07-v9-AUTO';
    return element.value;
  }, { emptyWorkspace: true, timeoutMs: 1000 });
  state.workspace = 'empty';
  change();
  assert.equal(writes, 0);
  state.workspace = 'ready';
  input.disabled = false;
  change();
  assert.equal(writes, 0);
  state.workspace = 'empty';
  change();
  change();
  assert.deepEqual(await typing, { ready: true, value: 'WB08-B07-v9-AUTO' });
  assert.equal(writes, 1);
});

test('v9 checks mounting, busy state and disabled fieldsets again before each action', async () => {
  const { document, state, change } = form();
  state.workspace = 'ready';
  let clicks = 0;
  let inheritedDisabled = true;
  const clicked = withEnabledControl(document, () => state.element, () => ++clicks, { timeoutMs: 1000 });
  state.element = { disabled: false, matches: () => inheritedDisabled };
  change();
  assert.equal(clicks, 0);
  inheritedDisabled = false;
  state.busy = true;
  change();
  assert.equal(clicks, 0);
  state.busy = false;
  state.boardBusy = true;
  change();
  assert.equal(clicks, 0);
  state.boardBusy = false;
  change();
  change();
  assert.deepEqual(await clicked, { ready: true, value: 1 });
});

test('v9 times out without acting on a missing control or clicking after timeout', async () => {
  const { document, state, change } = form();
  let actions = 0;
  const result = await withEnabledControl(document, () => state.element, () => ++actions, { timeoutMs: 5 });
  assert.deepEqual(result, { ready: false });
  state.workspace = 'ready';
  state.element = { disabled: false, matches: () => false };
  change();
  assert.equal(actions, 0);
});

test('v9 reads the success message and alert inside the packaged release workspace', () => {
  const id = '24aab431-0968-4b64-8a3c-3184c64fe82a';
  const workspace = '[data-release-panel] > .release-workspace';
  const refresh = { textContent: '读取发布状态', disabled: false };
  const banner = { textContent: `已发布版本 ${id}。` };
  let alert = null;
  const page = {
    querySelector: selector => selector === workspace + ' > p[role="alert"]' ? alert : null,
    querySelectorAll(selector) {
      if (selector.endsWith('[data-release-tab="publish"] > p')) return [{ textContent: '当前版本：' + id }];
      if (selector.endsWith('[data-release-tab="publish"] button')) return [refresh];
      return selector === workspace + ' > p[role="status"]' ? [banner] : [];
    },
  };
  assert.equal(currentReleaseId(page, null), id);
  assert.equal(currentReleaseId(page, id), null);
  alert = {};
  assert.equal(currentReleaseId(page, null), null);
  alert = null;
  refresh.disabled = true;
  assert.equal(currentReleaseId(page, null), null);
  refresh.disabled = false;
  banner.textContent = '计划已生成。';
  assert.equal(currentReleaseId(page, null), null);
});

const archive = new URL('../../artifacts/WB-08/c01-b07-guest-v9-result-20261126/', import.meta.url);
const bytes = name => readFileSync(new URL(name, archive));
const receipt = name => JSON.parse(bytes(name));
const pin = content => ({ bytes: content.length, sha256: createHash('sha256').update(content).digest('hex') });

test('the corrected driver keeps the existing 15-minute readiness wait across a three-minute busy plan', async () => {
  const source = bytes('automation/ui-driver.mjs').toString();
  const control = source.slice(source.indexOf(' async function control('), source.indexOf(' async function typeValue('));
  const { document, state, change } = form();
  let clicks = 0;
  state.element = { disabled: true, matches: () => false, click: () => ++clicks };
  state.workspace = 'ready';
  const timers = [];
  const renderer = (expression, rpcTimeout) => runInNewContext(expression, {
    document,
    setTimeout(callback, ms) {
      timers.push({ callback, ms });
      assert.ok(rpcTimeout > ms);
      return 1;
    },
    clearTimeout() {},
  });
  const call = runInNewContext(control + "\ncontrol(\"document.querySelector('#case-label')\", 'e.click()', 'UI_PLAN_SETTLE')",
    { renderer, withEnabledControl, q: JSON.stringify });
  assert.equal(timers.length, 1);
  if (timers[0].ms <= 180_001) timers[0].callback();
  state.element.disabled = false;
  change();
  assert.equal(await call, 1);
  assert.equal(clicks, 1);
  assert.equal(timers[0].ms, 900_000);
});

test('v9 archived receipts match both machines and contain no grant, fixture or document body', () => {
  const collection = receipt('collection.json');
  const manifest = receipt('evidence-manifest.json');
  const final = receipt('final-readback.json');
  assert.equal(collection.privacy, 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE');
  assert.equal(manifest.privacy, collection.privacy);
  assert.deepEqual(final.rawReceipts.map(row => row.name), ['result.json', 'stderr.log', 'exit-code.txt']);
  for (const { name, bytes: size, sha256 } of final.rawReceipts) {
    assert.deepEqual(pin(bytes(name)), { bytes: size, sha256 });
  }
  assert.deepEqual(collection.files.map(row => row.name),
    ['result.json', 'stderr.log', 'exit-code.txt', 'ordinary-result.json', 'ui-driver-result.json', 'ui-progress.json']);
  assert.equal(manifest.files.length, collection.files.length);
  for (const { name, bytes: size, sha256, fixtureHits } of collection.files) {
    const content = bytes(name);
    assert.equal(fixtureHits, 0);
    assert.deepEqual(pin(content), { bytes: size, sha256 });
    const item = manifest.files.find(row => row.name === name);
    assert.equal(item.match, true);
    assert.deepEqual(item.guest, pin(content));
    assert.deepEqual(item.host, item.guest);
    assert.doesNotMatch(content.toString(), /"grantId"|"paragraphs"|"material"\s*:|case\.v9\.[a-f0-9]+@example\.test|【合成复核邮箱\d+】/u);
  }
});

test('the one v9 run parsed both inputs once and stopped at the V1 plan before any publication', () => {
  const driver = receipt('ui-driver-result.json');
  assert.deepEqual([driver.status, driver.code], ['UNVERIFIED', 'UI_PLAN_SETTLE']);
  assert.deepEqual(driver.stages, receipt('ui-progress.json').stages);
  assert.deepEqual(driver.stages.map(stage => stage.name), [
    'WAIT_INSPECTOR', 'CREATE_WORKSPACE', 'IMPORT_TWO_FILES', 'REAL_PARSE',
    'RECOGNITION', 'REVIEW_V1', 'PREVIEW_V1', 'UI_DRIVER_STOPPED',
  ]);
  const route = receipt('route-provenance.json');
  assert.equal(route.workspaceCount, 1);
  assert.deepEqual(route.flags, { publishedDirectory: true, v1Signal: false, v2PlanSignal: false });
  const engines = { 'single.txt': ['markitdown', '0.1.7'], 'synthetic-small-scan.pdf': ['mineru', 'paddleocr-3.7.0'] };
  assert.deepEqual(route.records.map(row => row.name).sort(), Object.keys(engines));
  for (const row of route.records) {
    const [engine, version] = engines[row.name];
    assert.equal(row.attempts.length, 1);
    const [attempt] = row.attempts;
    assert.deepEqual([row.status, row.finalEngine, attempt.engine, attempt.engineVersion, attempt.status],
      ['succeeded', engine, engine, version, 'succeeded']);
    assert.ok(attempt.durationMs > 0);
    assert.equal(row.sourceSha256, receipt('ordinary-result.json').fixture.files.find(file => file.name === row.name).sha256);
  }
  const disk = receipt('publication-at-stop.json');
  assert.deepEqual(disk.successors, { exists: true, fileCount: 0, directoryCount: 0 });
  assert.deepEqual(disk.versions, disk.successors);
  assert.deepEqual(disk.signals, { v1: false, v2Plan: false });
  const probe = receipt('result.json');
  assert.deepEqual([probe.status, probe.code, probe.appExit], ['UNVERIFIED', 'OPERATOR_NOT_READY', 'CLOSED']);
  assert.equal(Object.hasOwn(probe, 'evidence'), false);
  assert.equal(bytes('exit-code.txt').toString().trim(), '1');
  assert.equal(receipt('verify-evidence-result.json').code, 'EVIDENCE_SHAPE');
  assert.equal(receipt('evidence-manifest.json').guestB07, 'BACKEND_UNVERIFIED');
});

test('v9 binds one ordinary run to the original ZIP, frozen probe and archived driver', () => {
  const preflight = receipt('preflight.json');
  const ordinary = receipt('ordinary-result.json');
  assert.equal(preflight.root, 'C:\\WB08B07v9');
  assert.equal(preflight.rootExists, false);
  assert.equal(preflight.candidateProcessCount, 0);
  assert.ok(preflight.cFreeBytes > 0);
  assert.deepEqual(preflight.network, [{ Name: 'Ethernet0', Status: 'Disconnected' }]);
  assert.deepEqual([ordinary.account, ordinary.session, ordinary.elevated, ordinary.integrityRid],
    ['DESKTOP-NTBK127\\小李', 1, false, 8192]);
  assert.equal(ordinary.formalStarts, 1);
  assert.equal(ordinary.electronVersion, '44.1.1');
  assert.equal(ordinary.fixture.bom, false);
  assert.equal(ordinary.fixture.importCount, 2);
  assert.equal(ordinary.fixtureValidator.status, 'PASS');
  assert.deepEqual(ordinary.zip, { bytes: 553912983, sha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30' });
  const deployment = receipt('deployment.json');
  const manifest = receipt('evidence-manifest.json');
  assert.equal(manifest.automation.deployedDriver, 'automation/ui-driver.as-run.mjs');
  assert.equal(manifest.automation.deployedReadinessWaitMs, 180_000);
  assert.deepEqual(manifest.postRunCorrection, {
    driver: 'automation/ui-driver.mjs', sha256: pin(bytes('automation/ui-driver.mjs')).sha256,
    readinessWaitMs: 900_000, guestExecutions: 0,
  });
  const assertDeployed = (name, content) => assert.deepEqual(deployment.pins.find(p => p.name === name), { name, ...pin(content) });
  for (const name of ['ui-driver.mjs', 'ui-controls.mjs', 'publish-status.mjs', 'main-inspector.mjs', 'auto.ps1']) {
    const archived = name === 'ui-driver.mjs' ? 'ui-driver.as-run.mjs' : name;
    assertDeployed(name, bytes('automation/' + archived));
  }
  for (const file of ['evidence.mjs', 'renderer.mjs', 'run.mjs']) {
    const name = 'tools/wb08/b07-probe/' + file;
    const git = spawnSync('git', ['show', '94044ba5:' + name]);
    assert.equal(git.status, 0);
    assertDeployed(name, git.stdout);
  }
});

test('v9 protection and cleanup agree with the independent final readback', () => {
  const comparison = receipt('protection-comparison.json');
  const before = receipt('guest-before.json');
  const after = receipt('guest-after.json');
  for (const key of ['host', 'guest', 'namedArchives', 'historicalTasks']) assert.equal(comparison[key], 'MATCH', key);
  assert.deepEqual(bytes('host-before.json'), bytes('host-after.json'));
  assert.deepEqual(bytes('named-archives-before.json'), bytes('named-archives-after.json'));
  const names = receipt('named-archives-after.json').archives;
  assert.deepEqual(names.map(row => row.path), ['C:\\WB08独立验收-R4-20261113', 'C:\\WB08独立验收-20261113', 'C:\\PaddleManual-20261115']);
  assert.ok(names.every(row => row.exists && row.tree.linkCount === 0 && row.tree.fileCount > 0));
  for (const key of ['protection', 'network', 'historicalTasks', ...[2,3,4,5,6,7,8].map(n => 'v' + n + 'Handoff')]) {
    assert.ok(Object.hasOwn(before, key));
    assert.deepEqual(before[key], after[key], key);
  }
  assert.deepEqual([after.protection.cases, after.protection.releases], [49, 7]);
  const final = receipt('final-readback.json');
  assert.deepEqual([final.remaining, final.transportScratch.remaining, receipt('cleanup.json').remaining], [false, false, false]);
  assert.deepEqual([final.candidateProcessCount, final.uiControllerProcessCount, final.candidatePinsVerified], [0, 0, 15]);
  assert.equal(final.preExistingTasks.length, 19);
  assert.ok(final.preExistingTasks.every(task => task.state === 'Ready'));
  assert.deepEqual(final.historicalTaskDefinitions, receipt('task-definitions-before.json').historicalTaskDefinitions);
});

test('v9 verdict agrees with independent verification of the archived candidate result', async () => {
  const result = receipt('result.json');
  const verification = receipt('verify-evidence-result.json');
  const exit = bytes('exit-code.txt').toString().trim();
  assert.match(exit, /^[01]$/u);
  assert.equal(verification.resultSha256, pin(bytes('result.json')).sha256);
  assert.deepEqual([verification.probeStatus, verification.appExit, verification.exitCode], [result.status, result.appExit, Number(exit)]);
  const manifest = receipt('evidence-manifest.json');
  if (verification.status === 'PASS') {
    assert.equal(await verifyEvidence(result.evidence), true);
    assert.equal(verification.verifyEvidence, true);
  } else {
    assert.equal(verification.status, 'FAIL');
    await assert.rejects(verifyEvidence(result.evidence), { message: verification.code });
  }
  const comparison = receipt('protection-comparison.json');
  const accepted = verification.status === 'PASS' && result.status === 'VERIFIED' && result.appExit === 'CLOSED' && exit === '0'
    && manifest.privacy === 'ZERO_FIXTURE_SECRET_BODY_LEAKAGE'
    && ['host', 'guest', 'namedArchives', 'historicalTasks'].every(key => comparison[key] === 'MATCH');
  assert.equal(manifest.guestB07, accepted ? 'VERIFIED' : 'BACKEND_UNVERIFIED');
  if (accepted) {
    const routes = receipt('route-provenance.json');
    assert.equal(routes.workspaceCount, 1);
    assert.deepEqual(routes.flags, { publishedDirectory: true, v1Signal: true, v2PlanSignal: true });
    assert.deepEqual(routes.records.map(row => row.name).sort(), ['single.txt', 'synthetic-small-scan.pdf']);
    for (const row of routes.records) {
      assert.equal(row.status, 'succeeded');
      const version = row.name === 'single.txt' ? '0.1.7' : 'paddleocr-3.7.0';
      assert.ok(row.attempts.some(attempt => attempt.engineVersion === version && attempt.status === 'succeeded'));
    }
  }
});
