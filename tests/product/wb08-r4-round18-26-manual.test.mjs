import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { transition } from '../../artifacts/WB-08/r4-round18-20261123-26/checks.mjs';

const runner = run => fileURLToPath(new URL(`../../artifacts/WB-08/r4-round18-20261123-${run}/payload/runner/`, import.meta.url));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const windows = process.platform === 'win32';

test('the host advances manual actions only after matching UI readback', () => {
  const intent = { status: 'INVOKED' };
  const plan = { status: 'SUBMITTED_PLAN_ONLY', intent, readback: {
    ready: true, headingCount: 1, summaryCount: 1, materialItemCount: 1,
    materialItemMatches: true, applyEnabled: true, manualAlertCount: 0,
  } };
  const applied = { status: 'SUBMITTED', intent, readback: { ruleRowCount: 1, manualAlertCount: 0 } };
  const withdrawn = { ...applied, readback: { ...applied.readback, ruleAlreadyWithdrawn: true, withdrawButtonCount: 0 } };
  for (const [stage, report, wrong] of [
    ['step04-manual-plan', plan, { materialItemMatches: false }],
    ['step04-manual-apply', applied, { ruleRowCount: 2 }],
    ['step04-manual-revoke', withdrawn, { withdrawButtonCount: 1 }],
  ]) {
    assert.equal(transition(stage, report), 'advance');
    assert.throws(() => transition(stage, { ...report, readback: undefined }));
    assert.throws(() => transition(stage, { ...report, readback: { ...report.readback, ...wrong } }));
  }
});

function runPs(body, run = '26') {
  const source = String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1){throw 'POWERSHELL_51_REQUIRED'}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$RunDir=${quote(runner(run))}
