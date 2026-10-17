import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const base = resolve('artifacts/WB-08/t-ui-synthetic-inputs-20261017');
const content = join(base, 'package');
const archiveName = 'WB08-T独立合成材料-20261017.zip';
const archiveRoot = 'WB08-T独立合成材料-20261017';
const first = '01-首轮正例-仅这4件';
const later = '02-后续候选-待验证勿混入首轮';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const originals = [
  { name:'synthetic-small-scan.pdf', source:'tests/fixtures/WB-04/synthetic-small-scan.pdf',
    sha256:'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828' },
  { name:'txt-utf8.txt', source:'tests/fixtures/T03.3/txt-utf8.txt',
    sha256:'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff' },
];
const generated = [
  { path:`${first}/UI-真实标题与重复.txt`, text:'# 合成标题\n\n第一段正文。\n\n自然重复段。\n\n自然重复段。\n' },
  { path:`${first}/UI-标题首段同文.txt`, text:'# 同文核对\n\n同文核对\n\n第二段正文。\n' },
  { path:`${later}/UI-清理后空内容.txt`, text:'<!-- WB08 synthetic empty display control -->' },
];
const materialPaths = [...originals.map((item) => `${first}/${item.name}`),
  ...generated.map((item) => item.path)].sort();
const manifest = async () => JSON.parse(await readFile(join(content, 'manifest.json'), 'utf8'));

test('T synthetic input manifest isolates four first-round files from the unverified later candidate', async () => {
  const data = await manifest();
  assert.equal(data.kind, 'wb08-synthetic-inputs-only');
  assert.equal(data.containsRuntimeOrProductFiles, false);
  assert.equal(data.stages.firstRound.fileCount, 4);
  assert.equal(data.stages.laterCandidate.fileCount, 1);
  assert.equal(data.stages.laterCandidate.status, 'NOT_VERIFIED_ON_T');
  assert.deepEqual(data.files.map((item) => item.path).sort(), materialPaths);
  assert.deepEqual((await readdir(join(content, first))).sort(), originals.map((item) => item.name)
    .concat(['UI-真实标题与重复.txt', 'UI-标题首段同文.txt']).sort());
  assert.deepEqual(await readdir(join(content, later)), ['UI-清理后空内容.txt']);
  assert.equal(data.acceptance.tInputRound, 'NOT_RUN');
  for (const flag of ['functionalAcceptance', 'formalAcceptance', 'cleanEnvironmentVerified',
    'distributionAllowed', 'productionReady', 'powerLossTested']) assert.equal(data.acceptance[flag], false, flag);
});

test('existing OCR and UTF8 fixtures retain their pinned raw source bytes in the T input copy', async () => {
  const data = await manifest();
  for (const item of originals) {
    const source = await readFile(item.source), copied = await readFile(join(content, first, item.name));
    assert.equal(sha(source), item.sha256, `${item.source} must retain its original fixture identity`);
    assert.deepEqual(copied, source, item.name);
    const recorded = data.files.find((row) => row.path === `${first}/${item.name}`);
    assert.equal(recorded.source.repositoryPath, item.source);
    assert.equal(recorded.source.sha256, item.sha256);
    assert.equal(recorded.sha256, item.sha256);
    assert.equal(recorded.bytes, copied.length);
  }
});

test('new display controls use exact UTF8 without BOM and preserve every intended repetition', async () => {
  const data = await manifest();
  for (const item of generated) {
    const bytes = await readFile(join(content, item.path));
    assert.deepEqual(bytes, Buffer.from(item.text, 'utf8'), item.path);
    assert.equal(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), false);
    assert.equal(bytes.includes(0x0d), false, 'new controls use LF');
    const recorded = data.files.find((row) => row.path === item.path);
    assert.equal(recorded.sha256, sha(bytes));
    assert.equal(recorded.bytes, bytes.length);
  }
});

test('small T data ZIP has the exact member set and verifies CRC size SHA and every member byte', async () => {
  const archive = join(base, archiveName), listing = readCentralDirectory(archive);
  const relatives = [...materialPaths, 'manifest.json', '说明.txt'].sort();
  assert.deepEqual(listing.map((item) => item.name).sort(), relatives.map((path) => `${archiveRoot}/${path}`).sort());
  assert.equal(new Set(listing.map((item) => item.name)).size, 7);
  assert.ok(listing.every((item) => item.utf8Flag), 'Chinese member names must declare UTF8');
  for (const path of relatives) {
    const member = readEntry(archive, `${archiveRoot}/${path}`), disk = await readFile(join(content, path));
    assert.equal(member.crcAgrees, true, path);
    assert.equal(member.sizeAgrees, true, path);
    assert.equal(member.sha256, sha(disk), path);
    assert.deepEqual(member.data, disk, path);
  }
});

test('external SHA receipt identifies this input ZIP rather than the unchanged full runtime package', async () => {
  const bytes = await readFile(join(base, archiveName));
  assert.ok(bytes.length < 200_000, 'a tiny synthetic data set must not carry the runtime package');
  const line = (await readFile(join(base, 'SHA256.txt'), 'utf8')).trim();
  assert.equal(line, `${sha(bytes)} *${archiveName}`);
  const receipt = JSON.parse(await readFile(join(base, 'verification-receipt.json'), 'utf8'));
  assert.equal(receipt.archiveBytes, bytes.length);
  assert.equal(receipt.archiveSha256, sha(bytes));
  assert.equal(receipt.memberCount, 7);
  assert.equal(receipt.allMembersCrcSizeShaAndBytesMatch, true);
  assert.equal(receipt.scope, 'synthetic-input-package-integrity-only');
  assert.equal(receipt.tExecutionPerformed, false);
});
