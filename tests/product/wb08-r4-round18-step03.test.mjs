import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  checkedR18Invoker, inspectR18Sources, install, prepareR18Step03, productCommit, readR18Auditors, run, verifyR18Package,
} from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/prepare-step03.mjs';
import {runR18SingleMaterialStep03} from '../../artifacts/WB-08/r18-step03-single-20261120-02/local-tools/single-material-step03.mjs';
import {checkedBootstrap} from '../../tools/wb08/r4-step03/checked-bootstrap.mjs';

const source = path.resolve('tools/wb08/r4-round18');
const archived = path.resolve('artifacts/WB-08/step03-chain-20261116/check-01');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const psFiles = ['initial-readiness-p3.ps1','readiness-poll.ps1'].map(name => path.join(source,name));

function powershell(body, scripts = []) {
  const header = '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);' +
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);' +
    '& ([scriptblock]::Create([Console]::In.ReadToEnd()))';
  const load = scripts.map(file => '. ([scriptblock]::Create([IO.File]::ReadAllText(' + quote(file) + ')))').join('\n');
  const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-STA','-EncodedCommand',
    Buffer.from(header,'utf16le').toString('base64')], {
    input:"$ErrorActionPreference='Stop'\n" + load + '\n' + body, encoding:'utf8', windowsHide:true, timeout:20000,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}

const fixture = String.raw`
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
$install='C:\PaddleCandidate-06\CaseRedactor-Paddle'
$exe=Join-Path $install 'runtime\electron\electron.exe'
$born=[DateTime]::new(2026,11,20,2,56,0,[DateTimeKind]::Utc)
$anchor=[pscustomobject]@{mainPid=6524;startedUtc=$born.ToString('o');exe=$exe;session=1}
$main=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=6524;BoundingRectangle=[Windows.Rect]::new(0,0,400,400)}}
$mock=@{elapsed=0;roots=0;casts=0;reports=0;sequence=@();drift='';afterCost=0;pause=$true}
$bound={
  $mock.roots++
  $identity=$anchor.PSObject.Copy()
  if ($mock.roots -eq 2) {
    switch ($mock.drift) {
      'pid' { $identity.mainPid++ }
      'birth' { $identity.startedUtc=$born.AddTicks(1).ToString('o') }
      'exe' { $identity.exe=$exe+'.wrong' }
      'session' { $identity.session++ }
    }
  }
  [pscustomobject]@{root=$main;identity=$identity;handle=123}
}
function Node($Text='PRIVATE_DISPLAY_CANARY',$Type='Text',$Id='',$Process=6524,[bool]$Enabled=$true) {
  [pscustomobject]@{Current=[pscustomobject]@{
    ProcessId=$Process;IsPassword=$false;Name=$Text;AutomationId=$Id
    ControlType=[pscustomobject]@{ProgrammaticName='ControlType.'+$Type}
    IsEnabled=$Enabled;IsOffscreen=$false;BoundingRectangle=[Windows.Rect]::new(10,10,35,15)
  }}
}
function CaseEdit([bool]$Enabled=$true) {
  $control=Node -Type Edit -Id 'case-label' -Enabled $Enabled
  $control | Add-Member -NotePropertyName Pattern -NotePropertyValue ([pscustomobject]@{
    Current=[pscustomobject]@{Value='';IsReadOnly=$false}
  })
  $control | Add-Member -MemberType ScriptMethod -Name TryGetCurrentPattern -Value {
    param($Id,[ref]$Result)
    $Result.Value=$this.Pattern
    $true
  }
  $control
}
$edit=CaseEdit
$create=Node -Text '创建工作区' -Type Button -Enabled $false
$busy=Node '正在读取工作区 PRIVATE_BUSY' -Process 7100
$errorNode=Node '故障（WORKSPACE_INVALID） PRIVATE_ERROR' -Process 7100
$child=Node -Process 7100
$readProcess={
  param($Id)
  switch ($Id) {
    6524 { @{pid=6524;parentPid=1;exe=$exe;ownerSid='S-1-5-21-111-222-333-1001';session=1;startedUtc=$born} }
    7100 { @{pid=7100;parentPid=6524;exe=$exe;ownerSid='S-1-5-21-111-222-333-1001';session=1;startedUtc=$born.AddTicks(10)} }
  }
}
function Frame($First,$Second) {
  $rows=@((1..6 | ForEach-Object {Node});$child)
  $rows += if($First){$First}else{Node}
  $rows += if($Second){$Second}else{Node}
  @{rows=$rows}
}
function Observe($Frames,[int]$Budget=100,[int]$Interval=10) {
  $mock.sequence=$Frames
  $mock.elapsed=0;$mock.roots=0;$mock.casts=0;$mock.reports=0
  $controls=$null
  $budgetArgs=@{}
  if($Budget -gt 0){$budgetArgs.BudgetMs=$Budget}
  $data=Wait-R18InitialReadiness -Anchor $anchor -Install $install -CaseLabel 'LOCAL_SYNTHETIC_CASE' @budgetArgs -IntervalMs $Interval -Controls ([ref]$controls) -ReadRoot $bound -Clock {$mock.elapsed} -Pause {
    param($Ms)
    if($mock.pause){$mock.elapsed+=$Ms}
  } -Enumerate {
    $at=[Math]::Min($mock.casts,$mock.sequence.Count-1)
    $mock.casts++
    $mock.sequence[$at].rows
  } -ReadTree {
    param($Root,$Path,$ReadElements)
    $mock.reports++
    $tree=Get-P3ReadinessTree -Main $Root -Install $Path -ReadElements $ReadElements -ReadProcess $readProcess
    $mock.elapsed+=$mock.afterCost
    $tree
  }
  [ordered]@{status=$data.status;reason=$data.reason;attempts=$data.attempts;elapsedMs=$data.elapsedMs;tree=$data.tree;
    roots=$mock.roots;casts=$mock.casts;reports=$mock.reports;returnedEdit=[bool]$controls.edit;returnedButton=[bool]$controls.button}
}
`;

