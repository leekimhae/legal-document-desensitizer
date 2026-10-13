import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const helper = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(helper, 'AppContainerHarness.cs'), 'utf8').replaceAll('\r\n', '\n');
const frozen = readFileSync(join(helper, '../bootstrap-probe-v4/AppContainerHarness.cs'), 'utf8').replaceAll('\r\n', '\n');

function member(text, signature) {
  const start = text.indexOf(signature);
  assert.notEqual(start, -1, `missing member: ${signature}`);
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === '{') depth++;
    if (text[index] === '}' && --depth === 0) return text.slice(start, index + 1);
  }
  throw new Error('member boundary missing');
}

function withoutReceipt(text) {
  let stripped = text.replace(/^[ \t]*\/\/ WB08_RECEIPT_BEGIN ([A-Z_]+)\n[\s\S]*?^[ \t]*\/\/ WB08_RECEIPT_END \1\n/gm, '');
  stripped = stripped.replace(/^[ \t]*result\.(?:OperationStage|CleanupStage) = Bootstrap(?:Operation|Cleanup)Stage\.[A-Za-z]+; \/\/ WB08_RECEIPT\n/gm, '');
  stripped = stripped.replace(/^[ \t]*result\.(?:SelfCheck|DenyProbe)(?:Attempted|Returned) = true; \/\/ WB08_RECEIPT\n/gm, '');
  // Only the wrapper around each unchanged exception constructor is removed.
  stripped = stripped.replace(/throw WithBootstrapReceipt\((new AggregateException\([^\n]+\)), result, operationFailure\);/g, 'throw $1;');
  stripped = stripped.replace(/throw WithBootstrapReceipt\((new InvalidOperationException\("[^"\n]+"\)), result, operationFailure\);/g, 'throw $1;');
  stripped = stripped.replace(/throw WithBootstrapReceipt\((new InvalidOperationException\(\n[\s\S]*?operationFailure\)), result, operationFailure\);/g, 'throw $1;');
  return stripped;
}

let rows;
function syntheticRows() {
  if (rows) return rows;
  const types = source.slice(source.indexOf('public sealed class SmokeRequest'), source.indexOf('internal sealed class AclSnapshot'));
  const run = member(source, 'public static SmokeResult Run(SmokeRequest request)');
  const receipt = source.includes('private static Exception WithBootstrapReceipt(')
    ? member(source, 'private static Exception WithBootstrapReceipt(') : '';
  // Keep the real Run body and result contracts. Only Windows/file boundaries are
  // replaced: these tests create no profile, pipe, ACL grant, directory or process.
  const managed = `
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Security.Principal;
namespace T011 {
${types}
internal sealed class AclLease : IDisposable {
  internal int Index;
  public void Dispose() {
    Synthetic.DisposeCalls++;
    if (Index == 2 && Synthetic.Scenario.StartsWith("cleanupException", StringComparison.Ordinal))
      throw new IOException("PRIVATE_BOUNDARY_TEXT");
  }
  internal bool IsRestored() {
    Synthetic.RestoreChecks++;
    return !(Index == 2 && Synthetic.Scenario == "aclFalse");
  }
}
public static class Synthetic {
  public static string Scenario;
  public static int DisposeCalls, RestoreChecks, LaunchCalls, DeleteCalls, ProfileChecks, GrantCalls;
  public static void Reset(string scenario) {
    Scenario = scenario;
    DisposeCalls = RestoreChecks = LaunchCalls = DeleteCalls = ProfileChecks = GrantCalls = 0;
  }
}
public static class AppContainerHarness {
  static void ValidateRequest(SmokeRequest request) { }
  static SecurityIdentifier CreateUniqueProfile(string name) {
    if (Synthetic.Scenario == "createFailure") throw new InvalidOperationException("PRIVATE_BOUNDARY_TEXT");
    return null;
  }
  static string GetProfileDirectory(SecurityIdentifier sid) { return @"C:\\synthetic"; }
  static AclLease GrantReadExecute(string path, SecurityIdentifier sid) { return new AclLease { Index = Synthetic.GrantCalls++ }; }
  static ProcessResult LaunchAppContainer(string executable, string[] arguments, string cwd, SecurityIdentifier sid) {
    int call = ++Synthetic.LaunchCalls;
    if (call == 1 && (Synthetic.Scenario == "operationMasked" || Synthetic.Scenario == "operationOnly" || Synthetic.Scenario == "cleanupExceptionMasked"))
      throw new Win32Exception(5, "PRIVATE_BOUNDARY_TEXT");
    if (call == 2 && Synthetic.Scenario == "denyMasked") throw new Win32Exception(87, "PRIVATE_BOUNDARY_TEXT");
    return new ProcessResult {
      ExitCode = call == 1 ? 103 : 13,
      Stdout = call == 1 ? "{\\\"schemaVersion\\\":1,\\\"purpose\\\":\\\"WB08Bootstrap\\\",\\\"ok\\\":false,\\\"phase\\\":3,\\\"error\\\":\\\"os\\\",\\\"errno\\\":5,\\\"winerror\\\":5}\\n" : "",
      Stderr = ""
    };
  }
  static void DeleteProfile(string name) { Synthetic.DeleteCalls++; }
  static bool ProfileStillExists(string name) {
    Synthetic.ProfileChecks++;
    return Synthetic.Scenario == "profileFalse" || Synthetic.Scenario == "operationMasked" || Synthetic.Scenario == "denyMasked";
  }
${receipt}
${run}
}
}`;
  const powershell = `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
${managed}
'@
$rows = @()
foreach($scenario in @('aclFalse','profileFalse','operationMasked','operationOnly','cleanupException','denyMasked','success','createFailure','cleanupExceptionMasked')) {
  [T011.Synthetic]::Reset($scenario)
  $request=New-Object T011.SmokeRequest
  $request.ProfileName='T011-00000000000000000000000000000000'
  $request.PythonPath='C:\\synthetic\\python.exe'
  $request.CorePath='C:\\synthetic\\phase.py';$request.ProbePath='C:\\synthetic\\deny.py';$request.SentinelPath='C:\\synthetic\\sentinel.bin'
  $wb08Caught=$null;$result=$null;$operation=$null;$returned=$false
  try { $result=[T011.AppContainerHarness]::Run($request);$returned=$true }
  catch {
    $wb08Caught=$_.Exception.InnerException
    $result=$wb08Caught.Data['WB08BootstrapResult']
    $operation=$wb08Caught.Data['WB08BootstrapOperationFailure']
  }
  $selfExit=$null;$denyExit=$null;$phase=$null;$operationKind=$null;$native=$null;$errorKind=$null;$messagePreserved=$null
  if($result.SelfCheckReturned) { $selfExit=[int]$result.SelfCheckExitCode;$phase=$result.SelfCheckJson | ConvertFrom-Json }
  if($result.DenyProbeReturned) { $denyExit=[int]$result.DenyProbeExitCode }
  if($operation) { $operationKind=$operation.GetType().Name;if($operation -is [ComponentModel.Win32Exception]) { $native=[int]$operation.NativeErrorCode } }
  if($wb08Caught) {
    $errorKind=$wb08Caught.GetType().Name
    $expectedMessage=if($scenario -like 'cleanupException*') {'AppContainer cleanup verification failed.'} elseif($scenario -in @('operationOnly','createFailure')) {'AppContainer verification failed: PRIVATE_BOUNDARY_TEXT'} else {'AppContainer cleanup did not restore every boundary.'}
    $messagePreserved=([StringComparer]::Ordinal.Equals($wb08Caught.Message,$expectedMessage))
  }
  $rows += [ordered]@{
    scenario=$scenario; returned=$returned; receiptPresent=($null -ne $result);
    receiptDataPresent=($null -ne $wb08Caught -and $wb08Caught.Data.Contains('WB08BootstrapResult') -and $wb08Caught.Data.Contains('WB08BootstrapOperationFailure'));
    errorKind=$errorKind;messagePreserved=$messagePreserved;innerPresent=($null -ne $wb08Caught -and $null -ne $wb08Caught.InnerException);
    selfAttempted=$result.SelfCheckAttempted;selfReturned=$result.SelfCheckReturned;denyAttempted=$result.DenyProbeAttempted;denyReturned=$result.DenyProbeReturned;
    operationStage=if($result){[int]$result.OperationStage}else{$null};cleanupStage=if($result){[int]$result.CleanupStage}else{$null};
    aclRestored=$result.AclRestored;profileDeleted=$result.ProfileDeleted;capabilities=$result.CapabilitiesGranted;
    selfExit=$selfExit;denyExit=$denyExit;phase=$phase;operationKind=$operationKind;nativeErrorCode=$native;
    originalOperationIsInner=($null -ne $wb08Caught -and $null -ne $operation -and [object]::ReferenceEquals($wb08Caught.InnerException,$operation));
    disposeCalls=[T011.Synthetic]::DisposeCalls;restoreChecks=[T011.Synthetic]::RestoreChecks;launchCalls=[T011.Synthetic]::LaunchCalls;deleteCalls=[T011.Synthetic]::DeleteCalls;profileChecks=[T011.Synthetic]::ProfileChecks
  }
}
$rows | ConvertTo-Json -Depth 6 -Compress
`;
  const execution = spawnSync(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '& ([scriptblock]::Create([Console]::In.ReadToEnd()))'],
    {input: powershell, encoding: 'utf8', windowsHide: true, timeout: 45000});
  assert.equal(execution.error, undefined);
  assert.equal(execution.status, 0, execution.stderr);
  assert.doesNotMatch(execution.stdout, /PRIVATE_BOUNDARY_TEXT|"message"|"stack"/i);
  rows = Object.fromEntries(JSON.parse(execution.stdout.replace(/^\uFEFF/, '').trim()).map(row => [row.scenario, row]));
  return rows;
}

test('removing receipt instrumentation restores every frozen v4 sandbox operation', () => {
  assert.equal(withoutReceipt(source), frozen);
});

test('the real Run cleanup boolean failure retains completed phase and child results', {timeout: 60000}, () => {
  const row = syntheticRows().aclFalse;
  assert.equal(row.receiptDataPresent, true, JSON.stringify(row));
  assert.equal(row.returned, false);
  assert.equal(row.errorKind, 'InvalidOperationException');
  assert.equal(row.messagePreserved, true);
  assert.equal(row.innerPresent, false);
  assert.equal(row.selfAttempted, true);assert.equal(row.selfReturned, true);
  assert.equal(row.denyAttempted, true);assert.equal(row.denyReturned, true);
  assert.equal(row.selfExit, 103);assert.equal(row.denyExit, 13);
  assert.deepEqual(row.phase, {schemaVersion: 1, purpose: 'WB08Bootstrap', ok: false, phase: 3, error: 'os', errno: 5, winerror: 5});
  assert.equal(row.operationStage, 8);assert.equal(row.cleanupStage, 4);
  assert.equal(row.aclRestored, false);assert.equal(row.profileDeleted, true);
  assert.equal(row.operationKind, null);
});

test('the real Run preserves the original IsRestored short circuit after a mismatch', () => {
  const row = syntheticRows().aclFalse;
  assert.equal(row.disposeCalls, 3);
  assert.equal(row.restoreChecks, 1);
  assert.equal(row.deleteCalls, 1);assert.equal(row.profileChecks, 1);
});

test('profile cleanup failure is distinguishable from ACL cleanup failure', () => {
  const row = syntheticRows().profileFalse;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.aclRestored, true);assert.equal(row.profileDeleted, false);
  assert.equal(row.restoreChecks, 3);
});

test('an execution failure hidden by cleanup retains numeric cause and no default success exit', () => {
  const row = syntheticRows().operationMasked;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.errorKind, 'InvalidOperationException');assert.equal(row.messagePreserved, true);
  assert.equal(row.innerPresent, false);
  assert.equal(row.operationKind, 'Win32Exception');assert.equal(row.nativeErrorCode, 5);
  assert.equal(row.operationStage, 6);assert.equal(row.cleanupStage, 4);
  assert.equal(row.selfAttempted, true);assert.equal(row.selfReturned, false);
  assert.equal(row.denyAttempted, false);assert.equal(row.denyReturned, false);
  assert.equal(row.selfExit, null);assert.equal(row.denyExit, null);assert.equal(row.phase, null);
  assert.equal(row.launchCalls, 1);assert.equal(row.restoreChecks, 3);
});

