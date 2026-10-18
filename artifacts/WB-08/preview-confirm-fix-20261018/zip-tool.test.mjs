import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildZipPlan, assertArchiveReadback, ZIP_MEMBERS, ARCHIVE_NAME } from './finalize-repair.mjs';

const hash = raw => createHash('sha256').update(raw).digest('hex');
const syntheticFiles = () => new Map(ZIP_MEMBERS.map((name, index) => [name, Buffer.from('synthetic-only-' + index + '-' + name)]));
const readback = files => ({ names: [...files.keys()], entries: [...files].map(([name, raw]) => ({ name, sha256: hash(raw), size: raw.length, crcAgrees: true, sizeAgrees: true })) });

test('the deterministic archive plan contains exactly five helper files plus six existing payloads', () => {
  const files = syntheticFiles(), first = buildZipPlan(files), second = buildZipPlan(new Map([...files].reverse()));
  assert.equal(ARCHIVE_NAME, 'WB08-preview-confirm-repair-20b56243.zip');
  assert.equal(ZIP_MEMBERS.length, 11); assert.equal(ZIP_MEMBERS.filter(name => name.startsWith('payload/')).length, 6);
  assert.deepEqual(first, second); assert.deepEqual(first.map(row => row.name), ZIP_MEMBERS);
  for (const row of first) { assert.equal(row.sha256, hash(files.get(row.name))); assert.equal(row.bytes, files.get(row.name).length); assert.ok(Buffer.isBuffer(row.stored)); }
  assert.ok(ZIP_MEMBERS.every(name => !name.includes('test.mjs') && !name.includes('receipt') && !name.endsWith('.py') && !name.endsWith('.exe')));
});

test('extra, missing and unsafe archive members are refused before compression planning', () => {
  for (const mode of ['extra', 'missing', 'unsafe']) {
    const files = syntheticFiles();
    if (mode === 'extra') files.set('draft-receipt.json', Buffer.from('not shipped'));
    if (mode === 'missing') files.delete('README.txt');
    if (mode === 'unsafe') { files.delete('README.txt'); files.set('../README.txt', Buffer.from('escape')); }
    assert.throws(() => buildZipPlan(files), /ZIP_MEMBER/);
  }
});

test('independent reader results must agree on every member name CRC size and SHA', () => {
  const files = syntheticFiles(), summary = assertArchiveReadback(readback(files), files);
  assert.equal(summary.members, 11); assert.equal(summary.crcSizeShaVerified, true);
  for (const mode of ['extra', 'duplicate', 'crc', 'size', 'bytes', 'sha']) {
    const result = readback(files);
    if (mode === 'extra') result.names.push('extra.txt');
    if (mode === 'duplicate') result.names[1] = result.names[0];
    if (mode === 'crc') result.entries[0].crcAgrees = false;
    if (mode === 'size') result.entries[0].sizeAgrees = false;
    if (mode === 'bytes') result.entries[0].size++;
    if (mode === 'sha') result.entries[0].sha256 = '0'.repeat(64);
    assert.throws(() => assertArchiveReadback(result, files), /ZIP_/);
  }
});
