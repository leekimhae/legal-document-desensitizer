import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_MANIFEST_SHA, BASE_PRODUCT_COMMIT, MAIN_PATHS, PATHS, PURPOSE, SCOPE, readBaseline, remapMainFiles, UNSHIPPED_PERFORMANCE_PATHS } from './build-repair.mjs';

const here = dirname(fileURLToPath(import.meta.url)), bundle = join(here, 'repair-bundle');
const hash = raw => createHash('sha256').update(raw).digest('hex');
const fingerprint = raw => ({ bytes: raw.length, sha256: hash(raw) });
const contract = JSON.parse(readFileSync(join(bundle, 'repair-contract.json'), 'utf8'));
const receipt = JSON.parse(readFileSync(join(here, 'draft-receipt.json'), 'utf8'));
const base = readBaseline();
const payload = new Map(PATHS.map(path => [path, readFileSync(join(bundle, 'payload', path))]));

test('actual draft stays unfinalized with separate Main and retained C3 runtime identities', () => {
  assert.equal(contract.finalized, false); assert.equal(contract.purpose, PURPOSE); assert.equal(contract.verificationScope, SCOPE);
  assert.equal(contract.productSourceCommit, '20b56243bff53b72ff29b73a6261448e18130cbd');
  assert.equal(receipt.mainSource.sourceHead, contract.productSourceCommit);
  assert.equal(receipt.retainedC3Runtime.sourceCommit, BASE_PRODUCT_COMMIT);
  assert.equal(receipt.retainedC3Runtime.baselineManifest.sha256, BASE_MANIFEST_SHA);
  assert.equal(receipt.mainSource.buildExecutionIndependentlyVerified, false);
  assert.equal(receipt.finalized, false); assert.equal(receipt.zipCreated, false);
  for (const value of [contract, receipt]) for (const key of ['functionalAcceptance', 'distributionAllowed', 'productionReady']) assert.equal(value[key], false);
  for (const key of ['actualPackageFlowVerified', 'installerExecuted', 'targetMachineRetested']) assert.equal(receipt[key], false);
});

test('payload contains exactly six regular existing package members and matches every receipt fingerprint', () => {
  const found = [];
  function visit(directory) {
    for (const name of readdirSync(directory)) {
      const file = join(directory, name), stat = lstatSync(file); assert.equal(stat.isSymbolicLink(), false);
      if (stat.isDirectory()) visit(file); else { assert.equal(stat.isFile(), true); found.push(relative(join(bundle, 'payload'), file).replaceAll('\\', '/')); }
    }
  }
  visit(join(bundle, 'payload')); assert.deepEqual(found.sort(), PATHS.toSorted());
  assert.deepEqual(contract.entries.map(row => row.path), PATHS);
  assert.deepEqual(receipt.package.entries, contract.entries);
  for (const row of contract.entries) {
    assert.deepEqual(fingerprint(payload.get(row.path)), row.next, row.path);
    assert.deepEqual(row.old, (({ bytes, sha256 }) => ({ bytes, sha256 }))(base.entries.find(old => old.path === row.path)), row.path);
  }
});

test('actual manifest has a settled byte total and every retained C3 entry is byte-identical', () => {
  const raw = payload.get('便携清单.json'), manifest = JSON.parse(raw);
  assert.equal(manifest.declaredEntries, 30449);
  assert.equal(manifest.declaredEntries, manifest.entries.length + 1);
  assert.equal(manifest.declaredBytes, 3847362547);
  assert.equal(manifest.declaredBytes, raw.length + manifest.entries.reduce((sum, row) => sum + row.bytes, 0));
  assert.deepEqual(manifest.entries.map(row => row.path), base.manifest.entries.map(row => row.path));
  const entries = new Map(manifest.entries.map(row => [row.path, row]));
  for (const row of base.manifest.entries) if (![...MAIN_PATHS, '使用说明.txt'].includes(row.path)) assert.deepEqual(entries.get(row.path), row, row.path);
  for (const [path, bytes] of payload) if (path !== '便携清单.json') assert.deepEqual(fingerprint(bytes), (({ bytes, sha256 }) => ({ bytes, sha256 }))(entries.get(path)), path);
  assert.equal(receipt.package.fixedPointVerified, true);
  assert.equal(receipt.package.declaredBytes, manifest.declaredBytes);
});

test('remapped actual Main closes over C3 filenames with no new external modules', () => {
  const main = new Map(MAIN_PATHS.map(path => [path.slice('out/main/'.length), payload.get(path)]));
  const checked = remapMainFiles({ buildFiles: main, baseFiles: base.baseFiles });
  assert.equal(checked.closureVerified, true); assert.deepEqual(checked.files, new Map(MAIN_PATHS.map(path => [path, payload.get(path)])));
  assert.deepEqual(checked.allowedExternalModules, receipt.mainSource.allowedExternalModules);
  assert.deepEqual(receipt.mainSource.mapping.map(row => row.to), MAIN_PATHS);
  assert.equal(receipt.mainSource.closureVerified, true);
});

test('Python and native remain C3 prerequisites and excluded performance source never becomes a payload member', () => {
  assert.equal(contract.prerequisites.length, 106);
  assert.deepEqual(contract.prerequisites, base.prerequisites);
  assert.deepEqual(receipt.retainedC3Runtime.prerequisites, base.prerequisites);
  assert.deepEqual(receipt.mainSource.excludedPerformance.map(row => row.path), UNSHIPPED_PERFORMANCE_PATHS);
  for (const path of [...UNSHIPPED_PERFORMANCE_PATHS, 'out/native/MineruHost.exe']) {
    assert.equal(payload.has(path), false); assert.ok(contract.prerequisites.some(row => row.path === path));
  }
  assert.ok(receipt.mainSource.excludedPerformance.every(row => row.delivered === false));
  assert.equal(receipt.retainedC3Runtime.noPythonOrNativePayload, true);
});

test('existing import aliases are preserved by updating the entire Main family together', () => {
  const unchanged = ['out/main/index.js', 'out/main/chunks/acceptance-material-DlOrjlWm.js', 'out/main/chunks/acceptance-ocr-Bm_jXmpm.js'];
  for (const path of unchanged) assert.deepEqual(payload.get(path), base.baseFiles.get(path.slice('out/main/'.length)), path);
  assert.notEqual(hash(payload.get(MAIN_PATHS[1])), hash(base.baseFiles.get(MAIN_PATHS[1].slice('out/main/'.length))));
  const readme = payload.get('使用说明.txt').toString();
  assert.match(readme, /现有工作区/); assert.match(readme, /已发布版本/); assert.match(readme, /无需重新解析材料/);
  assert.match(readme, /不包含 OCR 提速或图片遮挡范围调整/);
});
