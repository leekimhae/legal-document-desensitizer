import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const source = path.resolve('tools/wb08/r4-round18/initial-readiness-p3.ps1');
const evidence = JSON.parse(fs.readFileSync(path.resolve('artifacts/WB-08/p2-fourteenth-20261120',
  'p2-readiness-diag-20261120-14/received/sample.json'), 'utf8')).observation.sample;
const quote = value => "'" + value.replaceAll("'", "''") + "'";

function ps(body) {
  const bootstrap = '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);' +
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);& ([scriptblock]::Create([Console]::In.ReadToEnd()))';
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(bootstrap, 'utf16le').toString('base64')], {
    input: "$ErrorActionPreference='Stop';\n. ([scriptblock]::Create([IO.File]::ReadAllText(" +
      quote(source) + ', [Text.Encoding]::UTF8)))\n' + body,
    encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  assert.equal(run.status, 0, run.stderr || String(run.error));
  return JSON.parse(run.stdout.replace(/^\uFEFF/u, ''));
}

const fixture = String.raw`
$install='C:\PaddleCandidate-05\CaseRedactor-Paddle'
$exe=Join-Path $install 'runtime\electron\electron.exe'
$born=[DateTime]::new(2026,11,20,2,56,0,[DateTimeKind]::Utc)
$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=[int]6524}}
$processes=@{
 '6524'=@{pid=6524;parentPid=3696;exe=$exe;ownerSid='S-1-5-21-111-222-333-1001';session=1;startedUtc=$born}
 '7100'=@{pid=7100;parentPid=6524;exe=$exe;ownerSid='S-1-5-21-111-222-333-1001';session=1;startedUtc=$born.AddMilliseconds(50)}
}
$reads=@{main=0;child=0;tree=0}
$readMain={param($Id) $reads.main++; $processes[[string]$Id]}
$readChild={param($Id) $reads.child++; $processes[[string]$Id]}
function Node($Id,$Name='PRIVATE_DISPLAY_NAME',$Type='Text',$AutomationId='') {
 [pscustomobject]@{Current=[pscustomobject]@{
  ProcessId=$Id;Name=$Name;ControlType=[pscustomobject]@{ProgrammaticName='ControlType.'+$Type}
  AutomationId=$AutomationId;IsPassword=$false;IsEnabled=$true;IsOffscreen=$false
 }}
}
$rows=@((Node 6524 '' 'Edit' 'case-label'),(Node 6524 '创建工作区' 'Button'),(Node 7100))
function Observe {
 Get-P3ReadinessTree -Main $main -Install $install -ReadProcess $readMain -ResolveOwnedChild $readChild -ReadElements {
  param($Root)
  $reads.tree++
  $rows
 }
}
`;

function observe(change) {
  return ps(fixture + '\n' + change + '\n@{tree=(Observe);reads=$reads}|ConvertTo-Json -Depth 12');
}

const diagnosticsKeys = ['complete', 'enumeratedCount', 'errorType', 'failedIndex', 'failedPidCategory',
  'hresult', 'property', 'propertyTypes', 'readCount', 'stage', 'subCondition'].sort();
function blocked(tree, reason, stage, index, condition, property, category) {
  assert.deepEqual([tree.status, tree.reason, tree.complete, tree.elements.length], ['BLOCKED', reason, false, 0]);
  const diag = tree.treeDiagnostics;
  assert.deepEqual(Object.keys(diag).sort(), diagnosticsKeys);
  assert.deepEqual([diag.stage, diag.failedIndex, diag.subCondition, diag.property, diag.failedPidCategory, diag.complete],
    [stage, index, condition, property, category, false]);
  assert.doesNotMatch(JSON.stringify(tree), /PRIVATE_|PaddleCandidate|S-1-5-/u);
  return diag;
}

test('the fixture is grounded in the fourteenth PID failure and separate Chrome candidate evidence', () => {
  const diag = evidence.treeDiagnostics;
  assert.deepEqual([diag.failedIndex, diag.property, diag.subCondition, diag.enumeratedCount], [0, 'ProcessId', 'PID_DIFFERS', 117]);
  assert.deepEqual(evidence.fieldCandidates.map(row => [row.automationId, row.pid, row.frameworkId]),
    [['case-label', 6524, 'Chrome']]);
});

