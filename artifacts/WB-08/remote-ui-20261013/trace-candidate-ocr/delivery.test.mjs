import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';
import {readCentralDirectory, readEntry} from '../../../../tools/portable/zip-read.mjs';
const directory = fileURLToPath(new URL('.', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const receipt = json(resolve(directory, '../ocr-trace-handoff.json'));
test('eleven-file handoff is source byte-identical with valid ZIP CRC and no tests, logs, payload or dependencies', () => {
  const archive = resolve(directory, '..', receipt.archive.path);
  const names = ['package.json', 'main.mjs', 'bootstrap.mjs', 'observe-host.mjs', 'target.json', 'candidate-contract.json', 'start-trace.ps1', 'start-trace.cmd', 'show-existing.ps1', 'show-existing.cmd', 'README.txt'];
  assert.deepEqual(readCentralDirectory(archive).map(row => row.name).sort(), [...names].sort());
  assert.equal(statSync(archive).size, receipt.archive.bytes); assert.equal(hash(readFileSync(archive)), receipt.archive.sha256);
  for (const name of names) {
    const item = readEntry(archive, name), source = readFileSync(join(directory, name));
    assert.equal(item.crcAgrees, true); assert.equal(item.sizeAgrees, true); assert.deepEqual(item.data, source);
    const bound = receipt.runtimeAssets.find(row => row.path === name);
    assert.equal(bound.bytes, source.length); assert.equal(bound.sha256, hash(source));
  }
  for (const key of ['targetTraceRun', 'localNativeRun', 'localModelRun', 'localGuiRun', 'productCodeChanged', 'productArgumentsChanged', 'originalPackageFilesReplaced', 'normalLauncherAcceptance', 'functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
});
test('six expected candidate files bind to original repair contract and candidate payload; ordinary entry hashes unchanged', () => {
  const contractBytes = readFileSync(join(directory, 'candidate-contract.json'));
  const repair = resolve(directory, '../../inherited-quiet-20261013/repair-bundle');
  assert.deepEqual(contractBytes, readFileSync(join(repair, 'repair-contract.json')));
  const contract = JSON.parse(contractBytes.toString('utf8')), config = json(join(directory, 'target.json'));
  assert.equal(config.productSourceCommit, 'e51b9c7b851629e024192df327c85ce16019ff7a');
  assert.equal(config.candidateContractSha256, hash(contractBytes));
  assert.equal(config.installRoot, 'C:\\Users\\T\\Desktop\\WB08验收\\法律文书脱敏助手-便携版');
  const oldConfig = json(resolve(directory, '../trace-launcher/target.json'));
  assert.equal(config.packageManifestSha256, oldConfig.packageManifestSha256); assert.equal(config.entrySha256, oldConfig.entrySha256);
  assert.equal(contract.entries.length, 6);
  for (const row of contract.entries) { const actual = readFileSync(join(repair, 'payload', row.path)); assert.equal(actual.length, row.next.bytes); assert.equal(hash(actual), row.next.sha256); }
});
test('old sources/archives retained and visible launch/window helper/package identity are unchanged', () => {
  for (const name of ['package.json', 'start-trace.ps1', 'start-trace.cmd', 'show-existing.ps1', 'show-existing.cmd']) assert.deepEqual(readFileSync(join(directory, name)), readFileSync(resolve(directory, '../trace-launcher', name)));
  assert.match(readFileSync(join(directory, 'start-trace.ps1'), 'utf8'), /-WindowStyle Normal/);
  for (const row of receipt.historicalArchives) { const actual = readFileSync(resolve(directory, '..', row.path)); assert.equal(actual.length, row.bytes); assert.equal(hash(actual), row.sha256); }
  const oldV2 = json(resolve(directory, '../diagnostics/trace-handoff-v2.json'));
  assert.equal(receipt.historicalArchives.find(row => row.path === 'WB08-trace-launcher-v2.zip').sha256, oldV2.archive.sha256);
  const oldV1 = json(resolve(directory, '../diagnostics/trace-handoff.json'));
  assert.equal(receipt.historicalArchives.find(row => row.path === 'WB08-trace-launcher.zip').sha256, oldV1.archive.sha256);
});
