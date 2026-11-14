import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import * as policy from '../../tools/wb08/vm-full-batch/policy.mjs';

test('application identity accepts exactly fixed productName/version and refuses package name or another build', () => {
  assert.equal(typeof policy.validateProductionAppIdentity, 'function');
  const actual = { name: policy.IDENTITY.productName, version: policy.IDENTITY.version };
  assert.equal(policy.validateProductionAppIdentity(actual), actual);
  for (const wrong of [{ ...actual, name: policy.IDENTITY.name }, { ...actual, name: 'foreign' },
    { ...actual, version: '0.1.1' }, { name: actual.name }, { version: actual.version }]) {
    assert.throws(() => policy.validateProductionAppIdentity(wrong), /PRODUCTION_APP_(NAME|VERSION)/u);
  }
});

test('assertion diagnostics preserve actual expected operator and stack frames without losing the first-line code', () => {
  assert.equal(typeof policy.boundedErrorDetails, 'function');
  let error;
  try { assert.equal(policy.IDENTITY.productName, policy.IDENTITY.name, 'PRODUCTION_APP_NAME'); } catch (caught) { error = caught; }
  const details = policy.boundedErrorDetails(error);
  assert.equal(details.name, 'AssertionError'); assert.equal(details.code, 'ERR_ASSERTION');
  assert.equal(details.message, 'PRODUCTION_APP_NAME');
  assert.equal(details.actual, policy.IDENTITY.productName); assert.equal(details.expected, policy.IDENTITY.name);
  assert.equal(details.operator, 'strictEqual'); assert.match(details.stack, /at /u);
  assert.doesNotThrow(() => JSON.stringify(details));
});

test('diagnostics bound scalars and stack frames and omit object bodies and assertion diff blocks', () => {
  assert.equal(typeof policy.boundedErrorDetails, 'function');
  const privateValue = 'SYNTHETIC-MATERIAL-BODY-MUST-NOT-BE-IN-DIAGNOSTICS';
  let error;
  try { assert.deepEqual({ paragraphs: [privateValue] }, {}, 'QA_OBJECT_SHAPE'); } catch (caught) { error = caught; }
  const details = policy.boundedErrorDetails(error);
  assert.equal(details.actual.type, 'object'); assert.equal(details.actual.keys, 1);
  assert.equal(details.expected.type, 'object'); assert.equal(details.expected.keys, 0);
  assert.ok(!JSON.stringify(details).includes(privateValue));
  const huge = policy.boundedErrorDetails({ name: 'X'.repeat(5000), code: 'Y'.repeat(5000), message: 'Z'.repeat(9000),
    actual: 'A'.repeat(9000), expected: 1n, operator: 'O'.repeat(9000), stack: 'opaque diff\n' + ('    at fixture.js:1:1\n').repeat(1000) });
  assert.ok(huge.name.length <= 128 && huge.code.length <= 128 && huge.message.length <= 1000 && huge.actual.length <= 512);
  assert.ok(huge.operator.length <= 128 && huge.stack.length <= 8192); assert.doesNotThrow(() => JSON.stringify(huge));
});

