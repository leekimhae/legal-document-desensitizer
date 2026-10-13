import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const helper = dirname(fileURLToPath(import.meta.url));
const repo = resolve(helper, '../../../..');
const quote = value => `'${value.replaceAll("'", "''")}'`;

test('complete PS5.1 runner preserves nested native failure without creating a real profile or exposing exception text', {timeout: 60000}, () => {
  const capture = mkdtempSync(join(helper, 'mock-capture-'));
  for (const name of ['asset-contract.json', 'phase.py', 'AppContainerHarness.cs', 'deny-probe.py', 'runtime-manifest.json', 'target.json']) {
    copyFileSync(join(helper, name), join(capture, name));
  }
  const privateText = '固定私密测试占位';
  const source = `
$ErrorActionPreference='Stop'
Microsoft.PowerShell.Utility\\Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
namespace T011 {
  public sealed class SmokeRequest {
    public string ProfileName {get;set;} public string PythonPath {get;set;}
    public string CorePath {get;set;} public string ProbePath {get;set;} public string SentinelPath {get;set;}
  }
  public static class AppContainerHarness {
    public static object Run(SmokeRequest request) {
      throw new InvalidOperationException("${privateText}", new Win32Exception(5,"${privateText}"));
    }
  }
}
'@
$env:WB08_BOOTSTRAP_DIR=${quote(capture)}
function Add-Type {
  param([string]$Path)
  if($Path -cne (Join-Path $env:WB08_BOOTSTRAP_DIR 'AppContainerHarness.cs')) { throw 'UNEXPECTED_ADD_TYPE' }
}
& ([scriptblock]::Create((Get-Content -LiteralPath ${quote(join(helper, 'runner.ps1'))} -Raw -Encoding UTF8))) -TestInstallRoot ${quote(repo)}
`;
  const execution = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
    {encoding: 'utf8', windowsHide: true, timeout: 45000});
  assert.equal(execution.error, undefined);
  assert.equal(execution.status, 1, 'the real runner must retain a nonzero failure exit');
  const reports = readdirSync(capture).filter(name => /^WB08-bootstrap-[a-f0-9]{32}\.json$/.test(name));
  assert.equal(reports.length, 1);
  const report = JSON.parse(readFileSync(join(capture, reports[0]), 'utf8'));
  assert.match(report.runId, /^[a-f0-9]{32}$/);
  assert.equal(report.status, 'incomplete');
  assert.equal(report.failureCode, 'HARNESS_RUN_FAILED');
  assert.equal(report.localSynthetic, true);
  assert.equal(report.phase, null);
  assert.equal(report.harness, null);
  assert.equal(report.cleanupVerified, false);
  assert.equal(report.ownedRootRemoved, false);
  assert.equal(report.copiedFiles.length, 35);
  assert.equal(report.functionalAcceptance, false);
  assert.equal(report.productImported, false);
  assert.equal(report.caseAccessed, false);
  assert.ok(report.failureMetadata.exceptions.some(item => item.kind === 'Win32Exception' && item.nativeErrorCode === 5));
  assert.ok(report.failureMetadata.exceptions.some(item => item.kind === 'InvalidOperationException'));
  assert.doesNotMatch(JSON.stringify(report.failureMetadata), /message|stack|固定私密测试占位/i);
  const intent = JSON.parse(readFileSync(join(capture, `WB08-bootstrap-intent-${report.runId}.json`), 'utf8'));
  assert.equal(intent.runId, report.runId);
  assert.equal(intent.cleanupVerified, false);

  // This exact run used a fake managed class: no native profile or worker existed.
  // Clean only its newly copied runtime after checking ownership and every path.
  const owned = resolve(report.ownedRoot);
  assert.equal(dirname(owned).toLowerCase(), resolve(capture).toLowerCase());
  assert.equal(basename(owned), `owned-run-${report.runId}`);
  const cleanupSource = `
$ErrorActionPreference='Stop'
. ([scriptblock]::Create((Get-Content -LiteralPath ${quote(join(helper, 'runner.ps1'))} -Raw -Encoding UTF8))) -DefinitionsOnly
$root=[IO.Path]::GetFullPath(${quote(owned)})
$parent=[IO.Path]::GetFullPath(${quote(capture)})
if(-not [StringComparer]::OrdinalIgnoreCase.Equals([IO.Path]::GetDirectoryName($root),$parent) -or [IO.Path]::GetFileName($root) -cne ${quote(`owned-run-${report.runId}`)}) {throw 'MOCK_CLEANUP_BOUNDARY'}
Assert-Wb08OwnedTree $root
Remove-Item -LiteralPath $root -Recurse -Force
if(Test-Path -LiteralPath $root){throw 'MOCK_CLEANUP_REMAINS'}
`;
  const cleanup = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(cleanupSource, 'utf16le').toString('base64')],
    {encoding: 'utf8', windowsHide: true, timeout: 15000});
  assert.equal(cleanup.error, undefined);
  assert.equal(cleanup.status, 0, cleanup.stderr);
  assert.equal(existsSync(owned), false);
  writeFileSync(join(capture, 'mock-capture-summary.json'), JSON.stringify({
    schemaVersion: 1, kind: 'mock-capture', localSynthetic: true, runId: report.runId,
    fakeHarness: true, realProfileCreated: false, originalFailureExit: execution.status,
    failureCode: report.failureCode, nativeErrorCode: 5, ownedCopyRemovedByTest: true,
    reportCleanupUnmodified: report.cleanupVerified, functionalAcceptance: false,
  }, null, 2) + '\n');
});
