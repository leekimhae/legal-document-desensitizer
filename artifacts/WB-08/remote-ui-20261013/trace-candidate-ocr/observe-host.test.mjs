import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {resolve} from 'node:path';
import childProcess, {spawn as builtinSpawn} from 'node:child_process';
import {installHostObserver} from './observe-host.mjs';

const root = resolve('observer-fixture');
const executable = resolve(root, 'out/native/SidecarHost.exe');
const jobId = '01234567-89ab-4cde-8fab-0123456789ab';
const secret = '私密正文 C:\\客户资料\\材料.pdf 密码';
const frame = value => {
  const body = Buffer.from(JSON.stringify(value));
  const header = Buffer.alloc(4); header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
};
const message = (type, fields = {}) => ({protocolVersion: 1, type, ...fields});
const assertEvents = (actual, expected, instanceId = 1) =>
  assert.deepEqual(actual, expected.map(event => ({...event, instanceId})));
function fixture(t, logger) {
  const child = new EventEmitter(); child.pid = 123;
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.stdin = {write() { throw Error('observer must not write stdin'); }};
  child.kill = () => { throw Error('observer must not kill'); };
  const calls = [], events = [];
  const original = function(...args) { calls.push({receiver: this, args}); return child; };
  const module = {spawn: original};
  const dispose = installHostObserver({installRoot: root, spawnModule: module,
    onEvent: logger ?? (event => events.push(event))});
  t.after(dispose);
  return {child, module, original, dispose, calls, events};
}

test('preserves argument references, receiver and ChildProcess; dispose restores spawn', t => {
  const f = fixture(t), args = ['秘密参数'], options = {env: {SECRET: secret}, cwd: root};
  const result = f.module.spawn.call(f.module, executable, args, options);
  assert.equal(result, f.child); assert.equal(f.calls[0].receiver, f.module);
  assert.equal(f.calls[0].args[1], args); assert.equal(f.calls[0].args[2], options);
  assert.notEqual(f.module.spawn, f.original);
  f.dispose(); assert.equal(f.module.spawn, f.original);
  assert.equal(f.child.listenerCount('error'), 0); assert.equal(f.child.stdout.listenerCount('data'), 0);
});

test('decodes fragmented and concatenated host/worker frames with only safe fields', t => {
  const f = fixture(t); f.module.spawn(executable);
  const bytes = Buffer.concat([
    frame(message('host', {event: 'prepared', jobId, sid: secret})),
    frame(message('host', {event: 'started', jobId, pid: 456, path: secret})),
    frame(message('error', {jobId, error: {code: 'ISOLATION_REQUIRED', message: secret}, data: secret})),
    frame(message('progress', {stage: 'checking', percent: 50, material: secret})),
    frame(message('result', {result: {text: secret, path: secret}})),
    frame(message('host', {event: 'exited', jobId, exitCode: -1, stderrBytes: 99, treeReaped: true, stderr: secret})),
    frame(message('host', {event: 'cleaned', jobId, runtimeAclRemoved: true, profileDeleted: false, secret})),
    frame(message('host', {event: 'recovered', jobs: 1, paths: secret}))]);
  for (const [start, end] of [[0, 2], [2, 9], [9, 31], [31, bytes.length]])
    f.child.stdout.emit('data', bytes.subarray(start, end));
  assertEvents(f.events, [
    {source: 'host', program: 'SidecarHost', event: 'prepared', jobId},
    {source: 'host', program: 'SidecarHost', event: 'started', jobId, pid: 456},
    {source: 'worker', program: 'SidecarHost', event: 'error', code: 'ISOLATION_REQUIRED'},
    {source: 'worker', program: 'SidecarHost', event: 'progress', stage: 'checking', percent: 50},
    {source: 'host', program: 'SidecarHost', event: 'exited', jobId, exitCode: -1, stderrBytes: 99, treeReaped: true},
    {source: 'host', program: 'SidecarHost', event: 'cleaned', jobId, runtimeAclRemoved: true, profileDeleted: false},
    {source: 'host', program: 'SidecarHost', event: 'recovered', jobs: 1}]);
  assert.ok(!JSON.stringify(f.events).includes(secret));
});

test('records process lifecycle without raw errors, stderr, arguments or paths', t => {
  const f = fixture(t); f.module.spawn(executable, [secret]);
  f.child.emit('spawn'); f.child.stderr.emit('data', Buffer.from(secret));
  f.child.emit('error', Object.assign(Error(secret), {code: 'ENOENT', path: secret}));
  f.child.emit('exit', 2, null); f.child.emit('close', 2, null);
  assertEvents(f.events, [
    {source: 'process', program: 'SidecarHost', event: 'spawn', pid: 123},
    {source: 'process', program: 'SidecarHost', event: 'error', code: 'ENOENT'},
    {source: 'process', program: 'SidecarHost', event: 'exit', exitCode: 2, signal: null},
    {source: 'process', program: 'SidecarHost', event: 'close', exitCode: 2, signal: null}]);
  assert.equal(f.child.stdout.listenerCount('data'), 0);
});

