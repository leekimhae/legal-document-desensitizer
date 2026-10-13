import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { startTrace } from './bootstrap.mjs';
import { installHostObserver } from './observe-host.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = ['python-core/desensitizer_core/sidecar_worker.py', 'python-core/desensitizer_core/mineru_worker.py', 'python-core/desensitizer_core/stdio_runtime.py', 'out/native/SidecarHost.exe', 'out/native/MineruHost.exe', '便携清单.json'];
const source = 'e51b9c7b851629e024192df327c85ce16019ff7a';
const secret = '客户正文 C:\\客户资料\\秘密.pdf 密码 SID_SECRET';
const frame = value => { const body = Buffer.from(JSON.stringify({protocolVersion: 1, ...value})); const h = Buffer.alloc(4); h.writeUInt32BE(body.length); return Buffer.concat([h, body]); };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'wb08-ocr-trace-'));
  const install = join(root, '安装'), output = join(root, '诊断');
  mkdirSync(join(install, 'out/main'), { recursive: true }); mkdirSync(output);
  const identity = {name: 'fixture', version: '0.1.0', productName: 'fixture app', type: 'module', main: './out/main/index.js'};
  const packageBytes = Buffer.from(JSON.stringify(identity)), entryBytes = Buffer.from('fixture product');
  writeFileSync(join(install, 'package.json'), packageBytes); writeFileSync(join(install, 'out/main/index.js'), entryBytes);
  const entries = paths.map(path => { const bytes = Buffer.from('fixture ' + path); mkdirSync(join(install, path, '..'), {recursive: true}); writeFileSync(join(install, path), bytes); return {path, old: null, next: {bytes: bytes.length, sha256: hash(bytes)}}; });
  const contract = {schemaVersion: 1, purpose: 'WB08InheritedQuietRepair', productSourceCommit: source, baseZipSha256: '70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9', entries, functionalAcceptance: false, distributionAllowed: false, productionReady: false};
  const contractBytes = Buffer.from(JSON.stringify(contract));
  const config = {installRoot: install, packageManifestSha256: hash(packageBytes), entrySha256: hash(entryBytes), productSourceCommit: source, candidateContractSha256: hash(contractBytes)};
  const app = new EventEmitter(); app.getVersion = () => '0.1.0';
  const invoke = (changes = {}) => startTrace({app, config, identity, candidateContractBytes: contractBytes, outputDirectory: output, observe: () => () => {}, importProduct: async () => {}, ...changes});
  t.after(() => { assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep)); rmSync(root, {recursive: true, force: true}); });
  return {root, install, output, config, identity, app, contract, contractBytes, invoke};
}
test('MineruHost exposes safe stage/error/exit/cleanup metadata and suppresses every material field', t => {
  const child = new EventEmitter(); child.pid = 42; child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.stdin = {write() { throw Error('observer wrote stdin'); }}; child.kill = () => { throw Error('observer killed worker'); };
  const calls = [], events = [], module = {spawn(...args) { calls.push(args); return child; }};
  const root = resolve('candidate-fixture'); const dispose = installHostObserver({installRoot: root, spawnModule: module, onEvent: event => events.push(event)}); t.after(dispose);
  const args = [secret], options = {cwd: root, env: {SECRET: secret}};
  assert.equal(module.spawn(resolve(root, 'out/native/MineruHost.exe'), args, options), child);
  assert.equal(calls[0][1], args); assert.equal(calls[0][2], options);
  child.emit('spawn');
  for (const [stage, percent] of [['starting', 0], ['checking', 10], ['loading-model', 40], ['rendering', 50], ['recognizing', 60], ['writing', 90], ['complete', 100]]) child.stdout.emit('data', frame({type: 'progress', stage, percent, text: secret}));
  child.stdout.emit('data', frame({type: 'error', error: {code: 'MODEL_LOAD_FAILED', message: secret}, path: secret}));
  child.stdout.emit('data', frame({type: 'result', result: {text: secret, pageImage: secret}}));
  child.stdout.emit('data', frame({type: 'host', event: 'exited', exitCode: 0, stderrBytes: 0, treeReaped: true, stderr: secret}));
  child.stdout.emit('data', frame({type: 'host', event: 'cleaned', runtimeAclRemoved: true, profileDeleted: true, sid: secret}));
  child.stderr.emit('data', Buffer.from(secret)); child.emit('close', 0, null);
  assert.deepEqual(events.filter(row => row.source === 'worker' && row.event === 'progress').map(row => row.stage), ['starting', 'checking', 'loading-model', 'rendering', 'recognizing', 'writing', 'complete']);
  assert.ok(events.some(row => row.code === 'MODEL_LOAD_FAILED'));
  assert.ok(events.some(row => row.event === 'exited' && row.stderrBytes === 0 && row.treeReaped));
  assert.ok(events.some(row => row.event === 'cleaned' && row.profileDeleted && row.runtimeAclRemoved));
  assert.ok(events.every(row => row.program === 'MineruHost' && row.instanceId === 1));
  assert.ok(!JSON.stringify(events).includes(secret));
  assert.equal(child.stdout.listenerCount('data'), 0);
});
test('unknown MinerU stages are rejected locally and private error codes reduce to fixed unknown', t => {
  const events = [], child = new EventEmitter(); child.stdout = new EventEmitter(); const module = {spawn: () => child};
  const root = resolve('candidate-fixture'); const dispose = installHostObserver({installRoot: root, spawnModule: module, onEvent: event => events.push(event)}); t.after(dispose);
  module.spawn(resolve(root, 'out/native/MineruHost.exe'));
  child.stdout.emit('data', frame({type: 'error', error: {code: 'PRIVATE_ERROR', message: secret}}));
  child.stdout.emit('data', frame({type: 'progress', stage: secret, percent: 0}));
  child.stdout.emit('data', frame({type: 'progress', stage: 'checking', percent: 10}));
  assert.deepEqual(events.map(row => [row.event, row.code]), [['error', 'unknown'], ['frame-invalid', undefined]]);
  assert.ok(!JSON.stringify(events).includes(secret));
});
test('exact candidate bytes are checked before observation/import and bound into safe receipt', async t => {
  const f = fixture(t), order = [], environment = hash(JSON.stringify(process.env));
  const trace = f.invoke({observe: () => {order.push('observe'); return () => {};}, importProduct: async () => order.push('import')});
  await trace.loaded; trace.stop();
  assert.deepEqual(order, ['observe', 'import']); assert.equal(hash(JSON.stringify(process.env)), environment);
  const first = JSON.parse(readFileSync(trace.path, 'utf8').split('\n')[0]);
  assert.equal(first.productSourceCommit, source); assert.equal(first.candidateContractSha256, hash(f.contractBytes));
  assert.equal(first.candidateFilesVerified, 6); assert.equal(first.normalLauncherAcceptance, false); assert.equal(first.functionalAcceptance, false);
});
for (const path of paths) test('changed candidate ' + path + ' refuses import before any observation', t => {
  const f = fixture(t); writeFileSync(join(f.install, path), 'changed'); let touched = false;
  assert.throws(() => f.invoke({observe: () => {touched = true; return () => {};}, importProduct: async () => {touched = true;}}), /TARGET_CANDIDATE/);
  assert.equal(touched, false);
});
test('contract digest/source/path set/status mismatches refuse import', t => {
  const f = fixture(t);
  for (const contract of [{...f.contract, productSourceCommit: '0'.repeat(40)}, {...f.contract, entries: f.contract.entries.slice(1)}, {...f.contract, distributionAllowed: true}, {...f.contract, entries: f.contract.entries.map((row, i) => i === 0 ? {...row, path: '../private'} : row)}]) {
    const bytes = Buffer.from(JSON.stringify(contract));
    assert.throws(() => f.invoke({candidateContractBytes: bytes}), /TARGET_CANDIDATE/);
    assert.throws(() => f.invoke({candidateContractBytes: bytes, config: {...f.config, candidateContractSha256: hash(bytes)}}), /TARGET_CANDIDATE/);
  }
});
test('junction in install-root ancestry refuses product observation/import', t => {
  const f = fixture(t), link = join(f.root, 'parent-junction');
  symlinkSync(f.root, link, 'junction');
  let touched = false;
  assert.throws(() => f.invoke({config: {...f.config, installRoot: join(link, '安装')}, observe: () => {touched = true; return () => {};}, importProduct: async () => {touched = true;}}), /TARGET_CANDIDATE/);
  assert.equal(touched, false);
});
test('junction inside fixed candidate path refuses product observation/import', t => {
  const f = fixture(t), actual = join(f.install, 'out/native'), moved = join(f.root, 'native-target');
  renameSync(actual, moved); symlinkSync(moved, actual, 'junction');
  let touched = false;
  assert.throws(() => f.invoke({observe: () => {touched = true; return () => {};}, importProduct: async () => {touched = true;}}), /TARGET_CANDIDATE/);
  assert.equal(touched, false);
});