test('owned Chromium child nodes are retained, counted, and scanned for busy and product errors', () => {
  const {tree, reads} = observe(String.raw`
$rows[2].Current.Name='正在读取工作区 PRIVATE_BUSY'
$rows+=Node 7100 '故障（WORKSPACE_INVALID） PRIVATE_ERROR'
`);
  assert.deepEqual([tree.status, tree.reason, tree.complete, tree.count, tree.ownedChildCount],
    ['BLOCKED', 'PRODUCT_ERROR', true, 4, 2]);
  assert.deepEqual(tree.elements.map(row => [row.index, row.pid, row.pidCategory]),
    [[0, 6524, 'MAIN_PROCESS'], [1, 6524, 'MAIN_PROCESS'], [2, 7100, 'OWNED_CHILD'], [3, 7100, 'OWNED_CHILD']]);
  assert.deepEqual([tree.caseLabelCount, tree.createButtonCount, tree.busy, tree.errors], [1, 1, [2], [3]]);
  assert.deepEqual([tree.treeDiagnostics.enumeratedCount, tree.treeDiagnostics.readCount], [4, 4]);
  assert.deepEqual(reads, {main: 2, child: 2, tree: 1});
  assert.doesNotMatch(JSON.stringify(tree), /PRIVATE_|PaddleCandidate|S-1-5-/u);

  const busy = observe("$rows[2].Current.Name='正在处理工作区操作'").tree;
  assert.deepEqual([busy.status, busy.complete, busy.ownedChildCount, busy.busy, busy.errors],
    ['PENDING_INITIAL_STATUS', true, 1, [2], []]);
});

test('the default resolver queries only the requested process and its owner SID', () => {
  const {tree, queries, owners} = ps(fixture + String.raw`
$queries=[Collections.Generic.List[object]]::new()
$owners=[Collections.Generic.List[object]]::new()
function Get-CimInstance {
 param($ClassName,$Filter,$Property,$ErrorAction)
 if($Filter -cnotmatch '^ProcessId = (6524|7100)$'){throw 'Unexpected filter'}
 $id=[int]$Matches[1]
 $queries.Add(@{className=$ClassName;filter=$Filter;property=$Property})
 $p=$processes[[string]$id]
 [pscustomobject]@{ProcessId=[uint32]$p.pid;ParentProcessId=[uint32]$p.parentPid;
  ExecutablePath=$p.exe;SessionId=[uint32]$p.session;CreationDate=$p.startedUtc}
}
function Invoke-CimMethod {
 param($InputObject,$MethodName,$ErrorAction)
 $owners.Add(@{pid=$InputObject.ProcessId;method=$MethodName})
 [pscustomobject]@{ReturnValue=[uint32]0;Sid=$processes[[string]$InputObject.ProcessId].ownerSid}
}
$tree=Get-P3ReadinessTree -Main $main -Install $install -ReadElements { param($Root) $rows }
@{tree=$tree;queries=$queries.ToArray();owners=$owners.ToArray()}|ConvertTo-Json -Depth 12
`);
  assert.deepEqual([tree.status, tree.complete, tree.count, tree.ownedChildCount], ['OBSERVED', true, 3, 1]);
  assert.deepEqual(queries.map(row => row.filter), ['ProcessId = 6524', 'ProcessId = 7100', 'ProcessId = 7100', 'ProcessId = 6524']);
  for (const row of queries) {
    assert.equal(row.className, 'Win32_Process');
    assert.deepEqual(row.property, ['ProcessId', 'ParentProcessId', 'ExecutablePath', 'SessionId', 'CreationDate']);
  }
  assert.deepEqual(owners.map(row => [row.pid, row.method]), [6524, 7100, 7100, 6524].map(pid => [pid, 'GetOwnerSid']));
});

