import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/app-network-continue-20261112/returned-01';
const read = file => readFileSync(resolve(root, file));
const json = file => JSON.parse(read(file).toString('utf8'));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const zip = resolve(root, folder, 'original-return.zip');

test('the failed target return retains all original ZIP bytes and every file passes CRC and size checks', () => {
  const raw = read(`${folder}/original-return.zip`);
  assert.equal(raw.length, 16459);
  assert.equal(sha(raw), 'f1ed826b14ef017f264f48f69ad08840377706b9f12b476a318ef0126bd77ba0');
  const members = readCentralDirectory(zip);
  assert.equal(members.length, 12);
  assert.equal(members.filter(row => !row.name.endsWith('/')).length, 9);
  for (const member of members.filter(row => !row.name.endsWith('/'))) {
    assert.ok(member.name.startsWith('WB08-App-Network-Setup/'));
    assert.ok(!member.name.split('/').includes('..'));
    const entry = readEntry(zip, member.name);
    assert.equal(entry.crcAgrees && entry.sizeAgrees, true, member.name);
  }
  const historical = resolve(root, 'artifacts/WB-08/app-network-setup-20261112/package/WB08-应用专属禁网设置-20261112.zip');
  const returnedHashes = members.filter(row => !row.name.endsWith('/')).map(row => readEntry(zip, row.name).sha256);
  for (const member of readCentralDirectory(historical)) {
    assert.ok(returnedHashes.includes(readEntry(historical, member.name).sha256), member.name);
  }
});

test('the raw report records exactly one created rule while journal and state contain no complete creation baseline', () => {
  const report = json(`${folder}/original-report.json`);
  assert.equal(sha(read(`${folder}/original-report.json`)), '964fef6a9d37b7eebde29af7d43883db7d54f1e4e26562cb4e0113ba9f4165b8');
  assert.equal(report.status, 'ERROR');
  assert.equal(report.action, 'Apply');
  assert.deepEqual(report.attempted, ['WB08-APP-NETWORK-20261112-R2-01']);
  assert.deepEqual(report.created, report.attempted);
  for (const key of ['owned', 'removed', 'afterRules', 'absent']) assert.deepEqual(report[key], []);
  assert.equal(report.firewallChanged, true);
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].stage, 'persistent-created-readback');
  assert.match(report.errors[0].message, /Name/);
  assert.deepEqual(report.identity, { name: 'DESKTOP-86A9ATK\\T', machine: 'DESKTOP-86A9ATK', isAdministrator: true });
  const journal = read(`${folder}/original-journal.jsonl`);
  assert.equal(sha(journal), 'a2d0bd6329ac63bc56cfbe14762fe7bd99b3033a6a1cdcc5a8f08799e6e63552');
  const events = journal.toString('utf8').trim().split('\n').map(row => JSON.parse(row));
  assert.equal(events.length, 1);
  assert.equal(events[0].event, 'APPLY_INTENT');
  assert.equal(events[0].name, report.created[0]);
  assert.equal(sha(read(`${folder}/original-state.json`)), '0a7e01640c8b14f7b40b0644c5d031b2b22457a6a218d409b2e88146a8bbd394');
  assert.ok(readCentralDirectory(zip).every(row => !/created-\d+\.json$/.test(row.name)));
});

test('returned script and scope match the exact historical delivery, without claiming current rule contents', () => {
  assert.equal(sha(read(`${folder}/original-script.ps1`)), '344a76b68a7cef7e6089e0c04511a42b5def14296fb7c26649a046b61dfd98f3');
  const plan = json('artifacts/WB-08/app-network-setup-20261112/trusted-seven-programs.json');
  const report = json(`${folder}/original-report.json`);
  const state = json(`${folder}/original-state.json`);
  assert.equal(report.softwareRoot, plan.softwareRoot);
  assert.deepEqual(report.programs, plan.programs);
  assert.deepEqual(state.scope.programs, plan.programs);
  assert.equal(state.scope.machine, plan.targetMachine);
  assert.equal(state.scope.groupPrefix, plan.groupPrefix);
  const receipt = json(`${folder}/receipt.json`);
  assert.equal(receipt.status, 'FAILED_APPLY_ONE_REPORTED_BASELINE_MISSING_INSPECT_PENDING');
  assert.equal(receipt.reportedCreatedRuleCount, 1);
  assert.equal(receipt.actualCurrentRuleCount, null);
  assert.equal(receipt.creationBaselineAvailable, false);
  assert.equal(receipt.returnedScriptMatchesDelivery, true);
  assert.equal(receipt.oldToolModifiedByAgent, false);
  assert.equal(receipt.repeatApplyOrRestoreAllowed, false);
  assert.equal(receipt.mayLaunchProduct, false);
  assert.equal(receipt.actualTrafficDenialVerified, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});
