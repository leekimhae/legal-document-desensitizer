import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/target-network-20261112/returned-01';
const read = path => readFileSync(resolve(root, path));
const json = path => JSON.parse(read(path).toString('utf8').replace(/^\uFEFF/, ''));
const sha = raw => createHash('sha256').update(raw).digest('hex');

test('network return preserves the exact original report and six successful queries', () => {
  const raw = read(`${folder}/original-report.json`);
  assert.equal(raw.length, 3374);
  assert.equal(sha(raw), 'd5f7575a26818230e8bbd4951a3ef4b6ff5491cc916b8a29e44be1ce4d2c121b');
  const report = json(`${folder}/original-report.json`);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.status, 'OK');
  assert.equal(report.utc, '2026-11-12T07:55:02.7040931Z');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.completedQueries, ['current-process-cim', 'firewall-profiles',
    'active-firewall-rules', 'dedicated-rule-programs', 'active-program-filters',
    'expected-program-rule-associations']);
  assert.deepEqual(report.identity, { name: 'DESKTOP-86A9ATK\\T', isAdministrator: false });
});

test('the snapshot reports enabled profiles and no scoped rules without claiming traffic denial', () => {
  const report = json(`${folder}/original-report.json`);
  assert.deepEqual(report.profiles, ['Domain', 'Private', 'Public'].map(Name => ({
    Name, Enabled: 'True', DefaultOutboundAction: 'Allow', AllowLocalFirewallRules: 'True'
  })));
  assert.deepEqual(report.dedicatedRules, []);
  assert.deepEqual(report.programRules, []);
  for (const key of ['productExecuted', 'firewallChanged', 'independentEnvironmentVerified']) {
    assert.equal(report[key], false, key);
  }
});

test('all seven setup pins come from the previously trusted R2 manifest, with exactly the returned paths', () => {
  const raw = read('artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
  assert.equal(raw.length, 1625);
  assert.equal(sha(raw), '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6');
  const plan = JSON.parse(raw);
  const zip = resolve(root, 'artifacts/WB-08/readonly-r2-audit-20261112/package/WB08-只读版本核对-20261112.zip');
  const manifest = readEntry(zip, 'WB08-ReadOnly-R2-Audit/trusted-r2-manifest.json');
  assert.equal(manifest.sha256, plan.trustedR2ManifestSha256);
  const entries = JSON.parse(manifest.data).entries;
  assert.equal(plan.programs.length, 7);
  for (const program of plan.programs) {
    const trusted = entries.find(row => row.path === program.relativePath);
    assert.ok(trusted, program.relativePath);
    assert.equal(program.bytes, trusted.bytes);
    assert.equal(program.sha256, trusted.sha256);
  }
  const report = json(`${folder}/original-report.json`);
  assert.equal(plan.softwareRoot, report.softwareRoot);
  assert.deepEqual(plan.programs.map(row => win32.join(plan.softwareRoot, row.relativePath)), report.expectedPrograms);
});

test('receipt accepts the completed nonadmin query without requiring another collection or upgrading gates', () => {
  const receipt = json(`${folder}/receipt.json`);
  assert.equal(receipt.status, 'SCOPED_SNAPSHOT_ACCEPTED_SETUP_PENDING');
  assert.equal(receipt.reportedQueriesComplete, true);
  assert.equal(receipt.repeatCollectorRequired, false);
  assert.equal(receipt.collectorReportedAdministrator, false);
  assert.equal(receipt.agentIndependentlyQueriedTarget, false);
  assert.equal(receipt.appBlockRulesReportedPresent, false);
  assert.equal(receipt.actualTrafficDenialVerified, false);
  assert.equal(receipt.actualApplyOrRestoreExecuted, false);
  assert.equal(receipt.provesNoOtherNetworkControls, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
  const initial = json('artifacts/WB-08/target-network-20261112/root-delivery-summary.json');
  assert.equal(initial.actualTargetNetworkQueried, false);
  assert.equal(initial.firewallChanged, false);
});

test('current handoff distinguishes rule setup from ordinary startup and keeps restoration for later', () => {
  const doc = read('docs/verification/WB08-剩余缺口与干净环境调查-20261112.md').toString('utf8');
  assert.match(doc, /网络快照已收/);
  assert.match(doc, /APPLIED_RULES_READBACK/);
  assert.match(doc, /普通T桌面/);
  assert.match(doc, /未打开案件/);
  assert.match(doc, /02-恢复本包规则\.cmd[\s\S]*以后/);
  assert.match(doc, /实际网络拒绝.*未验证/);
});

test('the historical shipped kit remains bound to its archived reviewed core and ship-time pending gates', () => {
  const base = 'artifacts/WB-08/app-network-setup-20261112';
  const receipt = json(`${base}/delivery-receipt.json`);
  assert.equal(receipt.status, 'TOOL_READY_TARGET_APPLY_PENDING');
  assert.equal(receipt.package.bytes, 13031);
  assert.equal(receipt.package.sha256, 'afcac7e4ad2aa428fce72f53ecfc6424b87eaf1362ad4276075dd06ec89a02f3');
  const raw = read(`${base}/${receipt.package.path}`);
  assert.equal(raw.length, receipt.package.bytes);
  assert.equal(sha(raw), receipt.package.sha256);
  const archivedCore = readEntry(resolve(root, base, receipt.package.path), 'WB08-App-Network-Setup/set-target-app-network.ps1');
  assert.equal(receipt.coreSha256, archivedCore.sha256);
  assert.equal(receipt.coreSha256, '344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3');
  assert.equal(receipt.trustedPlanSha256, sha(read(`${base}/trusted-seven-programs.json`)));
  assert.equal(receipt.independentReview.hardlinkP1, 'ADDRESSED');
  assert.equal(receipt.independentReview.remainingBlockers, 0);
  for (const key of ['actualApplyOrRestoreExecuted', 'actualTrafficDenialVerified', 'productModelOcrGFullExecuted']) {
    assert.equal(receipt[key], false, key);
  }
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
