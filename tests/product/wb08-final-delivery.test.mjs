import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const evidence = join(root, 'artifacts/WB-08/final-closeout-20261112');
const read = path => readFileSync(join(root, path), 'utf8');
const json = name => JSON.parse(readFileSync(join(evidence, name)));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('delivered archive has independent exact-entry streaming proof and keeps target gates closed', () => {
  const receipt = json('full-bundle-receipt.json');
  const verified = json('full-bundle-independent-verification.json');
  const ledger = json('bundle-entry-manifest.json');
  assert.equal(verified.status, 'PASS_ARCHIVE_BYTES_ONLY');
  assert.equal(receipt.sha256, verified.sha256);
  assert.equal(receipt.bytes, verified.bytes);
  assert.equal(receipt.files, ledger.length);
  assert.equal(verified.actualEntries, ledger.length);
  assert.equal(verified.verifiedEntries, ledger.length);
  assert.equal(verified.uncompressedBytes, ledger.reduce((sum, row) => sum + row.bytes, 0));
  assert.deepEqual(verified.failures, []);
  assert.equal(receipt.sourceCommit, '5c1108ac230d6e3c8e6edec9a8ff2bd92559b485');
  for (const key of ['actualTargetAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(receipt[key], false);
  const prefix = 'WB08终测-20261112/软件/法律文书脱敏助手-便携版/';
  const software = ledger.filter(row => row.name.startsWith(prefix));
  assert.equal(software.length, 30448);
  assert.equal(software.reduce((sum, row) => sum + row.bytes, 0), 3848758518);
  assert.equal(software.find(row => row.name === prefix + '便携清单.json').sha256, receipt.softwareManifestSha256);
});

test('archive binds the seven declared materials and all reviewed helper members without QA debris', () => {
  const ledger = json('bundle-entry-manifest.json');
  const byName = new Map(ledger.map(row => [row.name, row]));
  const materials = json('materials-manifest.json');
  assert.equal(materials.entries.filter(row => row.role === 'positive').length, 6);
  assert.equal(materials.entries.filter(row => row.role === 'negative').length, 1);
  for (const row of materials.entries) {
    const actual = byName.get('WB08终测-20261112/' + row.path);
    assert.equal(actual?.sha256, row.sha256);
    assert.equal(actual?.bytes, row.bytes);
  }
  for (const kit of json('auxiliary-kit-pins.json').kits) {
    const prefix = `WB08终测-20261112/工具/${kit.directory}/`;
    assert.equal(ledger.filter(row => row.name.startsWith(prefix)).length, kit.members.length);
    for (const row of kit.members) assert.equal(byName.get(prefix + row.path)?.sha256, row.sha256);
  }
  assert.ok(byName.has('WB08终测-20261112/工具/收集结果/01-收集本轮结果.cmd'));
  assert.ok(byName.has('WB08终测-20261112/工具/授权负例/01-启动授权诊断.cmd'));
  assert.doesNotMatch(ledger.map(row => row.name).join('\n'), /\/工具\/(?:授权负例|收集结果)\/(?:reports|results|cli-validation)\//);
});

test('current instructions cancel the basic check and permit no-dependency T without formatting', () => {
  const doc = read('docs/verification/WB08-完整候选复测-20261112.md');
  assert.match(doc, /用户取消空首页\/单TXT基础检查/);
  assert.match(doc, /没有要求全新OS、格式化或从未运行过本软件/);
  assert.match(doc, /T.*不同实体/);
  assert.match(doc, /WB09未冻结/);
  for (const filename of ['docs/项目导航.md', 'README.md', 'docs/产品设计与分阶段任务书.md']) {
    assert.ok(read(filename).includes('WB08-完整候选复测-20261112.md'), filename);
  }
});

test('pre-existing dirty source and evidence remain exactly preserved', () => {
  const pins = JSON.parse(read('artifacts/WB-08/clean-investigation-20261112/entry-protection.json'));
  assert.equal(pins.entries.length, 25);
  for (const pin of pins.entries) {
    const path = join(root, pin.path);
    assert.equal(existsSync(path) ? sha(readFileSync(path)) : null, pin.sha256, pin.path);
  }
});
