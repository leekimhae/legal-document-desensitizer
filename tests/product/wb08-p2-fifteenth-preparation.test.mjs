import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {mirrorArchivedBuild} from './fixtures/wb08-p2-archived-build.mjs';
import * as prepare from '../../artifacts/WB-08/p2-fifteenth-20261120/local-tools/prepare.mjs';
import * as network from '../../artifacts/WB-08/p2-fifteenth-20261120/local-tools/network.mjs';

const artifactRoot = path.resolve('artifacts/WB-08');
const root = path.join(artifactRoot, 'p2-fifteenth-20261120');
const previous = path.join(artifactRoot, 'p2-fourteenth-20261120');
const previousRun = 'p2-readiness-diag-20261120-14';
const previousTools = path.join(previous, previousRun, 'tools');
const run = 'p2-readiness-diag-20261120-15';
const task = 'WB08-P2-READINESS-DIAG-20261120-15';
const guestBase = String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const guestRoot = path.win32.join(guestBase, run);
const outputRoot = String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261120-15`;
const networkRoot = path.win32.join(guestBase, 'p2-fifteenth-network-precheck-20261120-15');
const networkTask = 'WB08-P2-FIFTEENTH-NETWORK-20261120-15';
const recorderCommit = 'b90849b3085ecb4a7cf27920872245ff3c10b2d9';
const manifestSha256 = '309bdc39846337e6af37d5a03eaf472f1b9ddca227968e4abd6b7488e6bbb8dd';
const p1Sha256 = '6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850';
const sourcePins = {
  'recorder.ps1':'ea0aa0d776ea93c5c9a992df42d12702b0fe2eda694d1b634c8a70f57efe7e03',
  'runner.ps1':'40e7fe69ffc85a98edf3aa9bee47b4e44e653f692a7df29a59ac0b386fdbb9dc',
  'provider.ps1':'8a73e055694344bb890bd5680404103454c92a2c4200df4665a12f83320a1bbe',
  'query-pin.cs':'6b7114880887caac55c6cc397aa9d3a7e83a4f74651bf0cef4513573218dad32',
  'native-entry.ps1':'9f60f7e7933618f779a78417b2e3d86902a13ed2b9ccd8881f132320c6d319bb',
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const node = args => spawnSync(process.execPath, args, {encoding:'utf8', timeout:15000, windowsHide:true});

function fixture(t) {
  const copy = mirrorArchivedBuild(t, root, run, [previous], []);
  for (const name of Object.keys(sourcePins)) {
    const bytes = execFileSync('git', ['cat-file', 'blob', `${recorderCommit}:tools/wb08/p2-recorder/${name}`],
      {windowsHide:true});
    fs.writeFileSync(path.join(copy.recorderTools, name), bytes);
  }
  return copy;
}

test('the prepared audit reproduces the deployed closure without changing the execution archive', t => {
  const actual = prepare.snapshotTrees([root]);
  const {mirror, script} = fixture(t);
  const before = prepare.snapshotTrees([mirror]);
  const files = before.files.map(row => path.relative(mirror, row.path).split(path.sep).join('/')).sort();
  assert.deepEqual(files, ['build.mjs', 'local-tools/diagnose.ps1', 'local-tools/driver.mjs',
    'local-tools/network.mjs', 'local-tools/prepare.mjs', 'local-tools/transport.mjs']);
  const result = node([script, 'audit-inputs']);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout), {
    run, sources:13, protectedRoots:52, protectionPaths:905, flatEvidenceFiles:10, p1Sha256,
    recorderSha256:sourcePins['recorder.ps1'], runnerSha256:sourcePins['runner.ps1'],
    providerSha256:sourcePins['provider.ps1'], queryPinSha256:sourcePins['query-pin.cs'],
    nativeEntrySha256:sourcePins['native-entry.ps1'], recorderCommit, manifestSha256,
    fourteenthManifestSha256:'b1421a86cf7a38c900d49fa1b4cb6128c3345df5d15c6cbe9ec882d4f3451a6b',
    fourteenthArchiveFiles:109,
    fourteenthArchiveSha256:'db8b942ef12c400ff2902996283c14e76331dbb47c1744e15129d9a9cc0495d8',
    vmActions:0,
  });
  assert.equal(prepare.verifyClosure(path.join(root, run, 'tools')).manifestSha256, manifestSha256);
  const denied = node([script, 'build']);
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /ENOENT[^\n]*authorization\.json/u);
  assert.deepEqual(prepare.snapshotTrees([mirror]), before);
  assert.deepEqual(prepare.snapshotTrees([root]), actual);
});

test('the new scope appends three roots and retains the offline session and one-shot budget', async t => {
  const {auditInputs} = await fixture(t).load();
  const {config, sources} = auditInputs();
  const prior = read(path.join(previousTools, 'config.json'));
  const roots = [...prior.protection.additionalRoots, prior.guestRoot, prior.outputRoot, networkRoot];
  assert.equal(prior.protection.additionalRoots.length, 49);
  assert.equal(new Set(roots).size, 52);
  assert.deepEqual(prepare.protectedRoots, roots);
  assert.deepEqual(config, {...prior, run, guestRoot, outputRoot,
    protection:{...prior.protection, additionalRoots:roots}});
  assert.deepEqual(config.budget, {maxStarts:1, maxSamples:1});
  assert.equal(config.protection.flatEvidenceFiles.length, 10);
  assert.deepEqual(config.recorder, {pollMs:20, maxGapMs:100, maxCallMs:100, maxCaptureMs:1500,
    maxFrames:50, maxPins:32, maxRecords:200});
  assert.deepEqual([network.run, network.guestRoot, network.task], [run, networkRoot, networkTask]);
  for (const drift of [{run:previousRun}, {guestRoot:prior.guestRoot},
    {outputRoot:prior.outputRoot}, {recorder:{...config.recorder,maxGapMs:101}}]) {
    assert.throws(() => prepare.diagnosticInputs({config:{...config,...drift}, sources}), /P2_SCOPE/u);
  }
});

test('the fourteen-member manifest binds the fix commit and the four inherited originals', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const {config, sources, manifestSha256:auditedSha} = auditInputs();
  const {manifestBytes} = prepare.diagnosticInputs({config, sources});
  const manifest = JSON.parse(manifestBytes);
  const previousManifest = read(path.join(previousTools, 'manifest.json'));
  assert.equal(prepare.recorderCommit, recorderCommit);
  assert.equal(manifest.run, run);
  assert.equal(auditedSha, manifestSha256);
  assert.equal(prepare.digest(manifestBytes), manifestSha256);
  assert.equal(manifest.files.length, 14);
  const byName = new Map(manifest.files.map(row => [row.name,row]));
  for (const [name, sha256] of Object.entries(sourcePins)) {
    const file = path.join(copy.recorderTools, name);
    const original = fs.readFileSync(file);
    assert.equal(sources.find(row => row.name === name).source, file);
    assert.equal(prepare.digest(original), sha256);
    assert.equal(byName.get(name).sha256, sha256);
    fs.appendFileSync(file, '\n');
    assert.throws(auditInputs, {message:'P2_INPUT_PIN ' + name});
    fs.writeFileSync(file, original);
  }
  for (const name of ['readiness.ps1', 'entry.ps1', 'process-snapshot.cs', 'window-metadata.cs']) {
    const inherited = sources.find(row => row.name === name).source;
    assert.equal(inherited, path.join(copy.artifactRoot, path.basename(previous), previousRun, 'tools', name));
    assert.deepEqual(byName.get(name), previousManifest.files.find(row => row.name === name));
    if (name !== 'readiness.ps1') {
      const frozen = execFileSync('git', ['cat-file', 'blob', `${recorderCommit}:tools/wb08/p2-recorder/${name}`],
        {windowsHide:true});
      assert.deepEqual(fs.readFileSync(inherited), frozen);
    }
  }
  assert.equal(byName.get('readiness.ps1').sha256, p1Sha256);
});

test('the audit rejects closeout edits, other archival edits and additional files', async t => {
  const copy = fixture(t);
  const {auditInputs} = await copy.load();
  const archive = path.join(copy.artifactRoot, path.basename(previous));
  const pinned = ['manual-close-confirmation.json', ...['task.xml','completed-task-cleanup.json','result.json',
    'close-proof.json'].map(name => `${previousRun}/received/${name}`), `${previousRun}/tools/manifest.json`];
  for (const name of [...pinned, 'authorization.json']) {
    const file = path.join(archive, name);
    const original = fs.readFileSync(file);
    fs.appendFileSync(file, '\n');
    assert.throws(auditInputs, pinned.includes(name) ? /P2_FOURTEENTH_CLOSEOUT_PIN/u : /P2_FOURTEENTH_ARCHIVE_PIN/u);
    fs.writeFileSync(file, original);
  }
  fs.writeFileSync(path.join(archive, 'extra.json'), '{}');
  assert.throws(auditInputs, /P2_FOURTEENTH_ARCHIVE_COUNT/u);
});

test('Windows PowerShell parses the prepared tools and the guest validates the same 52 roots', async t => {
  const {auditInputs} = await fixture(t).load();
  const {config, sources} = auditInputs();
  for (const file of ['build.mjs', ...fs.readdirSync(path.join(root, 'local-tools'))
    .filter(name => name.endsWith('.mjs')).map(name => path.join('local-tools', name))]) {
    const result = node(['--check', path.join(root, file)]);
    assert.equal(result.status, 0, result.stderr || String(result.error));
  }
  const diagnose = sources.find(row => row.name === 'diagnose.ps1').source;
  const command = prepare.taskCommand(config, manifestSha256, prepare.digest(fs.readFileSync(diagnose)));
  assert.equal(command.taskName, task);
  assert.ok(command.bootstrap.includes(guestRoot) && command.bootstrap.includes(manifestSha256));
  const probe = network.createNetworkPrecheck().probeSource('a'.repeat(64));
  for (const value of [run, networkRoot, guestRoot, outputRoot]) assert.ok(probe.includes(value), value);
  const scripts = sources.filter(row => row.name.endsWith('.ps1')).map(({name,source}) =>
    ({name, text:fs.readFileSync(source, 'utf8')}));
  scripts.push({name:'bootstrap',text:command.bootstrap}, {name:'dispatch',text:command.script},
    {name:'cleanup',text:prepare.cleanupCommand(config, command)}, {name:'network-probe',text:probe},
    {name:'network-cleanup',text:prepare.rootTaskCleanupScript(networkTask, 'a'.repeat(64), networkRoot)});
  const parse = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true)
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
if($PSVersionTable.PSVersion.ToString() -notlike '5.1.*'){throw 'Windows PowerShell 5.1 required'}
foreach($row in ([Console]::In.ReadToEnd()|ConvertFrom-Json)){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ($row.name+': '+($errors -join '; '))}
 if($row.name-ceq'diagnose.ps1'){
  $roots=$ast.Find({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Get-P2FifteenthAdditionalRoots'},$true)
  . ([scriptblock]::Create($roots.Extent.Text))
 }
}
@{roots=@(Get-P2FifteenthAdditionalRoots)}|ConvertTo-Json
`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(parse, 'utf16le').toString('base64')], {
    input:JSON.stringify(scripts), encoding:'utf8', timeout:15000, windowsHide:true,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout.replace(/^\uFEFF/u, '')).roots, config.protection.additionalRoots);
});