test('process exit and close preserve uint32 Windows NTSTATUS and signed32 values', t => {
  for (const code of [3221225781, 0xffffffff, -1073741515, -0x80000000]) {
    const f = fixture(t); f.module.spawn(executable);
    f.child.emit('exit', code, null); f.child.emit('close', code, null);
    assertEvents(f.events, [
      {source: 'process', program: 'SidecarHost', event: 'exit', exitCode: code, signal: null},
      {source: 'process', program: 'SidecarHost', event: 'close', exitCode: code, signal: null}]);
  }
});

test('unrecognized programs receive no observer listeners, relative cwd resolves fixed host', t => {
  const f = fixture(t); f.module.spawn(resolve(root, 'other/SidecarHost.exe'));
  assert.equal(f.child.listenerCount('spawn'), 0);
  f.module.spawn('out/native/SidecarHost.exe', [], {cwd: root});
  assert.equal(f.child.listenerCount('spawn'), 1);
});

test('PathBroker receives lifecycle observation without any stdout parser', t => {
  const f = fixture(t); f.module.spawn(resolve(root, 'out/native/PathBroker.exe'));
  assert.equal(f.child.stdout.listenerCount('data'), 0);
  f.child.emit('spawn'); f.child.emit('exit', 0, null);
  assert.equal(f.events[0].program, 'PathBroker'); assert.equal(f.events.length, 2);
});

test('invalid JSON, UTF-8, lengths and selected values stop only local parsing', t => {
  const invalid = [Buffer.from([0,0,0,0]), Buffer.from([0,16,0,1]),
    Buffer.from([0,0,0,1,255]), Buffer.from([0,0,0,1,123]), frame([]),
    frame(message('host', {event: 'started', pid: -1})),
    frame(message('host', {event: 'prepared', jobId: secret})),
    frame(message('host', {event: 'exited', exitCode: 0, stderrBytes: -1, treeReaped: true})),
    frame(message('progress', {stage: secret, percent: 0})),
    frame(message('progress', {stage: 'checking', percent: 101}))];
  for (const bytes of invalid) {
    const f = fixture(t); f.module.spawn(executable);
    let delivered = 0; f.child.stdout.on('data', () => delivered++);
    f.child.stdout.emit('data', bytes);
    f.child.stdout.emit('data', frame(message('host', {event: 'prepared'})));
    assertEvents(f.events, [{source: 'observer', program: 'SidecarHost', event: 'frame-invalid'}]);
    assert.equal(delivered, 2); f.dispose();
  }
});

test('incomplete final frame is reported once', t => {
  const f = fixture(t); f.module.spawn(executable);
  f.child.stdout.emit('data', Buffer.from([0,0])); f.child.stdout.emit('end');
  assert.equal(f.events.length, 1); assert.equal(f.events[0].event, 'frame-invalid');
});

test('exact 1MiB body is accepted, following frame remains decodable', t => {
  const f = fixture(t); f.module.spawn(executable);
  const empty = message('result', {result: ''});
  empty.result = 'x'.repeat(1_048_576 - Buffer.byteLength(JSON.stringify(empty)));
  const bytes = frame(empty); assert.equal(bytes.readUInt32BE(0), 1_048_576);
  f.child.stdout.emit('data', Buffer.concat([bytes, frame(message('host', {event: 'prepared'}))]));
  assertEvents(f.events, [{source: 'host', program: 'SidecarHost', event: 'prepared'}]);
});

test('dispose preserves product listeners and cannot end the child', t => {
  const f = fixture(t), productData = () => {}, productExit = () => {};
  f.child.stdout.on('data', productData); f.child.on('exit', productExit);
  f.module.spawn(executable); f.dispose(); f.dispose();
  assert.deepEqual(f.child.stdout.listeners('data'), [productData]);
  assert.deepEqual(f.child.listeners('exit'), [productExit]);
  assert.equal(f.module.spawn(executable), f.child);
});

test('throwing error-code getter is replaced with fixed unknown', t => {
  const f = fixture(t); f.module.spawn(executable);
  const error = {get code() { throw Error(secret); }};
  assert.doesNotThrow(() => f.child.emit('error', error));
  assertEvents(f.events, [{source: 'process', program: 'SidecarHost', event: 'error', code: 'unknown'}]);
});