test('QA persists app identity before strict admission and attaches diagnostics in both failure paths', () => {
  const source = readFileSync(new URL('../../tools/wb08/vm-full-batch/main.mjs', import.meta.url), 'utf8');
  const observed = source.indexOf('state.appIdentity ='), guard = source.indexOf('validateProductionAppIdentity(state.appIdentity)');
  assert.ok(observed >= 0 && guard > observed);
  const beforeGuard = source.slice(observed, guard);
  assert.match(beforeGuard, /app\.getName\(\)/u); assert.match(beforeGuard, /app\.getVersion\(\)/u);
  assert.match(beforeGuard, /record\('production-app-identity-observed'/u); assert.match(beforeGuard, /persist\(\)/u);
  assert.doesNotMatch(source, /assert\.equal\(app\.getName\(\), IDENTITY\.name\)/u);
  assert.equal(source.match(/details: boundedErrorDetails\(error\)/gu)?.length, 2);
});

test('active batch observation stays on the current page and explicitly leaves page-return coverage false', async () => {
  const source = readFileSync(new URL('../../tools/wb08/vm-full-batch/main.mjs', import.meta.url), 'utf8');
  const begin = source.indexOf('    async observe(group, initial) {'), end = source.indexOf('    readRoutes, capture:', begin);
  assert.ok(begin >= 0 && end > begin);
  const initial = { batchId: 'fixed-batch', workspaceId: 'fixed-workspace', state: 'running' };
  const terminal = { ...initial, state: 'completed' }, events = [], calls = [], state = {};
  const env = { currentOrigin: null, batchTerminal: policy.batchTerminal, state,
    screenshot: async (...args) => calls.push(['screenshot', ...args]),
    navigate: async () => { throw new Error('QA_NAVIGATION_MUST_NOT_CANCEL_ACTIVE_BATCH'); },
    record: (event, data) => events.push({ event, ...data }), persist: () => calls.push(['persist']),
    observations: [{ response: { parsingBatch: terminal } }],
    waitFor: async fn => fn(), manifest: { deadlines: { positiveBatchMs: 1000 } },
    assertSingleStart: workspaceId => assert.equal(workspaceId, initial.workspaceId) };
  const observe = new Function(...Object.keys(env), 'return ({' + source.slice(begin, end) + '}).observe;')(...Object.values(env));
  assert.equal(await observe('positive', initial), terminal);
  assert.ok(calls.some(row => row[0] === 'screenshot' && row[2] === 'running'));
  const coverage = events.find(row => row.pageReturnCovered === false);
  assert.equal(coverage?.reason, 'NOT_EXERCISED_TO_AVOID_CANCELLING_ACTIVE_BATCH');
  assert.equal(state.pageReturnObservations[0].pageReturnCovered, false);
  assert.equal(state.pageReturnObservations[0].reason, coverage.reason);
  assert.doesNotMatch(source.slice(begin, end), /natural-running-page-return-observed/u);
});

test('fixed Electron startup reads the QA productName and version without loading the product', () => {
  const candidate = resolve('releases/终测软件/法律文书脱敏助手-便携版');
  const portable = JSON.parse(readFileSync(join(candidate, '便携清单.json'), 'utf8'));
  const electronRelative = 'runtime/electron/electron.exe', electron = join(candidate, electronRelative);
  const pin = portable.entries.find(row => row.path === electronRelative);
  assert.ok(pin); assert.equal(policy.sha256(readFileSync(electron)), pin.sha256);
  const parent = resolve('.task-work'); mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'wb08-app-identity-'));
  const receiptPath = join(root, 'identity-receipt.json');
  const pkg = JSON.parse(readFileSync(new URL('../../tools/wb08/vm-full-batch/package.json', import.meta.url), 'utf8'));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...pkg, main: './probe.mjs' }, null, 2));
  for (const name of ['user-data', 'session-data']) mkdirSync(join(root, name));
  writeFileSync(join(root, 'probe.mjs'), `import { app } from 'electron';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
app.setPath('userData', join(root, 'user-data')); app.setPath('sessionData', join(root, 'session-data'));
const result = { schemaVersion: 1, electronVersion: process.versions.electron,
  productMainLoaded: false, productRendererLoaded: false, productIpcInvoked: false, ocrInvoked: false, lifecycle: [] };
app.on('before-quit', () => result.lifecycle.push('before-quit'));
app.on('will-quit', () => result.lifecycle.push('will-quit'));
process.once('exit', code => { result.exitCode = code; result.lifecycle.push('process-exit');
  writeFileSync(join(root, 'identity-receipt.json'), JSON.stringify(result, null, 2) + '\\n', { flag: 'wx' }); });
app.whenReady().then(() => { result.observed = { name: app.getName(), version: app.getVersion() }; app.quit(); });
`, 'utf8');
  const child = spawnSync(electron, [root], { env: policy.cleanLaunchEnvironment(process.env), windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
  writeFileSync(join(root, 'stdout.bin'), child.stdout ?? Buffer.alloc(0));
  writeFileSync(join(root, 'stderr.bin'), child.stderr ?? Buffer.alloc(0));
  writeFileSync(join(root, 'process-result.json'), JSON.stringify({ status: child.status, signal: child.signal, pid: child.pid,
    error: child.error?.message ?? null, executableSha256: pin.sha256, fixtureRoot: root }, null, 2));
  assert.equal(child.error, undefined); assert.equal(child.status, 0, 'metadata-only fixture must exit normally');
  const actual = JSON.parse(readFileSync(receiptPath, 'utf8'));
  assert.equal(actual.electronVersion, policy.SCOPE.electronVersion);
  assert.equal(actual.exitCode, 0); assert.deepEqual(actual.lifecycle, ['before-quit', 'will-quit', 'process-exit']);
  assert.deepEqual(actual.observed, { name: policy.IDENTITY.productName, version: policy.IDENTITY.version });
  assert.notEqual(actual.observed.name, policy.IDENTITY.name, 'the previous QA package-name guard reproduces the mismatch');
  for (const key of ['productMainLoaded', 'productRendererLoaded', 'productIpcInvoked', 'ocrInvoked']) assert.equal(actual[key], false);
});
