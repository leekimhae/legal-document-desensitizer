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

function currentPlanFromArchivedRun() {
  const archive = resolve('artifacts/WB-08/r4-full-candidate-20261113/business-preparation/d889111f-6f89-489c-979c-cc64c73478cc');
  const runBytes = readFileSync(join(archive, 'run-manifest.json')), launchBytes = readFileSync(join(archive, 'launch-manifest.json'));
  const run = JSON.parse(runBytes), guestRoot = 'C:\\Users\\Public\\Documents\\WB08-Acceptance\\tools\\business-r4\\' + run.runId;
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const script = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);
. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(resolve('tools/wb08/vm-full-batch/run-limited-gui.ps1'))})));
$r=[Convert]::FromBase64String('${runBytes.toString('base64')}');$l=[Convert]::FromBase64String('${launchBytes.toString('base64')}');
New-BusinessPlan -RunBytes $r -RunManifestPath ${quote(guestRoot + '\\run-manifest.json')} -RunManifestSha256 '${policy.sha256(runBytes)}' -LaunchBytes $l -LaunchManifestPath ${quote(guestRoot + '\\launch-manifest.json')} -LaunchManifestSha256 '${policy.sha256(launchBytes)}' -ScriptRoot ${quote(guestRoot + '\\tools\\wb08\\vm-full-batch')} | ConvertTo-Json -Depth 20 -Compress`;
  // Pure plan construction only: no worker, scheduler, budget, VM or candidate entry.
  const child = spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(child.status, 0, child.stderr || child.stdout);
  return JSON.parse(child.stdout.trim().replace(/^\uFEFF/u, ''));
}
function probeIdentity(entryMode, plan) {
  const candidate = resolve('releases/终测软件/法律文书脱敏助手-便携版');
  const portable = JSON.parse(readFileSync(join(candidate, '便携清单.json'), 'utf8'));
  const electronRelative = 'runtime/electron/electron.exe', electron = join(candidate, electronRelative);
  const pin = portable.entries.find(row => row.path === electronRelative);
  assert.ok(pin); assert.equal(policy.sha256(readFileSync(electron)), pin.sha256);
  const parent = resolve('.task-work'); mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'wb08-app-identity-' + entryMode + '-'));
  const receiptPath = join(root, 'identity-receipt.json');
  const packageBytes = readFileSync(new URL('../../tools/wb08/vm-full-batch/package.json', import.meta.url));
  writeFileSync(join(root, 'package.json'), packageBytes);
  for (const name of ['user-data', 'session-data']) mkdirSync(join(root, name));
  writeFileSync(join(root, 'main.mjs'), `import { app } from 'electron';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const defaults = { appPath: app.getAppPath(), appData: app.getPath('appData'), userData: app.getPath('userData'), sessionData: app.getPath('sessionData') };
app.setPath('userData', join(root, 'user-data')); app.setPath('sessionData', join(root, 'session-data'));
const result = { schemaVersion: 1, electronVersion: process.versions.electron, argv: process.argv, defaultsBeforeIsolation: defaults,
  productMainLoaded: false, productRendererLoaded: false, productIpcInvoked: false, ocrInvoked: false, lifecycle: [] };
app.on('before-quit', () => result.lifecycle.push('before-quit'));
app.on('will-quit', () => result.lifecycle.push('will-quit'));
process.once('exit', code => { result.exitCode = code; result.lifecycle.push('process-exit');
  writeFileSync(join(root, 'identity-receipt.json'), JSON.stringify(result, null, 2) + '\\n', { flag: 'wx' }); });
app.whenReady().then(() => { result.observed = { name: app.getName(), version: app.getVersion(), appPath: app.getAppPath() }; app.quit(); });
`, 'utf8');
  const entryPath = entryMode === 'file' ? join(root, 'main.mjs') : root;
  const arguments_ = [entryPath, ...plan.arguments.slice(1)];
  const child = spawnSync(electron, arguments_, { cwd: root, env: policy.cleanLaunchEnvironment(process.env), windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
  writeFileSync(join(root, 'stdout.bin'), child.stdout ?? Buffer.alloc(0));
  writeFileSync(join(root, 'stderr.bin'), child.stderr ?? Buffer.alloc(0));
  writeFileSync(join(root, 'process-result.json'), JSON.stringify({ status: child.status, signal: child.signal, pid: child.pid,
    error: child.error?.message ?? null, executableSha256: pin.sha256, packageSha256: policy.sha256(packageBytes),
    entryMode, arguments: arguments_, workingDirectory: root, fixtureRoot: root }, null, 2));
  assert.equal(child.error, undefined); assert.equal(child.status, 0, 'metadata-only fixture must exit normally');
  const actual = JSON.parse(readFileSync(receiptPath, 'utf8'));
  assert.equal(actual.electronVersion, policy.SCOPE.electronVersion);
  assert.equal(actual.exitCode, 0); assert.deepEqual(actual.lifecycle, ['before-quit', 'will-quit', 'process-exit']);
  assert.deepEqual(actual.argv.slice(1), arguments_, 'the fixture preserves the actual Electron entry and QA flags');
  for (const key of ['productMainLoaded', 'productRendererLoaded', 'productIpcInvoked', 'ocrInvoked']) assert.equal(actual[key], false);
  return { root, receiptPath, actual };
}
test('fixed Electron file and package-directory launches have distinct application identities with identical QA metadata', () => {
  const plan = currentPlanFromArchivedRun();
  const file = probeIdentity('file', plan), directory = probeIdentity('package', plan);
  const comparison = { schemaVersion: 1, plan, file, directory, actualProductLoaded: false, vmInvoked: false, ocrInvoked: false };
  writeFileSync(join(directory.root, 'file-versus-package-comparison.json'), JSON.stringify(comparison, null, 2));
  assert.equal(file.actual.observed.name, 'Electron');
  assert.equal(file.actual.observed.version, policy.SCOPE.electronVersion); assert.equal(file.actual.observed.appPath, file.root);
  assert.deepEqual(directory.actual.observed, { name: policy.IDENTITY.productName, version: policy.IDENTITY.version, appPath: directory.root });
  for (const [result, name] of [[file, 'Electron'], [directory, policy.IDENTITY.productName]]) {
    const defaults = result.actual.defaultsBeforeIsolation;
    assert.equal(defaults.appPath, result.root);
    assert.equal(defaults.userData, join(defaults.appData, name)); assert.equal(defaults.sessionData, defaults.userData);
    assert.deepEqual(result.actual.argv.slice(2), plan.arguments.slice(1));
  }
  assert.deepEqual(plan.arguments, [plan.sourceRoot, '--wb08-run-manifest', plan.runManifestPath, '--wb08-run-sha256', plan.runManifestSha256],
    'the actual wrapper plan must use the package-directory entry proven above while preserving all four QA flags');
  assert.throws(() => policy.validateProductionAppIdentity(file.actual.observed), /PRODUCTION_APP_NAME/u);
  assert.equal(policy.validateProductionAppIdentity(directory.actual.observed), directory.actual.observed);
});
