import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const directory = fileURLToPath(new URL('.', import.meta.url));
function invoke(exists) {
  const script = `
    $ErrorActionPreference='Stop'
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    function Test-Path { return $${exists} }
    function Start-Process {
      param($FilePath,$ArgumentList,$WorkingDirectory,$WindowStyle)
      [ordered]@{file=$FilePath;argument=$ArgumentList;directory=$WorkingDirectory;style=$WindowStyle} | ConvertTo-Json -Compress
    }
    & ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_TRACE_DIR 'start-trace.ps1') -Raw -Encoding UTF8)))
  `;
  return spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8', timeout: 15_000,
    env: { ...process.env, WB08_TRACE_DIR: directory, ELECTRON_RUN_AS_NODE: '' },
  });
}

test('operator-facing diagnostic startup requests a visible window with the fixed target and quoted helper directory', () => {
  const result = invoke(true);
  assert.equal(result.status, 0, 'PowerShell launcher must complete');
  const actual = JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
  const installRoot = 'C:\\Users\\T\\Desktop\\WB08验收\\法律文书脱敏助手-便携版';
  assert.equal(actual.style, 'Normal');
  assert.equal(actual.file, join(installRoot, 'runtime', 'electron', 'electron.exe'));
  assert.equal(actual.directory, installRoot);
  assert.equal(actual.argument, '"' + directory.replace(/\\$/, '') + '"');
});

test('missing target executable prevents startup', () => {
  const result = invoke(false);
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout.trim(), '');
});