test('foreign, unknown and mismatched process identities are rejected with closed diagnostics', () => {
  const cases = [
    ['$rows[2].Current.ProcessId=9999', 'PROCESS_UNVERIFIED'],
    ["$processes['7100'].parentPid=3696", 'PARENT_DIFFERS'],
    ["$processes['7100'].exe='C:\foreign\electron.exe'", 'EXE_DIFFERS'],
    ["$processes['7100'].session=2", 'SESSION_DIFFERS'],
    ["$processes['7100'].ownerSid='S-1-5-21-111-222-333-1002'", 'ACCOUNT_DIFFERS'],
    ["$processes['7100'].startedUtc=$born.AddSeconds(-1)", 'BIRTH_BEFORE_MAIN'],
    ["$readChild={param($Id) throw 'PRIVATE_RESOLVER_ERROR'}", 'PROCESS_UNVERIFIED'],
    ['$readChild={param($Id) $true}', 'PROCESS_UNVERIFIED'],
  ];
  for (const [change, category] of cases) {
    const {tree} = observe(change + "\n$rows[2].Current | Add-Member ScriptProperty Name { throw 'PRIVATE_FOREIGN_NAME_READ' } -Force");
    const diag = blocked(tree, 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN', 'NODE', 2, 'PID_DIFFERS', 'ProcessId', category);
    assert.deepEqual([diag.enumeratedCount, diag.readCount, diag.propertyTypes.ProcessId], [3, 2, 'System.Int32']);
  }
});

test('case-label and 创建工作区 from an otherwise proven child are explicitly blocked', () => {
  for (const [change, property] of [
    ["$rows[2].Current.AutomationId='case-label'", 'AutomationId'],
    ["$rows[2].Current.Name='创建工作区'", 'Name'],
  ]) {
    const {tree} = observe(change);
    blocked(tree, 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN', 'NODE', 2,
      'CONTROL_REQUIRES_MAIN_PID', property, 'OWNED_CHILD');
  }
});

test('stale providers, password flags, invalid types, and a 1801-node tree fail closed', () => {
  const nodeInvalid = 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN';
  for (const [change, reason, condition, property, clrType] of [
    ["$rows[2] | Add-Member ScriptProperty Current { throw 'PRIVATE_STALE_UIA' } -Force", nodeInvalid, 'PROPERTY_READ_FAILED', 'Current', null],
    ["$rows[2].Current.IsPassword=$true; $rows[2].Current | Add-Member ScriptProperty Name { throw 'PRIVATE_PASSWORD_READ' } -Force",
      'R17_READINESS_TREE_UNEXPECTED_PASSWORD_OR_UNAVAILABLE', 'PASSWORD_TRUE', 'IsPassword', 'System.Boolean'],
    ['$rows[2].Current.IsEnabled=0', nodeInvalid, 'ENABLED_NOT_BOOL', 'IsEnabled', 'System.Int32'],
    ["$rows[2].Current.ProcessId='7100'", nodeInvalid, 'PID_NOT_INTEGER', 'ProcessId', 'System.String'],
    ["$rows[2].Current.ControlType.ProgrammaticName='Other.Text'", nodeInvalid, 'CONTROL_TYPE_NOT_ALLOWED', 'ControlType.ProgrammaticName', 'System.String'],
    ["$rows[2].Current.ControlType.ProgrammaticName='ControlType.PrivateCanary'", nodeInvalid, 'CONTROL_TYPE_NOT_ALLOWED', 'ControlType.ProgrammaticName', 'System.String'],
    ["$rows[2].Current.ControlType.ProgrammaticName='ControlType.text'", nodeInvalid, 'CONTROL_TYPE_NOT_ALLOWED', 'ControlType.ProgrammaticName', 'System.String'],
  ]) {
    const {tree} = observe(change);
    const category = ['Current', 'IsPassword', 'ProcessId'].includes(property) ? null : 'OWNED_CHILD';
    const diag = blocked(tree, reason, 'NODE', 2, condition, property, category);
    assert.equal(diag.propertyTypes[property], clrType);
    assert.deepEqual([diag.enumeratedCount, diag.readCount], [3, 2]);
    assert.doesNotMatch(JSON.stringify(tree), /PrivateCanary|Other\.Text|ControlType\.text/u);
  }
  const {tree, reads} = observe('$rows=@($rows[0]) * 1801');
  const diag = blocked(tree, 'R17_READINESS_TREE_LIMIT_EXCEEDED', 'ENUMERATE', null, 'LIMIT_EXCEEDED', null, null);
  assert.deepEqual([diag.enumeratedCount, diag.readCount, reads.tree, reads.child], [1801, 0, 1, 0]);
});

test('a changed UIA PID or reused process identity blocks the snapshot', () => {
  const node = observe(String.raw`
$track=@{pidReads=0}
$rows[2].Current | Add-Member ScriptProperty ProcessId {
 $track.pidReads++
 if($track.pidReads-eq 1){7100}else{7101}
} -Force
`).tree;
  blocked(node, 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN', 'NODE', 2, 'PID_CHANGED', 'ProcessId', 'OWNED_CHILD');

  const main = observe(String.raw`
$track=@{pidReads=0}
$main.Current | Add-Member ScriptProperty ProcessId {
 $track.pidReads++
 if($track.pidReads-eq 1){6524}else{6525}
} -Force
`).tree;
  blocked(main, 'R17_READINESS_TREE_CHANGED', 'FINAL_IDENTITY', null, 'MAIN_PID_CHANGED', 'ProcessId', 'MAIN_PROCESS');

  const child = observe(String.raw`
$readChild={
 param($Id)
 $reads.child++
 $proof=$processes[[string]$Id].Clone()
 if($reads.child-gt 1){$proof.startedUtc=$proof.startedUtc.AddSeconds(1)}
 $proof
}
`).tree;
  blocked(child, 'R17_READINESS_TREE_NODE_UNAVAILABLE_OR_FOREIGN', 'FINAL_IDENTITY', 2,
    'CHILD_PROCESS_CHANGED', 'ProcessId', 'OWNED_CHILD');

  const mainReused = observe(String.raw`
$readMain={
 param($Id)
 $reads.main++
 $proof=$processes[[string]$Id].Clone()
 if($reads.main-gt 1){$proof.startedUtc=$proof.startedUtc.AddSeconds(1)}
 $proof
}
`).tree;
  blocked(mainReused, 'R17_READINESS_TREE_CHANGED', 'FINAL_IDENTITY', null,
    'MAIN_PROCESS_CHANGED', 'ProcessId', 'MAIN_PROCESS');
});

test('the PowerShell AST uses only read operations and confines injected calls to the two read hooks', () => {
  const result = ps(String.raw`
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile(` + quote(source) + String.raw`,[ref]$tokens,[ref]$errors)
$commands=@($ast.FindAll({param($item) $item-is[Management.Automation.Language.CommandAst]},$true))
$calls=@(foreach($item in $commands){if($item.GetCommandName()){$item.GetCommandName()}else{$item.CommandElements[0].Extent.Text}})
$methods=@($ast.FindAll({param($item) $item-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true) |
 ForEach-Object { $_.Member.Value })
$cim=@($commands|Where-Object{$_.GetCommandName()-eq'Invoke-CimMethod'}|ForEach-Object{$_.Extent.Text})
@{errors=$errors.Count;calls=@($calls|Sort-Object -Unique);methods=@($methods|Sort-Object -Unique);cim=$cim} | ConvertTo-Json -Depth 5
`);
  assert.equal(result.errors, 0);
  const allowedCalls = new Set(['$ReadElements', '$ReadProcess', 'Get-CimInstance', 'Invoke-CimMethod',
    'Get-P3ReadinessType', 'Get-P3ReadinessError', 'Read-P3ReadinessProperty', 'Read-P3ReadinessProcess',
    'Read-P3ProcessProof', 'Resolve-P3OwnedChild', 'Test-P3ProcessId', 'Test-P3SameProcess']);
  assert.deepEqual(result.calls.filter(name => !allowedCalls.has(name)), []);
  const allowedMethods = new Set(['Add', 'Combine', 'Contains', 'ContainsKey', 'Equals', 'FindAll', 'GetFullPath',
    'GetProperty', 'GetType', 'GetValue', 'Substring', 'ToArray', 'ToUniversalTime', 'TrimEnd', 'new']);
  assert.deepEqual(result.methods.filter(name => !allowedMethods.has(name)), []);
  assert.equal(result.cim.length, 1);
  assert.match(result.cim[0], /-MethodName GetOwnerSid\b/u);
});
