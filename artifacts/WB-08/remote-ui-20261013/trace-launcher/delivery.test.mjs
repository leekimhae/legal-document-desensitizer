import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { readCentralDirectory, readEntry } from '../../../../tools/portable/zip-read.mjs';
const directory = fileURLToPath(new URL('.', import.meta.url));
const archive = resolve(directory, '../WB08-trace-launcher-v2.zip');
test('diagnostic v2 handoff contains only its ten runtime/instruction files with matching source bytes and valid CRC', () => {
  const files = ['package.json', 'main.mjs', 'bootstrap.mjs', 'observe-host.mjs', 'target.json', 'start-trace.ps1', 'start-trace.cmd', 'show-existing.ps1', 'show-existing.cmd', 'README.txt'];
  assert.deepEqual(readCentralDirectory(archive).map((item) => item.name).sort(), [...files].sort());
  for (const file of files) {
    const entry = readEntry(archive, file);
    assert.equal(entry.crcAgrees, true); assert.equal(entry.sizeAgrees, true);
    assert.deepEqual(entry.data, readFileSync(join(directory, file)), file);
  }
  const receipt = JSON.parse(readFileSync(resolve(directory, '../diagnostics/trace-handoff-v2.json'), 'utf8'));
  assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'), receipt.archive.sha256);
  assert.equal(receipt.targetTraceRun, false); assert.equal(receipt.functionalAcceptance, false);
});

test('v1 archive remains byte-bound to its historical handoff and preserves the defective launch evidence', () => {
  const original = resolve(directory, '../WB08-trace-launcher.zip');
  const receipt = JSON.parse(readFileSync(resolve(directory, '../diagnostics/trace-handoff.json'), 'utf8'));
  assert.equal(createHash('sha256').update(readFileSync(original)).digest('hex'), receipt.archive.sha256);
  assert.match(readEntry(original, 'start-trace.ps1').data.toString('utf8'), /-WindowStyle Hidden/);
});
test('external app identity and fixed entry constraints preserve the recorded product identity', () => {
  const identity = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  assert.equal(identity.name, 'legal-document-desensitizer'); assert.equal(identity.version, '0.1.0');
  assert.equal(identity.productName, '法律文书脱敏助手'); assert.equal(identity.type, 'module');
  const config = JSON.parse(readFileSync(join(directory, 'target.json'), 'utf8'));
  assert.equal(config.installRoot, 'C:\\Users\\T\\Desktop\\WB08验收\\法律文书脱敏助手-便携版');
  assert.equal(config.entrySha256, 'b4b40b325563296982a2394636c776cd652e8fe0950b38a23fa51fd48ee478e7');
});
