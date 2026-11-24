import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const runner = new URL('../../artifacts/WB-08/r4-round18-20261124-36/payload/runner/', import.meta.url);
const fixture = fileURLToPath(new URL('fixtures/wb08-r4-round18-36-readback.ps1', import.meta.url));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const modes = ['preview', 'engine'];
const windows = {skip:process.platform !== 'win32'};
const cache = new Map();

function runFixture(mode) {
  if (cache.has(mode)) return cache.get(mode);
  const command = '& ([scriptblock]::Create([IO.File]::ReadAllText(' + quote(fixture) + ',[Text.Encoding]::UTF8)))'
    + ' -RunnerRoot ' + quote(fileURLToPath(runner)) + ' -Gate ' + quote(mode);
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(command, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:22_000});
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  const rows = new Map(JSON.parse(result.stdout).map(row => [row.scenario, row]));
  cache.set(mode, rows);
  return rows;
}

for (const mode of modes) {
  test(mode + ' retries an incomplete read and requires two fresh successes', windows, () => {
    const records = runFixture(mode);
    for (const scenario of ['find-com', 'com-retry', 'com-rejected', 'area-missing', 'tree-empty',
      'element-gone', 'com-stale', 'stale-row', 'property-com']) {
      const row = records.get(scenario);
      assert.equal(row.fault, null, scenario);
      assert.deepEqual([row.accepted, row.attempts, row.facts.uiReadAttempts, row.facts.uiTransientReads],
        [true, 4, 4, 1], scenario);
    }
  });

  test(mode + ' stops on the first hard fault and emits only safe evidence', windows, () => {
    const records = runFixture(mode);
    const faults = {
      drift:mode === 'preview' ? 'R18_DIFFERENT_PRODUCT_WINDOW' : 'R18_ENGINE_WINDOW_CHANGED',
      'area-ambiguous':'R18_UI_AREA_COUNT',
      ambiguous:mode === 'preview' ? 'R18_UI_CONTROL_COUNT' : 'R18_ENGINE_CONTROL_AMBIGUOUS',
      alert:mode === 'preview' ? 'R18_PREVIEW_PRODUCT_ALERT' : 'R18_ENGINE_PRODUCT_ALERT',
      'alert-stale':mode === 'preview' ? 'R18_PREVIEW_PRODUCT_ALERT' : 'R18_ENGINE_PRODUCT_ALERT',
      'native-prompt':'NATIVE_SECRET_PROMPT_ACTIVE_USER_INPUT_ONLY',
      'com-hard':'R18_UIA_COM_ERROR',
    };
    if (mode === 'engine') Object.assign(faults, {blocked:'R18_ENGINE_PLAN_BLOCKED', 'secret-field':'R18_SECRET_FIELD_UNSUPPORTED'});
    for (const [kind, code] of Object.entries(faults)) {
      const row = records.get(kind);
      assert.equal(row.accepted, false, kind);
      assert.equal(row.fault.code, code, kind);
      const diag = row.fault.readbackDiagnostics;
      assert.deepEqual([row.attempts, diag.uiReadAttempts, diag.uiTransientReads], [3, 3, 1], kind);
      assert.doesNotMatch(JSON.stringify(diag), /private|synthetic|lower|生成安全图片|1234567890abcdef/u);
    }
    if (mode === 'engine') {
      assert.deepEqual(records.get('alert').fault.readbackDiagnostics.engineAlertCodes, ['PUBLICATION_BLOCKED']);
      assert.deepEqual(records.get('alert-stale').fault.readbackDiagnostics.engineAlertCodes, []);
    }
  });

  test(mode + ' exhausts only its read budget when the area stays absent', windows, () => {
    const row = runFixture(mode).get('timeout');
    assert.equal(row.accepted, false);
    assert.equal(row.fault.code, mode === 'preview' ? 'R18_PREVIEW_SETTLE_TIMEOUT' : 'R18_ENGINE_CONTROL_TIMEOUT');
    assert.ok(row.attempts >= 2 && row.attempts <= 5);
    assert.equal(row.fault.readbackDiagnostics.uiReadAttempts, row.attempts);
    assert.equal(row.fault.readbackDiagnostics.uiTransientReads, row.attempts);
  });
}