foreach($file in 'controls.ps1','review-ui.ps1','step4-ui.ps1','fault.ps1'){
    $tokens=$null;$errors=$null
    $ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText((Join-Path $RunDir $file),[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
    if($errors.Count){throw "RUNNER_PARSE_FAILED $file"}
    foreach($fn in $ast.FindAll({param($item) $item -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){
        . ([scriptblock]::Create($fn.Extent.Text))
    }
}
$stepProgress=@{phase='manual-readback';readbackFacts=@{}}
${body}`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 22000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return JSON.parse(result.stdout);
}

function syntheticManualInput() {
  const text = '012345678901234567890123456林示例。';
  const documentId = 'fixture';
  const request = { documentId, start: 27, end: 30, categoryId: 'name', scope: 'this-occurrence', token: '【姓名99】' };
  const engine = spawnSync('.runtime/python/python.exe', ['-B', 'tools/review/manual_harness.py', 'plans'], {
    input: JSON.stringify({ requests: [{ id: 'fixture', materials: [{ documentId, text }], steps: [
      { op: 'draft' }, { op: 'plan', request }, { op: 'add', request }, { op: 'draft' },
      { op: 'revoke', ruleId: 'rule-000001' }, { op: 'draft' },
    ] }] }), encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(engine.status, 0, engine.stderr);
  const results = JSON.parse(engine.stdout).results[0].results;
  assert.deepEqual(results.map(step => step.error), Array(6).fill(null));
  const [initial, plan, , applied, , withdrawn] = results;
  assert.equal(plan.plan.stats.redactedCharacterCount, 3);
  const panes = [['findings', 'internal'], ['source', 'internal'], ['redacted', 'agent']]
    .map(([paneId, audience]) => ({ paneId, audience, title: paneId, state: 'rendered', refusalCode: null, blockingRowIds: [] }));
  const preview = { previewVersion: 'sensitive-preview-v1', reviewVersion: 'sensitive-review-v1',
    resolutionVersion: 'sensitive-resolution-v1', layout: 'full', columns: 3, publishable: true, panes,
    documents: [{ documentId, source: { text, length: text.length, occurrences: [] }, agent: { text, length: text.length, spans: [] } }],
    stats: { documentCount: 1, documentWithOccurrencesCount: 0, occurrenceCount: 0, placedCount: 0, blockingCount: 0,
      agentDocumentCount: 1, substitutedCharacterCount: 0 } };
  return { initial: initial.draft, plan: plan.plan, preview, applied: applied.draft, withdrawn: withdrawn.draft };
}

test('PowerShell 5.1 reads through a pending manual plan and keeps only safe diagnostic fields', { skip: !windows }, () => {
  const result = runPs(String.raw`
$config=@{steps=@(@{id='step04-manual-plan'})}
$probe=@{reads=0;refuse=$false;readyAfter=3}
function Get-R18Area { 'synthetic workbench' }
function Get-R18ManualPlanFacts {
    $probe.reads++
    @{ready=($probe.reads -ge $probe.readyAfter);manualAlertCount=[int]$probe.refuse;
       noPlanHeadingCount=1;applyEnabled=$false;caseText='PRIVATE-SYNTHETIC'}
}
$facts=Wait-R18ManualPlan 1000
$reads=$probe.reads
$probe.refuse=$true
try {$null=Wait-R18ManualPlan 1000;throw 'TEST_EXPECTED_REFUSAL'}
catch {$refusal=Get-R18StepFault $_ 'step04-manual-plan'}
$probe.refuse=$false
$probe.readyAfter=[int]::MaxValue
try {$null=Wait-R18ManualPlan 200;throw 'TEST_EXPECTED_TIMEOUT'}
catch {$timedOut=Get-R18StepFault $_ 'step04-manual-plan'}
@{ready=$facts.ready;reads=$reads;refusal=$refusal;timeout=$timedOut} | ConvertTo-Json -Depth 8 -Compress
`);
  assert.equal(result.ready, true);
  assert.equal(result.reads, 3);
  assert.deepEqual([result.refusal.phase, result.refusal.code, result.refusal.readbackDiagnostics.manualAlertCount],
    ['manual-readback', 'R18_MANUAL_PRODUCT_REFUSED', 1]);
  assert.deepEqual([result.timeout.phase, result.timeout.code, result.timeout.readbackDiagnostics.noPlanHeadingCount],
    ['manual-readback', 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE', 1]);
  assert.equal(result.timeout.readbackDiagnostics.applyEnabled, false);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-SYNTHETIC|caseText/u);
});

const chromiumProbe = { skip: !windows || process.env.WB08_RUN_R426_UIA !== '1', timeout: 43000 };

async function probeWorkbench(mode, verify) {
    const input = syntheticManualInput();
    const electron = (await import('electron')).default;
    const prefix = join(realpathSync(tmpdir()), 'wb08-r426-manual-');
    const dir = mkdtempSync(prefix);
    writeFileSync(join(dir, 'input.json'), JSON.stringify(input));
    const script = fileURLToPath(new URL('fixtures/wb08-r4-round18-26-chromium.cjs', import.meta.url));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [script, dir, mode], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let details = '';
    child.stderr.setEncoding('utf8').on('data', value => { details += value; });
    const exited = new Promise(resolve => child.once('exit', resolve));
    const signal = () => writeFileSync(join(dir, 'done'), '');
    try {
      const ownerPath = join(dir, 'owner.json');
      for (let i = 0; i < 180 && !existsSync(ownerPath) && child.exitCode === null; i++) await delay(60);
      assert.ok(existsSync(ownerPath), details);
      const owner = JSON.parse(readFileSync(ownerPath, 'utf8'));
      assert.equal(owner.pid, child.pid);
      assert.match(owner.chromium, /^152\./u);
      assert.deepEqual(owner.prepared, { planEnabled: true, applyEnabled: false });
      const scope = String.raw`
function Get-R18Main { [Windows.Automation.AutomationElement]::FromHandle([intptr]${owner.handle}) }
function Get-R18MaterialId { 'fixture' }
$root=Get-R18Area '选择原文并先看影响范围' (Get-R18Main)
function Get-FixtureButton([string]$Label) {
    @(Get-R18TypedNodes $root ([Windows.Automation.ControlType]::Button)|Where-Object {$_.Current.Name -ceq $Label})[0]
}
`;
      let result, failure;
      try { result = await verify(scope, owner); }
      catch (error) { failure = error; }
      signal();
      assert.equal(await exited, 0, details);
      const renderer = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
      if (failure) {
        failure.message += ' renderer=' + JSON.stringify(renderer);
        throw failure;
      }
      return { result, renderer };
    } finally {
      if (child.exitCode === null) { signal(); await exited; }
      const resolved = realpathSync(dir);
      assert(resolved === dir && resolved.startsWith(prefix) && !resolved.slice(prefix.length).includes(sep));
      rmSync(resolved, { recursive: true, force: true });
    }
}

test('Chromium 152 exposes the real offscreen manual workbench plan, apply and withdrawal', chromiumProbe, async t => {
    const { renderer } = await probeWorkbench('accept', (scope, owner) => {
      const old = runPs(scope + String.raw`
$timer=[Diagnostics.Stopwatch]::StartNew()
(Get-FixtureButton '查看影响范围').GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
try {Wait-R18PlanReadback {Get-R18ManualPlanFacts $root} 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE';$code='PASS'}
catch {$code=$_.Exception.Message}
$facts=Get-R18ManualPlanFacts $root
@{facts=$facts;code=$code;elapsedMs=$timer.ElapsedMilliseconds;applyEnabled=(Get-FixtureButton '确认并写入规则').Current.IsEnabled} | ConvertTo-Json -Depth 8 -Compress
`, '25');
      assert.equal(old.code, 'R18_MANUAL_PLAN_NOT_ONE_OCCURRENCE', JSON.stringify(old));
      assert.equal(old.facts.headingCount, 0);
      assert.equal(old.applyEnabled, false);
      const current = runPs(scope + String.raw`
$null=Wait-R18ManualPlan 9000
$facts=Wait-R18UiRead {
    $sample=Get-R18ManualPlanFacts $root
    if($sample.ready -and $sample.headingOffscreen){$sample}
} 'PLAN_NOT_READABLE_OFFSCREEN' 2500
$wrong=Get-R18ManualPlanFacts $root 'foreign'
$activeBefore=Find-R18ManualWithdrawal $root 'rule-000001'
(Get-FixtureButton '确认并写入规则').GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
$written=Wait-R18ManualApplied 'fixture' 5000
$active=Find-R18ManualWithdrawal $root 'rule-000001'
if(!$active.target){throw "ACTIVE_RULE_NOT_BOUND $($active.facts | ConvertTo-Json -Compress)"}
$active.target.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
$withdrawn=Wait-R18ManualWithdrawn 'rule-000001' 5000
@{plan=$facts;wrong=$wrong;written=$written;active=$active.facts;before=$activeBefore.facts;withdrawn=$withdrawn} |
    ConvertTo-Json -Depth 8 -Compress
`);
      assert.deepEqual([current.plan.headingCount, current.plan.summaryCount, current.plan.materialItemCount,
        current.plan.headingOffscreen, current.plan.materialItemMatches, current.plan.ready], [1, 1, 1, true, true, true]);
      assert.equal(current.wrong.ready, false);
      assert.equal(current.wrong.materialItemMatches, false);
      assert.equal(current.before.ruleRowCount, 0);
      assert.equal(current.written.ruleRowCount, 1);
      assert.deepEqual(current.active, { ruleRowCount: 1, withdrawButtonCount: 1, ruleAlreadyWithdrawn: false, withdrawEnabled: true });
      assert.deepEqual(current.withdrawn, { ruleRowCount: 1, withdrawButtonCount: 0, ruleAlreadyWithdrawn: true,
        withdrawEnabled: false, manualAlertCount: 0 });
      t.diagnostic('Chromium ' + owner.chromium + ', R4-25 timed out after ' + old.elapsedMs +
        ' ms with zero headings; R4-26 read the offscreen plan and observed one apply and one withdrawal.');
    });
    assert.deepEqual(renderer, {
      calls: ['manual.state', 'review.preview', 'manual.plan', 'manual.apply', 'manual.revoke'], withdrawn: true,
    });
});

test('Chromium 152 reports a real renderer manual plan refusal without a write', chromiumProbe, async () => {
  const { result, renderer } = await probeWorkbench('refuse', scope => runPs(scope + String.raw`
$config=@{steps=@(@{id='step04-manual-plan'})}
(Get-FixtureButton '查看影响范围').GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
try {$null=Wait-R18ManualPlan 2500;throw 'TEST_EXPECTED_REFUSAL'}
catch {
    $fault=Get-R18StepFault $_ 'step04-manual-plan'
    $fault | ConvertTo-Json -Depth 8 -Compress
}
`));
  assert.equal(result.code, 'R18_MANUAL_PRODUCT_REFUSED', JSON.stringify({ result, renderer }));
  assert.equal(result.readbackDiagnostics.manualAlertCount, 1);
  assert.equal(result.readbackDiagnostics.applyEnabled, false);
  assert.doesNotMatch(JSON.stringify(result), /PROBE_REFUSAL|合成探针拒绝/u);
  assert.deepEqual(renderer, { calls: ['manual.state', 'review.preview', 'manual.plan'], withdrawn: false });
});