function diagnosticFixture(body) {
  const quote = s => `'${s.replaceAll("'", "''")}'`;
  const diagnose = quote(path.join(root, 'local-tools', 'diagnose.ps1'));
  const readiness = quote(path.join(previousTools, 'readiness.ps1'));
  const input = `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${diagnose},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors)
if($errors.Count){throw ('FIXTURE_PARSE '+($errors -join '; '))}
foreach($f in $ast.EndBlock.Statements){if($f-is[Management.Automation.Language.FunctionDefinitionAst]){. ([scriptblock]::Create($f.Extent.Text))}}
. ([scriptblock]::Create((Get-P2ReadinessDefinitions ${readiness})))
${body}`;
  const bootstrap = '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);& ([scriptblock]::Create([Console]::In.ReadToEnd()))';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand',
    Buffer.from(bootstrap, 'utf16le').toString('base64')], {input, encoding:'utf8', timeout:15000, windowsHide:true});
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return JSON.parse(result.stdout.replace(/^\uFEFF/u, ''));
}

const uiaFixture = String.raw`
$metrics=@{name=0;value=0;snapshot=0;scan=0;claims=0;events=[Collections.Generic.List[string]]::new()}
$install='C:\fixture\app'
$anchor=[pscustomobject]@{mainPid=100;handle=[long]77;lineage=@(
 [pscustomobject]@{mainPid=101;role='IGNORE';argumentKind='CHROMIUM_CHILD'},
 [pscustomobject]@{mainPid=102;role='BOOTSTRAP';argumentKind='PORTABLE_START'},
 [pscustomobject]@{mainPid=103;role='CMD';argumentKind='START_PORTABLE'})}
function New-Element($process,$window,[switch]$Private){
 $track=$metrics
 $view=[pscustomobject]@{ProcessId=$process;ControlType=[pscustomobject]@{ProgrammaticName='ControlType.Edit'};FrameworkId='Chrome';
  ClassName='Chrome_RenderWidgetHostHWND';AutomationId='case-label';NativeWindowHandle=$window;IsEnabled=$true;IsOffscreen=$false;IsPassword=$false}
 if($Private){$view.ControlType.ProgrammaticName='ControlType.PRIVATE_CONTROL';$view.FrameworkId='PRIVATE_FRAMEWORK';$view.ClassName='PRIVATE_CLASS';$view.AutomationId='PRIVATE_ID'}
 $view|Add-Member ScriptProperty Name ({$track.name++;return ''}.GetNewClosure())
 $view|Add-Member ScriptProperty Value ({$track.value++;throw 'PRIVATE_VALUE_ACCESSED'}.GetNewClosure())
 [pscustomobject]@{Current=$view}
}
function New-Process([uint32]$id,[uint32]$parent,[string]$path){
 [pscustomobject]@{ProcessId=$id;ParentProcessId=$parent;ExecutablePath=$path}
}
$processes=@(
 (New-Process 100 102 'C:\fixture\app\runtime\electron\electron.exe'),
 (New-Process 101 100 'C:\fixture\app\runtime\electron\electron.exe'),
 (New-Process 102 103 'C:\fixture\app\runtime\electron\electron.exe'),
 (New-Process 103 4 'C:\Windows\System32\cmd.exe'),
 (New-Process 104 100 'C:\fixture\app\out\native\PathBroker.exe'),
 (New-Process 105 4 'C:\Windows\explorer.exe'),
 (New-Process 106 100 'C:\fixture\app-foreign\PRIVATE_IMAGE.exe')
)
`;

