import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const directory = fileURLToPath(new URL('.', import.meta.url));
function invoke(body, env = {}) {
  const source = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); . ([scriptblock]::Create((Get-Content -LiteralPath (Join-Path $env:WB08_BOOTSTRAP_DIR 'runner.ps1') -Raw -Encoding UTF8))) -DefinitionsOnly; ${body}`;
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], {
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
    env: { ...process.env, WB08_BOOTSTRAP_DIR: directory, ...env },
  });
  assert.equal(result.status, 0, 'PowerShell helper definitions and fixture must run');
  return JSON.parse(result.stdout.trim());
}
test('phase projection accepts only bounded diagnostic fields and rejects arbitrary data', () => {
  const result = invoke(`
    $good=Convert-Wb08Phase '{"schemaVersion":1,"purpose":"WB08Bootstrap","ok":false,"phase":2,"error":"os","errno":13,"winerror":5}';
    $rejected=@();
    foreach($bad in @('{"schemaVersion":1,"purpose":"WB08Bootstrap","ok":false,"phase":2,"error":"os","errno":13,"winerror":5,"message":"private"}',
    '{"schemaVersion":1,"purpose":"WB08Bootstrap","ok":false,"phase":2,"error":"os","errno":4294967296,"winerror":5}')) {
      try { $null=Convert-Wb08Phase $bad; $rejected+=$false } catch { $rejected+=$true }
    }; [ordered]@{phase=$good.phase;errno=$good.errno;winerror=$good.winerror;rejected=$rejected}|ConvertTo-Json -Compress
  `);
  assert.deepEqual(result, { phase: 2, errno: 13, winerror: 5, rejected: [true, true] });
});
test('runtime clone verifies bytes and cannot escape its new destination or change its source', () => {
  const fixture = mkdtempSync(join(directory, '.runner-test-'));
  writeFileSync(join(fixture, 'source-file'), 'fixed-runtime');
  try {
    const result = invoke(`
      $source=Join-Path $env:WB08_FIXTURE 'source'; New-Item -ItemType Directory -Path $source|Out-Null;
      Copy-Item -LiteralPath (Join-Path $env:WB08_FIXTURE 'source-file') -Destination (Join-Path $source 'python.exe');
      $entries=@([pscustomobject]@{path='python.exe';bytes=13;sha256=Get-Wb08Hash (Join-Path $source 'python.exe')});
      $destination=Join-Path $env:WB08_FIXTURE 'copy';
      $copied=Copy-Wb08Runtime $source $destination $entries;
      $escapeRejected=$false; try { $null=Copy-Wb08Runtime $source (Join-Path $env:WB08_FIXTURE 'bad') @([pscustomobject]@{path='../escaped';bytes=13;sha256=$entries[0].sha256}) } catch { $escapeRejected=$true };
      $hashRejected=$false; try { $null=Copy-Wb08Runtime $source (Join-Path $env:WB08_FIXTURE 'bad-hash') @([pscustomobject]@{path='python.exe';bytes=13;sha256=('0'*64)}) } catch { $hashRejected=$true };
      [ordered]@{copied=@($copied).Count;same=((Get-Wb08Hash (Join-Path $source 'python.exe')) -eq (Get-Wb08Hash (Join-Path $destination 'python.exe')));source=[IO.File]::ReadAllText((Join-Path $source 'python.exe'));escapeRejected=$escapeRejected;hashRejected=$hashRejected}|ConvertTo-Json -Compress
    `, { WB08_FIXTURE: fixture });
    assert.deepEqual(result, { copied: 1, same: true, source: 'fixed-runtime', escapeRejected: true, hashRejected: true });
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});
test('native deny-probe exit 13 is expected refusal rather than a diagnostic failure', () => {
  const result = invoke(`[ordered]@{accepted=Get-Wb08Outcome $true 0 $true 13;unprotected=Get-Wb08Outcome $true 0 $false 0;bootstrapFailed=Get-Wb08Outcome $false 102 $true 13}|ConvertTo-Json -Compress`);
  assert.deepEqual(result, { accepted: 'bootstrap-passed', unprotected: 'phase-failed', bootstrapFailed: 'phase-failed' });
});
test('owned child process with an unavailable path cannot be counted as cleanup success', () => {
  const result = invoke(`
    $rejected=$false; try {$null=Get-Wb08OwnedProcessCount @([pscustomobject]@{ParentProcessId=123;ExecutablePath=$null}) 'C:\\owned\\python.exe' 123} catch {$rejected=$true};
    $unrelated=Get-Wb08OwnedProcessCount @([pscustomobject]@{ParentProcessId=999;ExecutablePath=$null}) 'C:\\owned\\python.exe' 123;
    $owned=Get-Wb08OwnedProcessCount @([pscustomobject]@{ParentProcessId=123;ExecutablePath='C:\\owned\\python.exe'}) 'C:\\owned\\python.exe' 123;
    [ordered]@{rejected=$rejected;unrelated=$unrelated;owned=$owned}|ConvertTo-Json -Compress
  `);
  assert.deepEqual(result, { rejected: true, unrelated: 0, owned: 1 });
});
