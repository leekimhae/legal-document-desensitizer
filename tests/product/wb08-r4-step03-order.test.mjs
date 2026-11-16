import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const scripts = path.join(root, 'tools/wb08/r4-step03/scripts');
const frozen = path.join(root, 'artifacts/WB-08/r4-full-candidate-20261113/full12-20261115-01/tool-preparation/stopped-tools-snapshot/r4-full12-review');
const workspaceId = '12345678-1234-1234-1234-123456789abc';
const digest = 'a'.repeat(64);
const quote = value => `'${value.replaceAll("'", "''")}'`;
const cases = [
  { name: 'valid preparation reads review data once before checking initial grouping', action: 'load', expected: ['page:复核结果', 'button:读取本案复核数据'], status: 'GROUP_PREPARATION_VIEW_ONLY' },
  { name: 'missing scan proof blocks all navigation', action: 'load', proof: 'missing', expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=before03/u },
  { name: 'changed active scan blocks all navigation', action: 'load', activeDigest: 'b'.repeat(64), expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=before03/u },
  { name: 'wrong workspace scan proof blocks all navigation', action: 'load', proof: 'wrong-case', expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=before03/u },
  { name: 'disabled read control is BLOCKED by the shared gate', action: 'load', read: 'disabled', expected: ['page:复核结果'], status: 'BLOCKED' },
  { name: 'duplicate read control is BLOCKED by the shared gate', action: 'load', read: 'duplicate', expected: ['page:复核结果'], status: 'BLOCKED' },
  { name: 'offscreen read control is positioned before preparation', action: 'load', read: 'offscreen', expected: ['page:复核结果', 'button:读取本案复核数据'], status: 'GROUP_PREPARATION_VIEW_ONLY' },
  { name: 'missing group control cannot become preparation success after a wait', action: 'load', group: 'missing', expected: ['page:复核结果', 'button:读取本案复核数据'], status: 'BLOCKED' },
  { name: 'disabled group control blocks preparation', action: 'load', group: 'disabled', expected: ['page:复核结果', 'button:读取本案复核数据'], status: 'BLOCKED' },
  { name: 'wrong preparation wording blocks preparation', action: 'load', group: 'wrong-state', expected: ['page:复核结果', 'button:读取本案复核数据'], status: 'BLOCKED' },
  { name: 'generation requires saved preparation evidence', action: 'generate', prepared: 'missing', expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=generate-preflight/u },
  { name: 'generation rejects evidence from a different phase', action: 'generate', prepared: 'wrong-phase', expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=generate-preflight/u },
  { name: 'generation rejects evidence from a different source', action: 'generate', prepared: 'wrong-source', expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=generate-preflight/u },
  { name: 'generation rejects a changed scan head', action: 'generate', activeDigest: 'b'.repeat(64), expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=generate-preflight/u },
  { name: 'generation requires a currently enabled group control', action: 'generate', group: 'disabled', expected: [], status: 'BLOCKED' },
  { name: 'generation invokes once and never claims snapshot availability', action: 'generate', expected: ['button:生成初始跨文件分组'], status: 'SUBMITTED_REQUIRES_RESOLVE_AUDIT' },
  { name: 'existing resolve stops generation for independent audit', action: 'generate', resolve: true, expected: [], status: 'EXISTING_RESOLVE_REQUIRES_AUDIT' },
  { name: 'existing generation intent is observe-only', action: 'generate', intent: true, expected: [], error: /R4_TOOL_FLOW_ERROR.*phase=generate-preflight/u },
];