test('PID diagnostics classify lineage and live process matches and emit only allowlisted UIA metadata', () => {
  const result = diagnosticFixture(uiaFixture + String.raw`
$nodes=@((New-Element 105 0), (New-Element 100 77), (New-Element 101 88), (New-Element 102 0),
 (New-Element 103 0), (New-Element 104 0), (New-Element 106 0 -Private), (New-Element 999 0), (New-Element 'PRIVATE_PID' 0))
$tree=@{stage='NODE';failedIndex=0;enumeratedCount=$nodes.Count}
$read={$metrics.snapshot++;$processes}.GetNewClosure()
$diagnostic=Get-P2FifteenthPidDiffersDiagnostics $nodes $anchor $tree $install -ReadProcesses $read
@{diagnostic=$diagnostic;metrics=$metrics}|ConvertTo-Json -Depth 12
`);
  const {diagnostic, metrics} = result;
  assert.deepEqual([diagnostic.totalEnumerated, diagnostic.mainPidCount, diagnostic.differsCount,
    diagnostic.unreadablePidCount], [9, 1, 7, 1]);
  assert.deepEqual([metrics.snapshot, metrics.name, metrics.value], [1, 0, 0]);
  assert.deepEqual(diagnostic.differsNodes.map(row => [row.index, row.processId, row.classification,
    row.exeBasename, row.parentIsMain]), [
    [0,105,'SYSTEM_OR_FOREIGN_PROCESS','explorer.exe',false],
    [2,101,'LINEAGE_CHROMIUM_CHILD','electron.exe',true],
    [3,102,'LINEAGE_BOOTSTRAP_OR_CMD','electron.exe',false],
    [4,103,'LINEAGE_BOOTSTRAP_OR_CMD','cmd.exe',false],
    [5,104,'SAME_INSTALL_CHILD_PROCESS','PathBroker.exe',true],
    [6,106,'SYSTEM_OR_FOREIGN_PROCESS',null,true],
    [7,999,'PROCESS_UNRESOLVED',null,null],
  ]);
  assert.deepEqual(diagnostic.firstFailedNode, diagnostic.differsNodes[0]);
  assert.deepEqual(diagnostic.firstFailedNode, {index:0, processId:105, classification:'SYSTEM_OR_FOREIGN_PROCESS',
    exeBasename:'explorer.exe', parentIsMain:false, controlType:'ControlType.Edit', frameworkId:'Chrome',
    className:'Chrome_RenderWidgetHostHWND', automationId:'case-label', nativeWindowHandleRelation:'NONE',
    isEnabled:true, isOffscreen:false, isPassword:false});
  assert.equal(diagnostic.differsNodes[1].nativeWindowHandleRelation, 'DIFFERENT');
  assert.deepEqual(Object.values(diagnostic.differsNodes[5]).filter(v => typeof v === 'string'),
    ['SYSTEM_OR_FOREIGN_PROCESS', 'NONE']);
  assert.doesNotMatch(JSON.stringify(diagnostic), /PRIVATE_|ExecutablePath|C:\\|"name":|"value":/u);
});

