import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
const directory = fileURLToPath(new URL('.', import.meta.url));
test('bootstrap handoff contains only bounded diagnostic assets with exact bytes and verified CRC', () => {
  const archive = resolve(directory, '../WB08-bootstrap-probe.zip');
  const files = ['phase.py', 'AppContainerHarness.cs', 'deny-probe.py', 'runtime-manifest.json', 'target.json', 'asset-contract.json', 'runner.ps1', 'run-bootstrap.cmd', 'README.txt'];
  assert.deepEqual(readCentralDirectory(archive).map((entry) => entry.name).sort(), [...files].sort());
  for (const name of files) {
    const entry = readEntry(archive, name);
    assert.equal(entry.crcAgrees, true); assert.equal(entry.sizeAgrees, true);
    assert.deepEqual(entry.data, readFileSync(join(directory, name)), name);
  }
  const receipt = JSON.parse(readFileSync(resolve(directory, '../diagnostics/bootstrap-handoff.json'), 'utf8'));
  assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'), receipt.archive.sha256);
  assert.equal(receipt.targetRunReceived, false);
  for (const flag of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[flag], false);
});
