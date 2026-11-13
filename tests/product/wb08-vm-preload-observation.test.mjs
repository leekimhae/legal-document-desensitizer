import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as policy from '../../tools/wb08/vm-full-batch/policy.mjs';

const root = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/preload-qa-investigation/', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), 'utf8'));
const actual = () => {
  const r = read('local-preferences-then-receipt.json');
  return { electronVersion: r.versions.electron, getterAvailable: r.preloadScriptGetterType === 'function',
    preloadScript: r.preloadScript.value, legacyPreferences: r.rawPreferences, getterError: null };
};

test('actual fixed Electron44 candidate preload is valid although last preferences omit its path', () => {
  assert.equal(typeof policy.validateProductionPreloadObservation, 'function');
  const receipt = read('local-preferences-then-receipt.json'), process = read('local-process-then-receipt.json');
  assert.equal(receipt.status, 'LOCAL_EMPTY_WINDOW_PREFERENCES_OBSERVED');
  assert.equal(process.naturalExit, true); assert.equal(process.forcedTermination, false); assert.equal(process.exitCode, 0);
  assert.equal(receipt.fields.preload.type, 'undefined'); assert.equal(receipt.fields.preloadURL.type, 'undefined');
  assert.equal(policy.samePath(receipt.rawPreferences.preload, receipt.expectedPreload), false, 'old production QA guard reproduces false rejection');
  const result = policy.validateProductionPreloadObservation(actual(), receipt.expectedPreload);
  assert.equal(result.filePath, receipt.expectedPreload); assert.equal(result.method, 'Electron44.1.1._getPreloadScript');
});

test('candidate Main/preload physical bytes agree with immutable software-manifest input pins', () => {
  const input = read('candidate-input-pins.json');
  const expected = { 'out/main/index.js': 'ba6936a2a2f98ae362368b1ef4ab89b449e740b0574bc7c0728490350c621731',
    'out/preload/index.js': '55c822e7da9a0f357ba3e120b0cadaae7118036f3ab16f582c33ff86cf6b9161' };
  for (const [name, sha] of Object.entries(expected)) {
    const row = input.rows.find(x => x.path === name);
    const raw = readFileSync(new URL('../../releases/终测软件/法律文书脱敏助手-便携版/' + name, import.meta.url));
    assert.equal(row.sha256, sha); assert.equal(raw.length, row.bytes);
    assert.equal(createHash('sha256').update(raw).digest('hex'), sha);
  }
  assert.equal(input.softwareManifestSha256, policy.SCOPE.softwareManifestSha256);
});

test('missing API, alternate version/path, malformed script and contradictory legacy fields fail closed', () => {
  assert.equal(typeof policy.validateProductionPreloadObservation, 'function');
  const path = read('local-preferences-then-receipt.json').expectedPreload;
  for (const mutate of [x => x.electronVersion = '43.0.0', x => x.getterAvailable = false,
    x => x.getterError = 'failure', x => x.preloadScript = null, x => x.preloadScript.id = 'session-script',
    x => x.preloadScript.type = 'service-worker', x => x.preloadScript.filePath = 'C:\\foreign\\index.js',
    x => x.preloadScript.extra = true, x => x.legacyPreferences.preload = 'C:\\foreign\\index.js']) {
    const value = actual(); mutate(value); assert.throws(() => policy.validateProductionPreloadObservation(value, path));
  }
});

test('actual empty-page preload exposes only the four delivered bridge shapes without invoking IPC', () => {
  assert.equal(typeof policy.validateProductionBridgeShape, 'function');
  const r = read('local-preferences-then-receipt.json');
  assert.equal(r.productMainLoaded, false); assert.equal(r.productRendererLoaded, false); assert.equal(r.productIpcInvoked, false);
  assert.equal(policy.validateProductionBridgeShape(r.bridgeShape), r.bridgeShape);
  for (const change of [x => delete x.caseWorkspace, x => x.caseRedactor.methods.getStatus = 'undefined', x => x.caseActions.keys.push('extra')]) {
    const wrong = structuredClone(r.bridgeShape); change(wrong); assert.throws(() => policy.validateProductionBridgeShape(wrong));
  }
});

test('actual QA entry persists raw preference/getter evidence before asserting the binding', () => {
  const source = readFileSync(new URL('../../tools/wb08/vm-full-batch/main.mjs', import.meta.url), 'utf8');
  const record = source.indexOf('state.renderer =');
  const guard = source.indexOf('validateProductionPreloadObservation(');
  assert.ok(guard > record && record > 0, 'record path/type/missing API before assertion failure');
  assert.doesNotMatch(source, /samePath\(window\.webContents\.getLastWebPreferences\(\)\.preload/u);
});