test('the operation-only exception still wraps the same original cause', () => {
  const row = syntheticRows().operationOnly;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.errorKind, 'InvalidOperationException');assert.equal(row.messagePreserved, true);
  assert.equal(row.originalOperationIsInner, true);
  assert.equal(row.aclRestored, true);assert.equal(row.profileDeleted, true);
});

test('cleanup exception priority and ACL short circuit retain completed child evidence', () => {
  const row = syntheticRows().cleanupException;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.errorKind, 'AggregateException');assert.equal(row.messagePreserved, true);
  assert.equal(row.selfExit, 103);assert.equal(row.denyExit, 13);
  assert.equal(row.disposeCalls, 3);assert.equal(row.restoreChecks, 0);
  assert.equal(row.aclRestored, false);assert.equal(row.profileDeleted, true);
});

test('a deny-probe launch failure preserves only the self-check result already returned', () => {
  const row = syntheticRows().denyMasked;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.selfAttempted, true);assert.equal(row.selfReturned, true);
  assert.equal(row.denyAttempted, true);assert.equal(row.denyReturned, false);
  assert.equal(row.selfExit, 103);assert.equal(row.denyExit, null);
  assert.equal(row.operationStage, 7);assert.equal(row.nativeErrorCode, 87);
});

test('normal Run return preserves the existing child exit and cleanup semantics', () => {
  const row = syntheticRows().success;
  assert.equal(row.returned, true);
  assert.equal(row.receiptDataPresent, false);
  assert.equal(row.selfExit, 103);assert.equal(row.denyExit, 13);
  assert.equal(row.capabilities, 0);assert.equal(row.aclRestored, true);assert.equal(row.profileDeleted, true);
  assert.equal(row.operationStage, 8);assert.equal(row.cleanupStage, 4);
});

test('an early operation failure records its stage without claiming any child attempt', () => {
  const row = syntheticRows().createFailure;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.operationStage, 1);assert.equal(row.cleanupStage, 4);
  assert.equal(row.selfAttempted, false);assert.equal(row.selfReturned, false);
  assert.equal(row.denyAttempted, false);assert.equal(row.denyReturned, false);
  assert.equal(row.selfExit, null);assert.equal(row.denyExit, null);
  assert.equal(row.disposeCalls, 0);assert.equal(row.deleteCalls, 0);assert.equal(row.profileChecks, 1);
  assert.equal(row.originalOperationIsInner, true);
});

test('cleanup AggregateException retains an earlier operation failure separately', () => {
  const row = syntheticRows().cleanupExceptionMasked;
  assert.equal(row.receiptDataPresent, true);
  assert.equal(row.errorKind, 'AggregateException');assert.equal(row.messagePreserved, true);
  assert.equal(row.operationKind, 'Win32Exception');assert.equal(row.nativeErrorCode, 5);
  assert.equal(row.operationStage, 6);assert.equal(row.selfExit, null);
  assert.equal(row.originalOperationIsInner, false);
});