test('9 nodes progress 0/0 then 1/0 then 1/1, and the separate guard checks empty and filled Edit states', () => {
  const {initial,filled} = powershell(fixture + String.raw`
$initial=Observe @((Frame $null $null),(Frame $edit $null),(Frame $edit $create))
$edit.Pattern.Current.Value='LOCAL_SYNTHETIC_CASE'
$create.Current.IsEnabled=$true
$filled=Observe @((Frame $edit $create))
@{initial=$initial;filled=$filled}|ConvertTo-Json -Depth 20
`, psFiles);
  assert.deepEqual([initial.status,initial.attempts,initial.casts,initial.roots,initial.elapsedMs,
    initial.tree.count,initial.tree.ownedChildCount,initial.returnedEdit,initial.returnedButton],
  ['READY_TO_FILL',3,3,6,20,9,1,true,false]);
  assert.deepEqual([filled.status,filled.attempts,filled.casts,filled.returnedEdit,filled.returnedButton],
    ['READY_TO_CREATE',1,1,false,true]);
  assert.doesNotMatch(JSON.stringify({initial,filled}), /CANARY|LOCAL_SYNTHETIC_CASE|PaddleCandidate|S-1-5-/u);
});

test('polling continues on busy but is bounded by elapsed time and attempts', () => {
  const result = powershell(fixture + String.raw`
$busyThenReady=Observe @((Frame $busy $null),(Frame $edit $create))
$busyTimeout=Observe @((Frame $busy $null)) 25
$emptyTimeout=Observe @((Frame $null $null)) 25
$mock.pause=$false
$stuckClock=Observe @((Frame $null $null)) 20
$mock.pause=$true;$mock.afterCost=25
$overrun=Observe @((Frame $edit $create)) 25
@{busyThenReady=$busyThenReady;busyTimeout=$busyTimeout;emptyTimeout=$emptyTimeout;stuckClock=$stuckClock;overrun=$overrun}|ConvertTo-Json -Depth 20
`, psFiles);
  assert.deepEqual([result.busyThenReady.status,result.busyThenReady.casts], ['READY_TO_FILL',2]);
  for (const key of ['busyTimeout','emptyTimeout','stuckClock','overrun']) {
    const value = result[key];
    assert.deepEqual([value.status,value.reason,value.returnedEdit,value.returnedButton],
      ['TIMEOUT','BUDGET_EXHAUSTED',false,false], key);
    assert(value.casts <= 3);
  }
  assert.equal(result.overrun.casts,1);
});