test('PID diagnostics retain the original failure index, handle unavailable snapshots and respect the tree limit', () => {
  const result = diagnosticFixture(uiaFixture + String.raw`
$nodes=@((New-Element 104 0), (New-Element 100 77), (New-Element 101 0))
$failure=@{stage='NODE';failedIndex=1;enumeratedCount=3}
$read={$metrics.snapshot++;throw 'PRIVATE_SNAPSHOT'}.GetNewClosure()
$partial=Get-P2FifteenthPidDiffersDiagnostics $nodes $anchor $failure $install -ReadProcesses $read
$missing=Get-P2FifteenthPidDiffersDiagnostics $null $anchor @{} $install -ReadProcesses $read
$large=Get-P2FifteenthPidDiffersDiagnostics ([object[]]::new(1801)) $anchor @{} $install -ReadProcesses $read
$empty=Get-P2FifteenthPidDiffersDiagnostics @() $anchor @{} $install -ReadProcesses $read
@{partial=$partial;missing=$missing;large=$large;empty=$empty;metrics=$metrics}|ConvertTo-Json -Depth 12
`);
  assert.equal(result.metrics.snapshot, 1);
  assert.deepEqual([result.partial.status, result.partial.firstFailedNode.index, result.partial.firstFailedNode.classification,
    result.partial.firstFailedNode.nativeWindowHandleRelation], ['PARTIAL', 1, 'MAIN_GUI', 'ANCHOR_WINDOW']);
  assert.deepEqual(result.partial.differsNodes.map(row => row.classification), ['PROCESS_UNRESOLVED', 'LINEAGE_CHROMIUM_CHILD']);
  assert.deepEqual([result.missing.status, result.missing.totalEnumerated], ['ENUMERATION_UNAVAILABLE', null]);
  assert.deepEqual([result.large.status, result.large.totalEnumerated], ['ENUMERATION_LIMIT_EXCEEDED', 1801]);
  assert.deepEqual([result.empty.status, result.empty.totalEnumerated, result.empty.differsCount], ['COMPLETE', 0, 0]);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/u);
});

