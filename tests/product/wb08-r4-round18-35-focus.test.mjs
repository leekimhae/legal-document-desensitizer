import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const root = new URL('../../artifacts/WB-08/r4-round18-20261124-35/payload/runner/', import.meta.url);
const fixture = fileURLToPath(new URL('fixtures/wb08-r4-round18-35-edit-focus.ps1', import.meta.url));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const win = {skip:process.platform !== 'win32'};

function readFocus(mode) {
  const command = '& ([scriptblock]::Create([IO.File]::ReadAllText(' + quote(fixture) + ',[Text.Encoding]::UTF8)))'
    + ' -RunnerRoot ' + quote(fileURLToPath(root)) + ' -Mode ' + quote(mode);
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(command, 'utf16le').toString('base64')], {encoding:'utf8', windowsHide:true, timeout:12_000});
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return JSON.parse(result.stdout);
}

test('Set-R18Edit waits for delayed foreground and UIA focus and pastes once', win, () => {
  const result = readFocus('delayed');
  assert.equal(result.fault, null);
  assert.deepEqual([result.result.field, result.result.value], ['actor-input', 'synthetic-actor']);
  assert.ok(result.foregroundReads >= 2);
  assert.deepEqual([result.foregroundRequests, result.focusRequests, result.clipboardReads, result.clipboardWrites,
    result.keys, result.pasted, result.clipboardRestored], [1, 1, 1, 1, 3, 1, true]);
});

for (const [mode, expected] of [
  ['wrong-window', {editForegroundMatches:false, editFocusMatches:true}],
  ['unfocused', {editForegroundMatches:true, editFocusMatches:false}],
  ['password', {editPassword:true}],
  ['password-drift', {editPassword:true}],
  ['workspace-drift', {editWorkspaceMatches:false}],
  ['main-drift', {editMainMatches:false}],
  ['control-drift', {editControlMatches:false}],
  ['foreground-drift', {editWorkspaceMatches:true, editMainMatches:true, editForegroundMatches:false}],
]) {
  test('Set-R18Edit refuses ' + mode + ' before using the clipboard', win, () => {
    const result = readFocus(mode);
    assert.equal(result.result, null);
    assert.equal(result.fault.code, 'R18_EDIT_NOT_FOCUSED');
    assert.equal(result.fault.phase, 'batch-actor');
    for (const [key, value] of Object.entries(expected)) assert.equal(result.fault.readbackDiagnostics[key], value);
    assert.deepEqual([result.clipboardReads, result.clipboardWrites, result.keys, result.pasted, result.clipboardRestored],
      [0, 0, 0, 0, true]);
    assert.doesNotMatch(JSON.stringify(result.fault), /actor-input|synthetic-actor|private fixture text|bound-case|other-case/u);
    if (mode === 'password') {
      assert.deepEqual([result.foregroundRequests, result.focusRequests], [0, 0]);
    } else {
      assert.deepEqual([result.foregroundRequests, result.focusRequests], [1, 1]);
    }
    if (['wrong-window', 'unfocused', 'foreground-drift'].includes(mode)) {
      assert.ok(result.foregroundReads >= 2);
      assert.ok(result.elapsedMs >= 2_800 && result.elapsedMs < 6_000);
      assert.ok(result.fault.readbackDiagnostics.uiReadAttempts >= 2);
    }
  });
}
