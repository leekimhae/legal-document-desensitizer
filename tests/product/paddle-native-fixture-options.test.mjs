import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import test, { after } from 'node:test';

const source = readFileSync(resolve('tools/acceptance/run-mineru-native-tree.mjs'), 'utf8');
const loaded = source.includes('export function nativeFixtureOptions')
  ? await import('../../tools/acceptance/run-mineru-native-tree.mjs') : {};
const serviceSource = readFileSync(resolve('tools/acceptance/run-mineru-service.mjs'), 'utf8');
const service = serviceSource.includes('export function paddleServiceOptions')
  ? await import('../../tools/acceptance/run-mineru-service.mjs') : {};
const roots = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'paddle-fixture-options-'));
  roots.push(root);
  const repo = join(root, 'repo'), temporaryBase = join(root, 'temp');
  mkdirSync(repo); mkdirSync(temporaryBase);
  return { repo, temporaryBase, output: join(repo, 'artifacts/WB-08/paddle-replacement-20261115/native-fixture/new-run') };
}
after(() => {
  for (const root of roots) {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  }
});
test('native fixture requires a new evidence destination and an ASCII staging root without starting a model', () => {
  assert.equal(typeof loaded.nativeFixtureOptions, 'function');
  const f = fixture();
  const options = loaded.nativeFixtureOptions(['--out', f.output, '--temp-base', f.temporaryBase], f.repo);
  assert.equal(options.outputRoot, f.output);
  assert.equal(options.temporaryBase, f.temporaryBase);
  assert.equal(existsSync(f.output), false);
  const relativeOptions = loaded.nativeFixtureOptions(['--out',
    'artifacts/WB-08/paddle-replacement-20261115/native-fixture/relative-run', '--temp-base', f.temporaryBase], f.repo);
  assert.equal(relativeOptions.outputRoot,
    join(f.repo, 'artifacts/WB-08/paddle-replacement-20261115/native-fixture/relative-run'));
});
test('native fixture refuses legacy evidence destinations, reused outputs and non-ASCII staging', () => {
  assert.equal(typeof loaded.nativeFixtureOptions, 'function');
  const f = fixture();
  assert.throws(() => loaded.nativeFixtureOptions([], f.repo), /OUTPUT_REQUIRED/);
  assert.throws(() => loaded.nativeFixtureOptions(['--out', join(f.repo, 'artifacts/T04.2')], f.repo), /NEW_PADDLE_EVIDENCE/);
  assert.throws(() => loaded.nativeFixtureOptions(['--out', f.output, '--temp-base', join(f.temporaryBase, '中文')], f.repo), /ASCII/);
  mkdirSync(f.output, { recursive: true });
  assert.throws(() => loaded.nativeFixtureOptions(['--out', f.output, '--temp-base', f.temporaryBase], f.repo), /OUTPUT_EXISTS/);
});
test('initialization acceptance requires an explicit ASCII Paddle installation and fresh evidence', () => {
  assert.equal(typeof service.paddleServiceOptions, 'function');
  const f = fixture();
  const out = join(f.repo, 'artifacts/WB-08/paddle-replacement-20261115/initialization/new-run');
  assert.throws(() => service.paddleServiceOptions([], f.repo), /EXPLICIT_INSTALL_AND_OUTPUT/);
  assert.throws(() => service.paddleServiceOptions(['--install', join(f.repo, '中文'), '--out', out], f.repo), /ASCII/);
  assert.throws(() => service.paddleServiceOptions(['--install', f.repo, '--out', join(f.repo, 'artifacts/T04.2')], f.repo), /NEW_PADDLE_EVIDENCE/);
  assert.throws(() => service.paddleServiceOptions(['--install', f.temporaryBase, '--out', out], f.repo), /SOURCE_TREE/);
  const options = service.paddleServiceOptions(['--install', f.repo, '--out', out], f.repo);
  assert.equal(options.root, f.repo);
  assert.equal(options.artifacts, out);
  assert.equal(existsSync(out), false);
});
