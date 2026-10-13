import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const directory = fileURLToPath(new URL('.', import.meta.url));
function run(body) {
  const source = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); . ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_BOOTSTRAP_DIR 'runner.ps1') -Raw -Encoding UTF8))) -DefinitionsOnly; ${body}`;
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000, env: { ...process.env, WB08_BOOTSTRAP_DIR: directory },
  });
  assert.equal(result.status, 0, 'failure metadata projection must run');
  assert.doesNotMatch(result.stdout, /PRIVATE_MESSAGE|PRIVATE_TARGET|PRIVATE_ERROR_ID/);
  return JSON.parse(result.stdout.trim());
}
test('nested Win32 errors preserve only fixed type and numeric metadata', () => {
  const data = run(`
    $native=[ComponentModel.Win32Exception]::new(5,'PRIVATE_MESSAGE');
    $wrapped=[InvalidOperationException]::new('PRIVATE_MESSAGE',$native);
    $record=[Management.Automation.ErrorRecord]::new($wrapped,'PRIVATE_ERROR_ID',[Management.Automation.ErrorCategory]::InvalidOperation,'PRIVATE_TARGET');
    Convert-Wb08Failure $record | ConvertTo-Json -Depth 6 -Compress
  `);
  assert.equal(data.errorIdKind, 'other');
  assert.deepEqual(data.exceptions.map((item) => item.kind), ['InvalidOperationException', 'Win32Exception']);
  assert.equal(data.exceptions[1].nativeErrorCode, 5); assert.equal(data.exceptions[1].parent, 0);
});
test('exception graphs are bounded even when deeply nested', () => {
  const data = run(`
    $sampleException=[IO.IOException]::new('PRIVATE_MESSAGE');
    for($i=0;$i -lt 40;$i++){ $sampleException=[InvalidOperationException]::new('PRIVATE_MESSAGE',$sampleException) };
    $record=[Management.Automation.ErrorRecord]::new($sampleException,'PRIVATE_ERROR_ID',[Management.Automation.ErrorCategory]::InvalidOperation,'PRIVATE_TARGET');
    Convert-Wb08Failure $record | ConvertTo-Json -Depth 6 -Compress
  `);
  assert.ok(data.exceptions.length <= 9); assert.ok(data.exceptions.length > 1);
  assert.ok(data.exceptions.every((item) => Number.isInteger(item.hresult)));
});