function invoke(engine, scenario, t) {
  const folder = mkdtempSync(path.join(tmpdir(), 'wb08-step03-order-'));
  t.after(() => {
    const absolute = path.resolve(folder);
    assert.equal(path.dirname(absolute), path.resolve(tmpdir()));
    assert.ok(path.basename(absolute).startsWith('wb08-step03-order-'));
    rmSync(absolute, { recursive: true, force: true });
  });
  const proof = {
    run: 'full12-20261115-01', status: 'CURRENT_SCAN_VALID', valid: true,
    workspaceId: scenario.proof === 'wrong-case' ? '00000000-0000-0000-0000-000000000000' : workspaceId,
    scanContainerSha256: digest,
    sourceBindings: Array.from({ length: 6 }, (_, i) => ({ documentId: `material_${i}`, textSha256: digest, textLength: 20 })),
  };
  if (scenario.proof !== 'missing') writeFileSync(path.join(folder, 'step03-current-scan-valid.json'), JSON.stringify(proof));
  copyFileSync(path.join(frozen, 'step03-assertions.ps1'), path.join(folder, 'step03-assertions.ps1'));
  // Use the actual shared helper. Unit fixtures meet a deterministic zero-time
  // observation budget; production keeps its bounded 30-second default.
  writeFileSync(path.join(folder, 'group-preparation.ps1'), '\uFEFF' + readFileSync(path.join(scripts, 'group-preparation.ps1'), 'utf8') + `
$script:FixtureActualComplete=\${function:Complete-R12GroupPreparation}
function Complete-R12GroupPreparation([string]$PreparationSource,$ReadSubmission=$null,$ReadContext=$null,[int]$MaxWaitSeconds=30){
 & $script:FixtureActualComplete -PreparationSource $PreparationSource -ReadSubmission $ReadSubmission -ReadContext $ReadContext -MaxWaitSeconds 0
}
`, 'utf8');
  writeFileSync(path.join(folder, 'scenario.json'), JSON.stringify(scenario));
  writeFileSync(path.join(folder, 'review-ui.ps1'), '\uFEFF' + `
$script:Events=[Collections.Generic.List[string]]::new()
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
$script:Stage=if($script:Scenario.action -ceq 'generate'){'loaded'}else{'02'}
function Get-R12Scope {
 [pscustomobject]@{workspaceId='${workspaceId}';product=[pscustomobject]@{mainPid=6100};materials=@(0..5|ForEach-Object {[pscustomobject]@{materialId=('material_'+$_)}})}
}
function Assert-R12ActiveCase {Get-R12Scope}
function Get-R12View {
 $read=[ordered]@{name='读取本案复核数据';type='Button';enabled=($script:Scenario.read -cne 'disabled');offscreen=($script:Scenario.read -ceq 'offscreen')}
 $rows=@($read)
 if($script:Scenario.read -ceq 'duplicate'){$rows+=@($read)}
 if($script:Stage -ceq 'loaded'){
  if($script:Scenario.group -cne 'missing'){$rows+=@([ordered]@{name='生成初始跨文件分组';type='Button';enabled=($script:Scenario.group -cne 'disabled');offscreen=$false})}
  $wording=if($script:Scenario.group -ceq 'wrong-state'){'分组尚未确认'}else{'识别已有结果，尚无可读取的分组回执。'}
  $rows+=@([ordered]@{name=$wording;type='Text';enabled=$true;offscreen=$false})
 }
 [ordered]@{workspaceId='${workspaceId}';rows=$rows;errors=@('原始自动snapshot诊断（SENSITIVE_REVIEW_INPUT_INVALID）')}
}
function Get-R12ViewUntil([scriptblock]$Predicate,[int]$Seconds=35) {Get-R12View}
function Wait-R12Control([string]$Pattern,[string]$Type='Button',[int]$Seconds=20) {[ordered]@{name=$Pattern.Trim('^','$')}}
function Invoke-R12Page([string]$Label){$script:Events.Add(('page:'+$Label));$script:Stage='03';[ordered]@{page=$Label}}
function Invoke-R12Button([string]$Pattern,[string]$ActionId,[string]$Area='',[scriptblock]$BeforeInvoke){
 $button=$Pattern.Trim('^','$');$targets=@((Get-R12View).rows|Where-Object {$_.type-ceq'Button'-and$_.name-ceq$button})
 if($targets.Count-ne1-or!$targets[0].enabled){return [ordered]@{status='BLOCKED';submitted=$false;step3Pass=$false;snapshotValidated=$false}}
 if($BeforeInvoke){$null=& $BeforeInvoke (Get-R12Scope)}
 $script:Events.Add(('button:'+$button))
 $event=[ordered]@{utc='2026-11-16T12:32:55Z';actionId=$ActionId;control=$button;workspaceId='${workspaceId}'}
 $stream=[IO.File]::Open((Join-Path $RunDir ($ActionId+'.intent.json')),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes(($event|ConvertTo-Json));$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
 if($button -ceq '读取本案复核数据'){$script:Stage='loaded'}
 [ordered]@{status='INVOKED';submitted=$true;canInvoke=$true;actionId=$event.actionId;control=$event.control;workspaceId=$event.workspaceId;intent=$event}
}
function Resolve-R4VisibleButton([string]$Pattern,[scriptblock]$FindTarget,[int]$MaxAttempts=2){
 $ready=$script:Scenario.group-cnotin@('missing','disabled')
 [ordered]@{canInvoke=$ready;diagnostic=@{status=$(if($ready){'READY'}else{'BLOCKED'});reason='FIXTURE_GROUP_POSITION';snapshot=@{main=@{processId=6100};target=@{processId=6100}}}}
}
`, 'utf8');
  writeFileSync(path.join(folder, 'round-bindings.ps1'), `
function Read-R12ActiveResource([string]$Resource){
 if($Resource -ceq 'scan'){[pscustomobject]@{sha256='${scenario.activeDigest ?? digest}'};return}
 if($Resource -ceq 'resolve' -and $script:Scenario.resolve){[pscustomobject]@{sha256='${digest}'};return}
 throw ('R12_NO_ACTIVE_RESOURCE '+$Resource)
}
`);
  const prepared = {
    phase: scenario.prepared === 'wrong-phase' ? 'complete' : 'group-preparation',
    source: scenario.prepared === 'wrong-source' ? 'other.ps1' : 'load-review.ps1',
    status: 'GROUP_PREPARATION_VIEW_ONLY', workspaceId, scanContainerSha256: digest,
    readIntent: { actionId: 'step03-review-data-read', control: '读取本案复核数据', workspaceId },
    step3Pass: false, snapshotValidated: false,
  };
  if (scenario.action === 'generate' && scenario.prepared !== 'missing') {
    writeFileSync(path.join(folder, 'step03-group-preparation.json'), JSON.stringify(prepared));
    writeFileSync(path.join(folder, 'step03-review-data-read.intent.json'), JSON.stringify(prepared.readIntent));
  }
  if (scenario.intent) writeFileSync(path.join(folder, 'step03-initial-groups.intent.json'), '{}');
  if (scenario.resolve) {
    const successors = path.join(folder, 'CaseRedactor/workspaces', workspaceId, '04_审计与恢复/state-v2/resolve/successors');
    mkdirSync(successors, { recursive: true });
    writeFileSync(path.join(successors, `next-${digest}.json`), '{}');
  }
  const file = scenario.action === 'load' ? 'load-review.ps1' : 'generate-groups-once.ps1';
  const entry = path.join(scripts, file);
  const harness = path.join(folder, 'harness.ps1');
  const result = path.join(folder, 'result.json');
  writeFileSync(harness, '\uFEFF' + `
$ErrorActionPreference='Stop'
$RunDir=${quote(folder)};$env:LOCALAPPDATA=$RunDir
# The formal guest uses PS5.1, which preserves JSON timestamp strings. Newer
# host pwsh defaults to DateTime conversion; model the guest wire types here.
if((Get-Command ConvertFrom-Json).Parameters.ContainsKey('DateKind')){
 function ConvertFrom-Json {param([Parameter(ValueFromPipeline)][string]$InputObject) process {Microsoft.PowerShell.Utility\\ConvertFrom-Json -InputObject $InputObject -DateKind String}}
}
$script:Scenario=[IO.File]::ReadAllText((Join-Path $RunDir 'scenario.json'))|ConvertFrom-Json
$record=[ordered]@{ok=$false;output=$null;error=$null;events=@();prepared=$null}
try{$record.output=@(& ([scriptblock]::Create([IO.File]::ReadAllText(${quote(entry)}))));$record.ok=$true}catch{$record.error=$_.Exception.Message}
if(Get-Variable Events -Scope Script -ErrorAction SilentlyContinue){$record.events=@($script:Events.ToArray())}
$preparation=Join-Path $RunDir 'step03-group-preparation.json'
if([IO.File]::Exists($preparation)){$record.prepared=[IO.File]::ReadAllText($preparation)|ConvertFrom-Json}
[IO.File]::WriteAllText(${quote(result)},($record|ConvertTo-Json -Depth 32),[Text.UTF8Encoding]::new($false))
`, 'utf8');
  const run = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', harness], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return JSON.parse(readFileSync(result, 'utf8'));
}

for (const engine of ['powershell.exe', 'pwsh.exe']) {
  for (const scenario of cases) {
    test(`${engine}: ${scenario.name}`, { skip: process.platform !== 'win32' }, t => {
      const result = invoke(engine, scenario, t);
      assert.deepEqual(result.events, scenario.expected);
      if (scenario.error) {
        assert.equal(result.ok, false);
        assert.match(result.error, scenario.error);
        assert.match(result.error, /source=(?:load-review|generate-groups-once)\.ps1/u);
      } else {
        assert.equal(result.ok, true, result.error);
        const output = result.output.at(-1);
        assert.equal(output.status, scenario.status);
        assert.equal(output.step3Pass, false);
        assert.equal(output.snapshotValidated, false);
        if (scenario.action === 'load' && scenario.status === 'GROUP_PREPARATION_VIEW_ONLY') {
          assert.equal(result.prepared.phase, 'group-preparation');
          assert.equal(result.prepared.source, 'load-review.ps1');
          assert.ok(result.prepared.rawDiagnostics.some(value => value.includes('原始自动snapshot诊断')));
        } else if (scenario.action === 'load' && scenario.status === 'BLOCKED') {
          assert.equal(result.prepared, null);
        }
      }
    });
  }
}