test('a disabled valid case-label Edit can become ready to fill', () => {
  const result = powershell(fixture + String.raw`
$disabledEdit=CaseEdit -Enabled $false
Observe @((Frame $disabledEdit $create),(Frame $edit $create)) | ConvertTo-Json -Depth 20
`, psFiles);
  assert.deepEqual([result.status,result.attempts,result.elapsedMs,result.returnedEdit,result.returnedButton],
    ['READY_TO_FILL',2,10,true,false]);
});

test('after filling, the still-disabled Create button can become ready to invoke', () => {
  const result = powershell(fixture + String.raw`
$edit.Pattern.Current.Value='LOCAL_SYNTHETIC_CASE'
$enabledCreate=Node -Text '创建工作区' -Type Button
Observe @((Frame $edit $create),(Frame $edit $enabledCreate)) | ConvertTo-Json -Depth 20
`, psFiles);
  assert.deepEqual([result.status,result.attempts,result.elapsedMs,result.returnedEdit,result.returnedButton],
    ['READY_TO_CREATE',2,10,false,true]);
});

test('persistently disabled valid controls time out at 30 seconds by default or at the supplied remaining budget', () => {
  const {disabledEdit,disabledButton} = powershell(fixture + String.raw`
$edit.Current.IsEnabled=$false
$disabledEdit=Observe @((Frame $edit $create)) 0 1000
$edit.Current.IsEnabled=$true
$edit.Pattern.Current.Value='LOCAL_SYNTHETIC_CASE'
$disabledButton=Observe @((Frame $edit $create)) 25
@{disabledEdit=$disabledEdit;disabledButton=$disabledButton} | ConvertTo-Json -Depth 20
`, psFiles);
  for (const [result,elapsed,attempts] of [[disabledEdit,30000,30],[disabledButton,25,3]]) {
    assert.deepEqual([result.status,result.reason,result.elapsedMs,result.attempts,result.returnedEdit,result.returnedButton],
      ['TIMEOUT','BUDGET_EXHAUSTED',elapsed,attempts,false,false]);
  }
});

test('transient UIA element loss discards that sample and polls a fresh tree within the same budget', () => {
  const {strict, recovered, timeout, drift, other} = powershell(fixture + String.raw`
Add-Type -ReferencedAssemblies ([Windows.Automation.ElementNotAvailableException].Assembly.Location) -TypeDefinition @'
public class R18StaleNode {
  public R18StaleNode Current { get { return this; } }
  public bool IsPassword { get { throw new System.Windows.Automation.ElementNotAvailableException(); } }
}
'@
$stale=New-Object R18StaleNode
$strict=Get-P3ReadinessTree -Main $main -Install $install -ReadElements { $stale } -ReadProcess $readProcess
$recovered=Observe @((Frame $stale $null),(Frame $edit $create))
$timeout=Observe @((Frame $stale $null)) 25
$mock.drift='birth'
$drift=Observe @((Frame $stale $null),(Frame $edit $create))
$mock.drift=''
$nonstandard=Node -Type 'PrivateCanary'
$other=Observe @((Frame $nonstandard $null),(Frame $edit $create))
@{strict=$strict;recovered=$recovered;timeout=$timeout;drift=$drift;other=$other}|ConvertTo-Json -Depth 20
`, psFiles);
  assert.deepEqual([strict.status,strict.complete,strict.elements.length], ['BLOCKED',false,0]);
  const fault = strict.treeDiagnostics;
  assert.deepEqual([fault.property,fault.subCondition,fault.errorType,fault.hresult],
    ['IsPassword','PROPERTY_READ_FAILED','System.Windows.Automation.ElementNotAvailableException',-2147220991]);
  assert.deepEqual([recovered.status,recovered.casts,recovered.roots,recovered.elapsedMs,recovered.returnedEdit],
    ['READY_TO_FILL',2,4,10,true]);
  assert.deepEqual([timeout.status,timeout.reason,timeout.casts,timeout.elapsedMs,timeout.returnedEdit,timeout.returnedButton],
    ['TIMEOUT','BUDGET_EXHAUSTED',3,25,false,false]);
  assert.equal(timeout.tree.treeDiagnostics.hresult,-2147220991);
  assert.deepEqual([drift.status,drift.reason,drift.casts],['BLOCKED','IDENTITY_DRIFT',1]);
  assert.deepEqual([other.status,other.reason,other.casts,other.tree.treeDiagnostics.subCondition],
    ['BLOCKED','TREE_BLOCKED',1,'CONTROL_TYPE_NOT_ALLOWED']);
  assert.doesNotMatch(JSON.stringify({strict, recovered, timeout, drift, other}),/PrivateCanary|PRIVATE_/u);
});

