import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const helper = dirname(fileURLToPath(import.meta.url));
const repo = resolve(helper, '../../../..');
const quote = value => `'${value.replaceAll("'", "''")}'`;

test('complete PS5.1 runner preserves a partial result and Data native failure without creating a real profile or exposing text', {timeout: 60000}, () => {
  const capture = mkdtempSync(join(helper, 'mock-capture-'));
  for (const name of ['asset-contract.json', 'phase.py', 'AppContainerHarness.cs', 'deny-probe.py', 'runtime-manifest.json', 'target.json']) {
    copyFileSync(join(helper, name), join(capture, name));
  }
  const privateText = '固定私密测试占位';
  const phase = {schemaVersion: 1, purpose: 'WB08Bootstrap', ok: true, phase: 14, error: 'none', errno: null, winerror: null};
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
  [Serializable]
  public sealed class SmokeResult {
    public string ProfileName {get;set;} public int OperationStage {get;set;} public int CleanupStage {get;set;}
    public bool SelfCheckAttempted {get;set;} public bool SelfCheckReturned {get;set;}
    public int SelfCheckExitCode {get;set;} public string SelfCheckJson {get;set;} public string SelfCheckStderr {get;set;}
    public bool DenyProbeAttempted {get;set;} public bool DenyProbeReturned {get;set;}
    public int DenyProbeExitCode {get;set;} public string DenyProbeStderr {get;set;} public bool DenyProbeDenied {get;set;}
    public int CapabilitiesGranted {get;set;} public bool AclRestored {get;set;} public bool ProfileDeleted {get;set;}
  }
  public static class AppContainerHarness {
    public static object Run(SmokeRequest request) {
      var partial = new SmokeResult {
        ProfileName=request.ProfileName, OperationStage=8, CleanupStage=4,
        SelfCheckAttempted=true, SelfCheckReturned=true, SelfCheckExitCode=0,
        SelfCheckJson=${JSON.stringify(JSON.stringify(phase))}, SelfCheckStderr="${privateText}-stderr",
        DenyProbeAttempted=false, DenyProbeReturned=false, DenyProbeExitCode=0,
        DenyProbeStderr="${privateText}-deny-stderr", DenyProbeDenied=false,
        CapabilitiesGranted=0, AclRestored=false, ProfileDeleted=true
      };
      var failure = new InvalidOperationException("${privateText}");
      failure.Data["WB08BootstrapResult"] = partial;
      failure.Data["WB08BootstrapOperationFailure"] = new Win32Exception(5,"${privateText}");
      throw failure;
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
  assert.deepEqual(report.phase, phase);
  assert.equal(report.harness, null);
  assert.deepEqual(report.partialHarness, {
    operationStage: 8, cleanupStage: 4, selfCheckAttempted: true, selfCheckReturned: true,
    denyProbeAttempted: false, denyProbeReturned: false, selfCheckExitCode: 0,
    selfCheckStderrCharacters: `${privateText}-stderr`.length,
    denyProbeExitCode: null, denyProbeStderrCharacters: null, denyProbeDenied: null,
    capabilitiesGranted: 0, aclRestored: false, profileDeleted: true,
  });
  assert.equal(report.partialMetadataFailureCode, null);
  assert.equal(report.phaseMetadataFailureCode, null);
  assert.equal(report.cleanupVerified, false);
  assert.equal(report.ownedRootRemoved, false);
  assert.equal(report.copiedFiles.length, 35);
  assert.equal(report.functionalAcceptance, false);
  assert.equal(report.cleanEnvironmentVerified, false);
  assert.equal(report.distributionAllowed, false);
  assert.equal(report.productionReady, false);
  assert.equal(report.productImported, false);
  assert.equal(report.caseAccessed, false);
  assert.ok(report.operationFailureMetadata.exceptions.some(item => item.kind === 'Win32Exception' && item.nativeErrorCode === 5));
  assert.ok(report.failureMetadata.exceptions.some(item => item.kind === 'InvalidOperationException'));
  assert.doesNotMatch(JSON.stringify(report), /固定私密测试占位|rawstderr|rawstdout|stacktrace/i);
  assert.doesNotMatch(JSON.stringify([report.failureMetadata, report.operationFailureMetadata]), /message|stack/i);
  assert.doesNotMatch(execution.stdout+execution.stderr, /固定私密测试占位/);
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
Assert-Wb08Path $root
$manifest=Get-Content -LiteralPath (Join-Path $parent 'runtime-manifest.json') -Raw -Encoding UTF8|ConvertFrom-Json
if(@($manifest.entries).Count -ne 35){throw 'MOCK_MANIFEST_IDENTITY'}
foreach($entry in $manifest.entries){
 if($entry.path -notmatch '^[A-Za-z0-9_.-]+$' -or $entry.path -in @('.','..')){throw 'MOCK_MANIFEST_IDENTITY'}
 $file=Join-Path $root ('runtime\\python\\'+$entry.path)
 if((Get-Item -LiteralPath $file).Length -ne $entry.bytes -or (Get-Wb08Hash $file) -cne $entry.sha256){throw 'MOCK_COPY_IDENTITY'}
}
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
    failureCode: report.failureCode, nativeErrorCode: 5, phase: report.phase.phase,
    partialHarnessCaptured: true, denyProbeAttempted: false, denyProbeExitCode: null,
    ownedCopyRemovedByTest: true,
    reportCleanupUnmodified: report.cleanupVerified, functionalAcceptance: false,
    distributionAllowed: false, productionReady: false,
  }, null, 2) + '\n');
});
