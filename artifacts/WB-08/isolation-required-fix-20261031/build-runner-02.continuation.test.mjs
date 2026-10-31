import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bytes = name => fs.readFileSync(path.join(here, name));
const sha = value => createHash('sha256').update(value).digest('hex');
const oldTask = 'ISOLATION-ROOT-20261031-01';
const newTask = 'ISOLATION-ROOT-20261031-02';
const oldRunnerSha = 'fb5957131bdf6863be727dd5607b6141b68a828007b1538f36e992645336c4a3';
const oldTestSha = '2b1e31cd4ee4e78c7ecd374b16ffc2657c2084d4b1ebbbd3e854e30fc0e848e8';

test('02 runner differs from the reviewed 01 runner by exactly one task-directory literal', () => {
  const original = bytes('build-runner.mjs');
  const candidate = bytes('build-runner-02.mjs');
  assert.equal(sha(original), oldRunnerSha, 'reviewed original runner changed');
  const text = original.toString('utf8');
  assert.equal(text.split(oldTask).length - 1, 1, 'replacement must have one exact source occurrence');
  assert.deepEqual(candidate, Buffer.from(text.replace(oldTask, newTask)), 'only the fixed task-directory literal may change');
  assert.equal(candidate.length, original.length);
  assert.equal([...candidate].filter((value, index) => value !== original[index]).length, 1);
});

test('02 pre-build destination is fresh and disjoint while the original Node path stays fixed', async () => {
  const original = await import('./build-runner.mjs');
  const candidate = await import('./build-runner-02.mjs');
  assert.equal(candidate.NODE, original.NODE);
  assert.match(candidate.NODE, /\/\.task-work\/RG64-20261024\/dependency-repair-20261031-01\//);
  const before = original.fixedPaths();
  const after = candidate.fixedPaths();
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const key of Object.keys(after)) {
    assert.equal(after[key], before[key].replace(oldTask, newTask), key);
    assert.notEqual(path.win32.resolve(after[key]).toLowerCase(), path.win32.resolve(before[key]).toLowerCase(), key);
  }
  assert.equal(fs.existsSync(after.task), false, '02 task must be absent before the parent-owned build');
  assert.equal(fs.statSync(before.record).isDirectory(), true, '01 record must be retained');
});

test('01 runner, tests, raw failure records and their copied originals remain byte-for-byte preserved', () => {
  assert.equal(sha(bytes('build-runner.mjs')), oldRunnerSha);
  assert.equal(sha(bytes('build-runner.test.mjs')), oldTestSha);
  const preserved = [
    ['actual-plan-01.stdout.log', 14391, 'e1e3e4e461b25c959896a51c791a66f3d94aa7a3bf8d5d287534b0e578fb3efe'],
    ['actual-plan-01.stderr.log', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['actual-build-01.stdout.log', 0, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['actual-build-01.stderr.log', 1079, '2a4ddb7b5f4266df9ba17c03e4c4416254e8c3408861a9b1feb281585adea851'],
    ['build-failure-01/failure.json', 1611, '183fb0fa7775938bce57aea99eb4fbf18bfdaff51d52a6451be987175fa6836d'],
    ['build-failure-01/preflight.json', 16307, '1babc8371189b5d1d0d9c06dadb211224db8322dacdf914ccec2f028d9b60c24'],
    ['build-failure-01/source-before.json', 243060, '8b246189a373bbaa814c5f160cbd18b20ce4db781b0aa9794c08859e777cac24'],
    ['build-failure-01/tools-before.json', 8294, '29ea2cc740b7e6c08daa3a4670ce69a47109e1575ca4bdc055fd3ede35d57f40'],
    ['build-failure-01/copy-manifest.json', 1591, 'fb1b21aed857718b9612e1b2021cacec72f63d609b76f7cb58fa4bce6b710920'],
  ];
  for (const [name, size, rawSha] of preserved) {
    const data = bytes(name);
    assert.equal(data.length, size, name);
    assert.equal(sha(data), rawSha, name);
  }
  const manifest = JSON.parse(bytes('build-failure-01/copy-manifest.json'));
  assert.equal(manifest.compilerReached, false);
  assert.equal(manifest.GCount, 0);
  for (const row of manifest.rows) {
    const raw = fs.readFileSync(row.source);
    assert.equal(raw.length, row.bytes, row.source);
    assert.equal(sha(raw), row.rawSha256, row.source);
    assert.deepEqual(raw, bytes(`build-failure-01/${row.name}`), row.source);
  }
});