test('duplicates, BLOCKED, PRODUCT_ERROR, identity drift and unsafe live controls stop on the first fault', () => {
  const result = powershell(fixture + String.raw`
$dups=Observe @((Frame $edit $edit))
$dupsBusy=Observe @(@{rows=@($edit,$edit,$busy)})
$foreign=Node -Process 7171
$blocked=Observe @((Frame $foreign $null))
$fault=Observe @((Frame $errorNode $busy))
$drifts=@{}
foreach($kind in @('pid','birth','exe','session')){$mock.drift=$kind;$drifts[$kind]=Observe @((Frame $edit $create))}
$mock.drift=''
$edit.Current.IsEnabled=$false
$edit.Pattern.Current.Value='PRIVATE_PREEXISTING_VALUE'
$dirty=Observe @((Frame $edit $create))
$edit.Pattern.Current.Value=''
$edit.Pattern.Current.IsReadOnly=$true
$readOnly=Observe @((Frame $edit $create))
$edit.Pattern.Current.IsReadOnly=$false
$create.Current.IsOffscreen=$true
$hidden=Observe @((Frame $edit $create))
$create.Current.IsOffscreen=$false
$rect=$create.Current.BoundingRectangle
$create.Current.BoundingRectangle=[Windows.Rect]::new(10,10,0,15)
$zeroRect=Observe @((Frame $edit $create))
$create.Current.BoundingRectangle=$rect
$badCandidate=Node -Type Text -Id 'case-label' -Enabled $false
$wrongType=Observe @(@{rows=@($edit,$create,$badCandidate)})
$edit.Current.IsPassword=$true
$password=Observe @((Frame $edit $create))
@{dups=$dups;dupsBusy=$dupsBusy;blocked=$blocked;fault=$fault;drifts=$drifts;dirty=$dirty;readOnly=$readOnly;
  hidden=$hidden;zeroRect=$zeroRect;wrongType=$wrongType;password=$password}|ConvertTo-Json -Depth 20
`, psFiles);
  const cases = {dups:'DUPLICATE_CONTROLS',dupsBusy:'DUPLICATE_CONTROLS',blocked:'TREE_BLOCKED',
    fault:'PRODUCT_ERROR',dirty:'PRE_CREATE_CONTROLS_BLOCKED',readOnly:'PRE_CREATE_CONTROLS_BLOCKED',
    hidden:'PRE_CREATE_CONTROLS_BLOCKED',zeroRect:'PRE_CREATE_CONTROLS_BLOCKED',wrongType:'PRE_CREATE_CONTROLS_BLOCKED',
    password:'TREE_BLOCKED'};
  for (const [key, reason] of Object.entries(cases)) {
    assert.deepEqual([result[key].status,result[key].reason,result[key].casts,result[key].returnedEdit],
      ['BLOCKED',reason,1,false], key);
  }
  for (const row of Object.values(result.drifts)) {
    assert.deepEqual([row.status,row.reason,row.casts,row.returnedEdit], ['BLOCKED','IDENTITY_DRIFT',1,false]);
  }
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/u);
});

test('readiness adapter parses on PS5.1 and has no actuation, writes or legacy tree fallback', () => {
  const result = powershell(String.raw`
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(` + quote(psFiles[1]) + String.raw`),[ref]$tokens,[ref]$errors)
$commands=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.CommandAst]},$true)|ForEach-Object {
  if($_.GetCommandName()){$_.GetCommandName()}else{$_.CommandElements[0].Extent.Text}
})
$methods=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object {$_.Member.Value})
@{version=$PSVersionTable.PSVersion.ToString();errors=@($errors);commands=$commands;methods=$methods}|ConvertTo-Json -Depth 8
`);
  assert.match(result.version,/^5\.1\./u);
  assert.deepEqual(result.errors,[]);
  const commands = ['Get-Process','Join-Path','Read-P3ProcessProof','Read-R18ReadinessRoot','Start-Sleep',
    'Test-P3ProcessId','Test-R18ReadinessIdentity','Get-P3ReadinessTree',
    '$Clock','$Enumerate','$Pause','$ReadControls','$ReadRoot','$ReadTree'];
  for (const name of result.commands) assert(commands.includes(name),name);
  const methods = ['Abs','Ceiling','Dispose','Equals','FindAll','FromHandle','GetCurrent','GetNewClosure',
    'IntersectsWith','Min','StartNew','ToInt64','ToString','ToUniversalTime','TryGetCurrentPattern'];
  for (const name of result.methods) assert(methods.includes(name),name);
  assert(!result.commands.includes('Get-R4Tree'));
});