test('the single sample captures the exact frozen P1 FindAll result and projects only after its verdict', () => {
  const result = diagnosticFixture(uiaFixture + String.raw`
$script:P2Root='C:\fixture\receipt';$script:P2Samples=0;$script:P2Config=@{install=$install}
$fixtureMain=[pscustomobject]@{Current=[pscustomobject]@{ProcessId=100};Rows=@((New-Element 105 0),(New-Element 101 0),(New-Element 100 77));Metrics=$metrics}
$fixtureMain|Add-Member ScriptMethod FindAll {
 param($scope,$condition)
 if($scope-ne[Windows.Automation.TreeScope]::Descendants-or![object]::ReferenceEquals($condition,[Windows.Automation.Condition]::TrueCondition)){throw 'FIXTURE_WRONG_SCAN'}
 $this.Metrics.scan++;$this.Metrics.events.Add('scan');return ,$this.Rows
}
function Write-P2NewJson($path,$receipt){$metrics.claims++;$metrics.events.Add('claim')}
function Read-R17InitialSample($actualAnchor){
 $metrics.events.Add('sample');$d=@{};$err=$null
 try{$null=Get-R17ReadinessTree $fixtureMain -Limit 1800 -Diag $d}catch{$err=$_.Exception.Message;$metrics.treeError=$err}
 [pscustomobject]@{treeDiagnostics=$d;contextError=$err;context=$null;product=$null;fields=@();buttons=@();mainRect=$null}
}
function Get-R17InitialVerdict($sample){
 if($sample.PSObject.Properties['pidDiffersDiagnostics']){throw 'FIXTURE_PROJECTED_BEFORE_VERDICT'}
 $metrics.events.Add('verdict');[ordered]@{status='BLOCKED';source=$sample.treeDiagnostics.subCondition}
}
function Get-CimInstance {
 [CmdletBinding()]param([string]$ClassName,[string[]]$Property)
 if($ClassName-cne'Win32_Process'-or($Property -join ',')-cne'ProcessId,ParentProcessId,ExecutablePath'){throw 'FIXTURE_WRONG_PROCESS_QUERY'}
 $metrics.snapshot++;$metrics.events.Add('snapshot');$processes
}
$PSDefaultParameterValues=@{'OtherCommand:Value'=8}
$oldTree=(Get-Command Get-R17ReadinessTree -CommandType Function).ScriptBlock
$out=Invoke-P2SingleSample $anchor
$denied=$false;try{$null=Invoke-P2SingleSample $anchor}catch{$denied=$_.Exception.Message-ceq'P2_SAMPLE_BUDGET_SPENT'}
$sameTree=[object]::ReferenceEquals($oldTree,(Get-Command Get-R17ReadinessTree -CommandType Function).ScriptBlock)
@{out=$out;metrics=$metrics;denied=$denied;samples=$script:P2Samples;defaults=$PSDefaultParameterValues;sameTree=$sameTree}|ConvertTo-Json -Depth 12
`);
  assert.equal(result.sameTree, true);
  assert.deepEqual(result.defaults, {'OtherCommand:Value':8});
  assert.deepEqual([result.samples, result.denied, result.metrics.claims, result.metrics.scan, result.metrics.snapshot,
    result.metrics.name, result.metrics.value], [1, true, 1, 1, 1, 1, 0], JSON.stringify(result.metrics));
  assert.deepEqual(result.metrics.events, ['claim', 'sample', 'scan', 'verdict', 'snapshot']);
  assert.deepEqual(result.out.verdict, {status:'BLOCKED', source:'PID_DIFFERS'});
  assert.equal(result.out.sample.treeDiagnostics.failedIndex, 0);
  const diagnostic = result.out.sample.pidDiffersDiagnostics;
  assert.equal(diagnostic.totalEnumerated, 3);
  assert.deepEqual(diagnostic.differsNodes.map(row => row.processId), [105, 101]);
});