test('unknown codes become fixed unknown and invalid lifecycle integers are not recorded', t => {
  const f = fixture(t); f.module.spawn(executable);
  f.child.stdout.emit('data', frame(message('host', {event: 'failed', code: 'PRIVATE_CUSTOMER_CODE'})));
  f.child.emit('error', {code: secret, message: secret});
  f.child.emit('exit', Number.MAX_SAFE_INTEGER, secret);
  assert.equal(f.events[0].code, 'unknown'); assert.equal(f.events[1].code, 'unknown');
  assert.deepEqual(f.events[2], {source: 'process', program: 'SidecarHost', event: 'exit', exitCode: null, signal: 'unknown', instanceId: 1});
});

test('logger and listener-installation failures cannot alter successful spawn', t => {
  const f = fixture(t, () => { throw Error(secret); });
  assert.equal(f.module.spawn(executable), f.child);
  assert.doesNotThrow(() => f.child.emit('spawn'));
  assert.doesNotThrow(() => f.child.stdout.emit('data', frame(message('host', {event: 'prepared'}))));
  f.dispose(); f.child.on = () => { throw Error(secret); };
  const dispose = installHostObserver({installRoot: root, spawnModule: f.module, onEvent() { throw Error(secret); }});
  t.after(dispose); assert.equal(f.module.spawn(executable), f.child);
});

test('rejected async logger is consumed without an unhandled rejection', async t => {
  const f = fixture(t, async () => { throw Error('synthetic-logger-failure'); });
  assert.equal(f.module.spawn(executable), f.child); f.child.emit('spawn');
  await new Promise(setImmediate);
});

test('synchronous spawn errors preserve the same error object and safe code', t => {
  const error = Object.assign(Error(secret), {code: 'EACCES'}), events = [];
  const module = {spawn() { throw error; }};
  const dispose = installHostObserver({installRoot: root, spawnModule: module, onEvent: event => events.push(event)});
  t.after(dispose); assert.throws(() => module.spawn(executable, [secret]), value => value === error);
  assertEvents(events, [{source: 'process', program: 'SidecarHost', event: 'error', code: 'EACCES'}]);
});

test('cleaned and recovered retain only validated cleanup scope, including false and zero', t => {
  const f = fixture(t); f.module.spawn(executable);
  f.child.stdout.emit('data', Buffer.concat([
    frame(message('host', {event: 'cleaned', runtimeAclRemoved: false, profileDeleted: true, secret})),
    frame(message('host', {event: 'recovered', jobs: 0, secret}))]));
  assertEvents(f.events, [
    {source: 'host', program: 'SidecarHost', event: 'cleaned', runtimeAclRemoved: false, profileDeleted: true},
    {source: 'host', program: 'SidecarHost', event: 'recovered', jobs: 0}]);
  for (const value of [
    {event: 'cleaned', runtimeAclRemoved: 'true', profileDeleted: true},
    {event: 'cleaned', runtimeAclRemoved: true, profileDeleted: 1},
    {event: 'cleaned', runtimeAclRemoved: true},
    {event: 'recovered', jobs: -1}, {event: 'recovered', jobs: 0.5},
    {event: 'recovered', jobs: Number.MAX_SAFE_INTEGER}, {event: 'recovered'}]) {
    const bad = fixture(t); bad.module.spawn(executable);
    bad.child.stdout.emit('data', frame(message('host', value)));
    assertEvents(bad.events, [{source: 'observer', program: 'SidecarHost', event: 'frame-invalid'}]);
    bad.dispose();
  }
});

test('instance IDs increase only for matched spawns and correlate every child event', t => {
  const children = [], events = [];
  const module = {spawn() { const child = new EventEmitter(); child.pid = 77;
    child.stdout = new EventEmitter(); children.push(child); return child; }};
  const dispose = installHostObserver({installRoot: root, spawnModule: module, onEvent: event => events.push(event)});
  t.after(dispose);
  module.spawn(resolve(root, 'other.exe'));
  const first = module.spawn(executable);
  const broker = module.spawn(resolve(root, 'out/native/PathBroker.exe'));
  const third = module.spawn(executable);
  first.emit('spawn'); broker.emit('spawn');
  third.stdout.emit('data', frame(message('host', {event: 'started', pid: 55})));
  first.stdout.emit('data', frame(message('host', {event: 'prepared'})));
  third.stdout.emit('data', Buffer.from([0,0,0,0])); broker.emit('exit', 0, null);
  assert.deepEqual(events.map(event => event.instanceId), [1,2,3,1,3,2]);
  assert.deepEqual(events.map(event => event.source), ['process','process','host','host','observer','process']);
  assert.equal(children[0].listenerCount('spawn'), 0);
});

test('default module synchronizes builtin ESM spawn and restores it without spawning', t => {
  const original = childProcess.spawn;
  const dispose = installHostObserver({installRoot: root, onEvent() {}}); t.after(dispose);
  assert.notEqual(childProcess.spawn, original); assert.equal(builtinSpawn, childProcess.spawn);
  dispose(); assert.equal(childProcess.spawn, original); assert.equal(builtinSpawn, original);
});
