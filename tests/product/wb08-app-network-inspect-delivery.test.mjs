import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/app-network-inspect-20261112';
const read = file => readFileSync(resolve(root, file));
const json = file => JSON.parse(read(file).toString('utf8'));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const prefix = 'WB08-App-Network-Inspect/';

test('the shipped Inspect archive binds all five members to CRC, size, source and trusted plan bytes', () => {
  const receipt = json(`${folder}/delivery-receipt.json`);
  const zip = resolve(root, folder, receipt.package.path);
  const raw = readFileSync(zip);
  assert.equal(raw.length, receipt.package.bytes);
  assert.equal(sha(raw), receipt.package.sha256);
  const names = ['01-只读快照.cmd', 'set-target-app-network.ps1', 'seven-programs.json', '使用说明.txt', 'kit-manifest.json'];
  const entries = readCentralDirectory(zip);
  assert.deepEqual(entries.map(row => row.name).sort(), names.map(name => prefix + name).sort());
  for (const member of entries) {
    const actual = readEntry(zip, member.name);
    assert.equal(actual.crcAgrees && actual.sizeAgrees, true, member.name);
  }
  const core = readEntry(zip, prefix + 'set-target-app-network.ps1');
  assert.equal(core.sha256, receipt.coreSha256);
  assert.deepEqual(core.data.subarray(0, 3), Buffer.from([239, 187, 191]));
  const plan = readEntry(zip, prefix + 'seven-programs.json');
  assert.equal(plan.bytes, 1625);
  assert.equal(plan.sha256, '2dc6f08889e86f90d8bdcc2d412068ea6d627f82118808fd06711947e80ef9f6');
});

test('the sole shipped command selects Inspect and direct script invocation also defaults to Inspect', () => {
  const receipt = json(`${folder}/delivery-receipt.json`);
  const zip = resolve(root, folder, receipt.package.path);
  const command = readEntry(zip, prefix + '01-只读快照.cmd').data;
  assert.deepEqual(Buffer.from(command.toString('ascii'), 'ascii'), command);
  assert.match(command.toString('ascii'), /-Action Inspect\r?\n/);
  assert.doesNotMatch(command.toString('ascii'), /-Action (?:Apply|Restore|Continue)/);
  const source = readEntry(zip, prefix + 'set-target-app-network.ps1').data.toString('utf8');
  assert.match(source.slice(0, 250), /\$Action\s*=\s*'Inspect'/);
  const instructions = readEntry(zip, prefix + '使用说明.txt').data.toString('utf8');
  assert.match(instructions, /INSPECTED_RULES_ONLY/);
  assert.match(instructions, /不启动/);
});

test('Inspect delivery remains pending real snapshots and cannot authorize adoption, restore or product launch', () => {
  const receipt = json(`${folder}/delivery-receipt.json`);
  assert.equal(receipt.status, 'INSPECT_TOOL_READY_TARGET_SNAPSHOT_PENDING');
  assert.equal(receipt.reportedOldCreatedRuleCount, 1);
  assert.equal(receipt.oldCreationBaselineAvailable, false);
  for (const key of ['actualTargetInspectExecuted', 'actualRulesSnapshotReceived', 'actualFirewallChangedByAgent',
    'mayAdoptOrRestoreOldRule', 'mayLaunchProduct', 'actualTrafficDenialVerified']) assert.equal(receipt[key], false, key);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