function temp(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-r18-'));
  t.after(() => {
    const actual=fs.realpathSync(root);
    assert.equal(path.dirname(actual),fs.realpathSync(os.tmpdir()));
    assert(path.basename(actual).startsWith('wb08-r18-'));
    fs.rmSync(actual,{recursive:true});
  });
  return root;
}

function replayFacts(root) {
  fs.mkdirSync(root);
  const rebind = name => fs.readFileSync(path.join(archived,name),'utf8')
    .replaceAll('step03-chain-20261116-01',run)
    .replaceAll('WB08-Step03Chain-20261116-01','WB08-R18-Step03Single-20261120-02')
    .replaceAll('PaddleCandidate-05','PaddleCandidate-06');
  for (const file of ['product-bound.json','product-launch.intent.json','step01-materials.json','parse-proof.json']) {
    fs.writeFileSync(path.join(root,file),rebind(file.replace('.intent','-intent')));
  }
  const proof = fs.readFileSync(path.join(root,'step01-materials.json'));
  const settled = JSON.parse(rebind('chain-settled-originals.json'));
  Object.assign(settled.binding,{bytes:proof.length,sha256:sha(proof),base64:proof.toString('base64')});
  return {workspaceId:JSON.parse(proof).workspace.workspaceId,settledBytes:json(settled),
    capture:name=>Buffer.from(rebind(name))};
}

function writeChainTemplate(root, sources) {
  const transfer=path.join(root,'transfer');
  fs.mkdirSync(transfer,{recursive:true});
  for (const [name,entry] of sources.chain) fs.writeFileSync(path.join(transfer,name),entry.bytes);
  const manifest=sources.manifests.find(item=>item.phase==='chain');
  fs.writeFileSync(path.join(transfer,'manifest.json'),json(manifest));
  return manifest;
}

