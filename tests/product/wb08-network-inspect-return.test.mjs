import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/app-network-inspect-20261112/returned-01';
const read = file => readFileSync(resolve(root, file));
const json = file => JSON.parse(read(file).toString('utf8'));
const sha = raw => createHash('sha256').update(raw).digest('hex');

test('the returned Inspect archive and report retain their exact original bytes', () => {
  const raw = read(`${folder}/original-return.zip`);
  assert.equal(raw.length, 20580);
  assert.equal(sha(raw), 'aa1ddfb13e994299b166bf354090d223181d0208216e9567da787ad0149f0f38');
  const zip = resolve(root, folder, 'original-return.zip');
  const members = readCentralDirectory(zip).filter(row => !row.name.endsWith('/'));
  assert.equal(members.length, 6);
  for (const row of members) {
    const entry = readEntry(zip, row.name);
    assert.equal(entry.crcAgrees && entry.sizeAgrees, true, row.name);
  }
  assert.equal(read(`${folder}/original-report.json`).length, 127752);
  assert.equal(sha(read(`${folder}/original-report.json`)), 'bd731ffb76edca91c0a56e7ccc0c307f3f95631fd160f9a307f606a2a94c73a6');
  assert.equal(readEntry(zip, 'WB08-App-Network-Inspect/set-target-app-network.ps1').sha256,
    '59a5da5e76d15f1adb2601fd53e314e5f5fdb189b7a0c21b328eef8d5d597529');
});

test('both stores report only the Electron rule and complete filters, without mutation or connectivity proof', () => {
  const report = json(`${folder}/original-report.json`);
  assert.equal(report.status, 'INSPECTED_RULES_ONLY');
  assert.equal(report.inspect.queriesComplete, true);
  assert.equal(report.inspect.completedQueries.length, 11);
  assert.equal(report.inspect.evidence.length, 5);
  assert.ok(report.inspect.evidence.every(row => row.matched));
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.inspect.stores.map(row => row.store).sort(), ['ActiveStore', 'PersistentStore']);
  for (const store of report.inspect.stores) {
    assert.equal(store.rules.length, 1);
    assert.equal(store.programAssociations.length, 1);
    const { rule, filters } = store.rules[0].snapshot;
    assert.equal(rule.Name, 'WB08-APP-NETWORK-20261112-R2-01');
    assert.equal(rule.Action, 'Block');
    assert.equal(rule.Direction, 'Outbound');
    assert.equal(rule.Enabled, 'True');
    assert.equal(rule.Profile, 'Any');
    assert.equal(filters.application[0].Program, report.softwareRoot + '\\runtime\\electron\\electron.exe');
    for (const list of Object.values(filters)) assert.equal(list.length, 1);
    for (const name of ['LocalAddress', 'RemoteAddress']) assert.equal(filters.address[0][name], 'Any');
    for (const name of ['Protocol', 'LocalPort', 'RemotePort']) assert.equal(filters.port[0][name], 'Any');
    assert.equal(filters.service[0].Service, 'Any');
    assert.equal(filters.interface[0].InterfaceAlias, 'Any');
    assert.equal(filters.interfaceType[0].InterfaceType, 'Any');
    assert.equal(filters.security[0].Authentication, 'NotRequired');
  }
  for (const key of ['productExecuted', 'firewallChanged', 'globalProfilesChanged', 'actualConnectivityTested']) assert.equal(report[key], false);
});

test('the user steering pauses network work and starts only bounded synthetic ordinary tests', () => {
  const receipt = json(`${folder}/receipt.json`);
  assert.equal(receipt.status, 'INSPECT_RETURN_ACCEPTED_NETWORK_WORK_PAUSED_ORDINARY_TESTS_READY');
  assert.equal(receipt.networkCondition, 'NETWORK_UNVERIFIED');
  assert.equal(receipt.networkWorkPausedForOrdinaryTests, true);
  assert.equal(receipt.nextNetworkToolRequiredBeforeOrdinaryTests, false);
  assert.equal(receipt.mayStartOrdinaryUiAndSyntheticTxt, true);
  assert.equal(receipt.sevenProgramOfflineVerified, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
  const run = json('artifacts/WB-08/ordinary-ui-investigation-20261112/run-scope.json');
  assert.equal(run.status, 'READY_TARGET_ORDINARY_TEST_NOT_RUN');
  assert.deepEqual(run.budgets, { syntheticTxtParse: 1, ocr: 0, G: 0, full: 0 });
  const input = read('artifacts/WB-08/ordinary-ui-investigation-20261112/input/' + run.input.file);
  assert.equal(sha(input), run.input.sha256);
  assert.match(input.toString('utf8'), /全部名称和数值均为虚构/);
});
