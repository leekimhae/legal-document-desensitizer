import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'artifacts/WB-08/readonly-r2-audit-20261112';
const zip = resolve(root, folder, 'package/WB08-只读版本核对-20261112.zip');
const prefix = 'WB08-ReadOnly-R2-Audit/';
const sha = data => createHash('sha256').update(data).digest('hex');
const json = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));

test('the actual delivery ZIP and core bytes match the reviewed delivery receipt', () => {
  const receipt = json(`${folder}/delivery-receipt.json`);
  const raw = readFileSync(zip);
  assert.equal(raw.length, receipt.archive.bytes);
  assert.equal(sha(raw), receipt.archive.sha256);
  assert.equal(receipt.pathAliasFinding, 'ADDRESSED_AND_SCOPED_REVIEW_APPROVED');
  const core = readEntry(zip, `${prefix}audit-installed-r2.ps1`).data;
  assert.equal(sha(core), receipt.reviewedCoreSha256);
  assert.deepEqual(core, readFileSync(resolve(root, 'tools/wb08/audit-installed-r2.ps1')));
  assert.equal(receipt.targetDirectoryAudited, false);
  for (const value of Object.values(receipt.gates)) assert.equal(value, false);
});

test('the shipped kit contains only the seven approved members with independent CRC and digests', () => {
  const expected = ['01-run.cmd', 'run-audit.ps1', 'audit-installed-r2.ps1', 'trusted-r2-manifest.json',
    'config.json', '使用说明.txt', 'kit-manifest.json'].sort();
  const entries = readCentralDirectory(zip);
  assert.deepEqual(entries.map(entry => entry.name.slice(prefix.length)).sort(), expected);
  for (const entry of entries) {
    assert.ok(entry.name.startsWith(prefix));
    const member = readEntry(zip, entry.name);
    assert.equal(member.crcAgrees && member.sizeAgrees, true, entry.name);
  }
  const summary = json(`${folder}/package/build-summary.json`);
  for (const pin of summary.verifiedMembers) {
    const member = readEntry(zip, `${prefix}${pin.path}`);
    assert.equal(member.sha256, pin.sha256, pin.path);
    assert.equal(member.bytes, pin.bytes, pin.path);
  }
});

test('the delivery is a fixed-R2 read-only tool for the reported original installation', () => {
  const manifest = readEntry(zip, `${prefix}trusted-r2-manifest.json`);
  assert.equal(manifest.sha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
  assert.equal(manifest.bytes, 7231783);
  const config = JSON.parse(readEntry(zip, `${prefix}config.json`).data);
  assert.equal(config.testFixture, false);
  assert.equal(config.AppRoot, 'C:\\Users\\T\\Desktop\\WB08验收-20261102\\WB08-干净机交接-20261102\\软件\\法律文书脱敏助手-便携版');
  const cmd = readEntry(zip, `${prefix}01-run.cmd`).data.toString('utf8');
  assert.match(cmd, /SystemRoot/);
  assert.match(cmd, /WindowsPowerShell/);
  assert.match(cmd, /DisableDelayedExpansion/i);
  const launcher = readEntry(zip, `${prefix}run-audit.ps1`).data.toString('utf8');
  assert.ok(launcher.includes(manifest.sha256));
});