test('source graph, call table and real PS5.1 checker contain and enforce all dependency byte pins', async t => {
  const root=temp(t);
  const sources=inspectR18Sources();
  assert.deepEqual(sources.manifests.map(item=>item.phase),['basic','chain']);
  assert.equal(sha(fs.readFileSync('tools/wb08/r4-round17/initial-readiness.ps1')),
    '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
  for (const phase of ['basic','chain']) {
    const dest=path.join(root,phase);
    const {table,manifest,tableSha256,vmActions}=phase==='basic' ? await prepareR18Step03(dest) :
      {manifest:writeChainTemplate(dest,sources)};
    const libs=['initial-readiness-p3.ps1','readiness-poll.ps1',...(phase==='chain'?['group-preparation.ps1']:[])];
    for (const name of libs) {
      const file=path.join(dest,'transfer',name);
      const pin=manifest.files.find(row=>row.name===name);
      assert.equal(pin.sha256,sha(fs.readFileSync(file)));
      if (table) assert.equal(table.inventory.find(row=>row.name===name).sha256,pin.sha256);
    }
    if (phase==='chain') assert(manifest.files.find(row=>row.name==='load-review.ps1').dependencies.includes('group-preparation.ps1'));
    else assert.deepEqual(manifest.files.find(row=>row.name==='pre-create.ps1').dependencies,
      ['step1-lib.ps1','initial-readiness-p3.ps1','readiness-poll.ps1']);
    for (const name of manifest.entrypoints) {
      const body=fs.readFileSync(path.join(dest,'transfer',name),'utf8');
      if (name==='pre-create.ps1') {
        assert(body.indexOf('Wait-R18InitialReadiness') < body.indexOf('.SetValue('));
        assert(body.indexOf('Find-StepCase') > body.indexOf('Invoke-StepElement $target.button'));
      } else {
        assert.doesNotMatch(body,/Wait-R18InitialReadiness|Read-R18PreCreateControls/u);
      }
    }
    const tool=path.join(dest,'transfer');
    const checker=path.join(tool,'verify-dependencies.ps1');
    const invocation='& ([scriptblock]::Create([IO.File]::ReadAllText('+quote(checker)+'))) -ToolRoot '+quote(tool)+
      ' -ManifestPath '+quote(path.join(tool,'manifest.json'));
    const resultPs=powershell('try { $report='+invocation+'; $report | ConvertTo-Json -Depth 8 } catch { @{error=$_.Exception.Message}|ConvertTo-Json }');
    assert.equal(resultPs.error,undefined);
    assert.equal(resultPs.status,'DEPENDENCIES_PASS');
    assert.equal(resultPs.filesChecked,manifest.files.length);
    if (table) assert.equal(vmActions,0);
    for (const name of libs) {
      const target=path.join(tool,name);
      const original=fs.readFileSync(target);
      const changed=Buffer.from(original);
      changed[0]^=1;
      fs.writeFileSync(target,changed);
      if (table) assert.throws(()=>verifyR18Package(dest,tableSha256),/R18_SOURCE_SHA256_DIFFERS/u);
      const bad=powershell('try { $null='+invocation+'; @{unexpected=$true}|ConvertTo-Json } catch { @{error=$_.Exception.Message}|ConvertTo-Json }');
      assert(bad.error.includes(name+' sha256 mismatch'));
      fs.writeFileSync(target,original);
    }
    if (table) assert.throws(()=>verifyR18Package(dest,'a'.repeat(64)),/R18_CALL_TABLE_SHA256_DIFFERS/u);
  }
});

test('the PS5.1 checked bootstrap rejects a missing grouping dependency before loading its entry', async t => {
  const root=temp(t);
  const dir=path.join(root,'chain');
  writeChainTemplate(dir,inspectR18Sources());
  const transfer=path.join(dir,'transfer');
  const entryFile='read-resolve.ps1';
  const entry=Buffer.from("@{entryReached=$true}|ConvertTo-Json -Compress\n");
  fs.writeFileSync(path.join(transfer,entryFile),entry);
  const manifestPath=path.join(transfer,'manifest.json');
  const manifest=JSON.parse(fs.readFileSync(manifestPath));
  Object.assign(manifest.files.find(row=>row.name===entryFile),{bytes:entry.length,sha256:sha(entry),dependencies:[]});
  fs.writeFileSync(manifestPath,json(manifest));
  const {script}=checkedBootstrap({transferRoot:transfer,toolRoot:transfer,install,entryFile});
  const command="try { & { "+script+" } } catch { @{error=$_.Exception.Message}|ConvertTo-Json -Compress }";
  assert.deepEqual(powershell(command),{entryReached:true});
  fs.unlinkSync(path.join(transfer,'group-preparation.ps1'));
  assert.match(powershell(command).error,/missing=\[group-preparation\.ps1\]/u);
});

test('the checked fake full chain requires independently audited scan, resolve and review snapshot', async t => {
  const pin=spawnSync('git',['diff','--quiet',productCommit,'--','desktop','package.json','pnpm-lock.yaml']);
  if (pin.status===1) return t.skip('the archived 06 replay requires its pinned product source tree');
  assert.equal(pin.status,0,String(pin.error??pin.stderr));
  const root=temp(t);
  const factsRoot=path.join(root,'fixtures');
  const {workspaceId,settledBytes,capture}=replayFacts(factsRoot);
  const packages={};
  for (const phase of ['basic','chain']) {
    const destination=path.join(root,phase);
    const result=await prepareR18Step03(destination,{phase,factsRoot:phase==='chain'?factsRoot:undefined});
    packages[phase]={root:destination,tableSha256:result.tableSha256};
  }
  const audit=await readR18Auditors(packages.chain.root,packages.chain.tableSha256);
  const scanEvidence=capture('chain-current-capture.json');
  const resolveEvidence=capture('chain-after-groups-capture.json');
  const snapshotEvidence=capture('chain-final-capture.json');
  const scan=audit.scan({captureBytes:scanEvidence,settledBytes});
  const resolve=audit.resolve({captureBytes:resolveEvidence,settledBytes});
  assert.throws(()=>audit.resolve({captureBytes:scanEvidence,settledBytes}),/R18_CURRENT_RESOLVE_AUDIT_FAILED/u);
  const badSnapshot=JSON.parse(snapshotEvidence);
  badSnapshot.ui.errors.push('fake review error');
  assert.throws(()=>audit.snapshot({captureBytes:json(badSnapshot),settledBytes}),/SPECIAL_SNAPSHOT/u);

  const statuses={
    admission:{status:'READ_ONLY_ADMISSION_PASS'}, start:{status:'SPECIAL_PRODUCT_STARTED'},
    create:{status:'SINGLE_CASE_CREATED',workspace:{workspaceId}}, import:{stage:'confirmed-once',selected:['TXT']},
    verifyImport:{status:'PASS'}, parse:{status:'NOT_EXECUTED',reason:'SPECIAL_STAY02_NO_OCR_NO03',remainedOnPage:'02'},
    observeParse:{specialStatus:'TXT_PARSE_PASS_NO_OCR',workspaceId}, exportSettled:{complete:true,materials:1},
    categories:{status:'POLICY_READ_ON02',policyValidationPassed:true,entered03:false},
    detect:{status:'SUBMITTED_ON02_ONCE',entered03:false}, recognize:{status:'RECEIPT_OBSERVED'},
    review:{status:'GROUP_PREPARATION_VIEW_ONLY'}, group:{status:'SUBMITTED_REQUIRES_RESOLVE_AUDIT',submitted:true},
    resolve:{status:'RESOLVE_OBSERVED_REQUIRES_AUDIT',scanSha256:scan.scanContainerSha256,resolveSha256:resolve.resolveSha256},
    snapshot:{status:'READ_REVIEW_DATA_REFRESH_SUBMITTED',scanContainerSha256:scan.scanContainerSha256,
      resolveContainerSha256:resolve.resolveSha256},
  };
  async function play(mutate = () => {}) {
    const events=[];
    const staged=new Map();
    let captureIndex=0;
    let now=0;
    const execute=checkedR18Invoker(phase=>packages[phase], ({phase,id,entryFile,encoded}) => {
      events.push(id);
      const script=Buffer.from(encoded,'base64').toString('utf16le');
      const table=JSON.parse(fs.readFileSync(path.join(packages[phase].root,'call-table.json')));
      assert.equal(table.calls[id].entryFile,entryFile);
      assert(script.includes(table.manifestSha256));
      assert(script.includes('CHECKED_WRAPPER_SHA256_DIFFERS'));
      if (id==='capture') return {complete:true,index:captureIndex++,workspaceId};
      if (id==='review') assert(staged.has('step03-current-scan-valid.json'));
      if (id==='snapshot') assert(staged.has('step03-resolve-valid.json'));
      if (id==='resolve' && events.filter(event=>event==='resolve').length===1) return {status:'RESOLVE_PENDING'};
      const report=structuredClone(statuses[id]);
      mutate(id,report);
      return report;
    });
    const promise=runR18SingleMaterialStep03({
      invoke:execute, prepareChain:id=>assert.equal(id,workspaceId),
      readEvidence:report=>({captureBytes:[scanEvidence,resolveEvidence,snapshotEvidence][report.index],settledBytes}),
      audit, stageProof:(name,bytes)=>{
        assert(!staged.has(name));
        staged.set(name, JSON.parse(bytes));
        return {name,sha256:sha(bytes)};
      }, clock:()=>now, pause:ms=>{now+=ms},
    });
    return {promise,events,staged};
  }
  const success=await play();
  const result=await success.promise;
  assert.deepEqual(success.events,['admission','start','create','import','verifyImport','parse','observeParse','exportSettled',
    'categories','detect','recognize','capture','review','group','resolve','resolve','capture','snapshot','capture']);
  assert.deepEqual([result.step3Pass,result.fullR4Allowed,result.ocrAllowed,result.verification.completion.documents],[true,false,false,1]);
  assert.equal(result.verification.completion.undecided,4);
  assert.equal(success.staged.size,2);

  for (const where of ['categories','detect','review','group','resolve','snapshot']) {
    const broken=await play((id,report)=>{if(id===where) report.status='SUBMISSION_UNKNOWN'});
    await assert.rejects(broken.promise,new RegExp('R18_FAILED_'+where.toUpperCase()));
    assert.equal(broken.events.at(-1),where);
    assert.equal(broken.events.filter(id=>id===where).length,where==='resolve'?2:1);
  }
  const changed=await play((id,report)=>{if(id==='resolve') report.resolveSha256='0'.repeat(64)});
  await assert.rejects(changed.promise,/R18_CURRENT_RESOLVE_AUDIT_FAILED/u);
  assert(!changed.events.includes('snapshot'));
  await assert.rejects(checkedR18Invoker(phase=>packages[phase],()=>assert.fail('called transport'))('chain','step04'),/R18_UNDECLARED_CALL/u);
});
