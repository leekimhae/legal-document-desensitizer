import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const sourcePath = resolve('tools/wb08/vm-native-preflight/run-limited.ps1');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const digest = value => createHash('sha256').update(value).digest('hex');
function fixture(kind) {
  const parent = process.env.WB08_PS5_COMPAT_EVIDENCE_ROOT || tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'r4-ps5-' + kind + '-'));
  writeFileSync(join(root, 'source-pin.json'), JSON.stringify({ path: sourcePath, sha256: digest(readFileSync(sourcePath)) }, null, 2) + '\n');
  return root;
}
function ps(root, label, body, args) {
  const script = args ? null : `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); . ([scriptblock]::Create([IO.File]::ReadAllText(${quote(sourcePath)})));\n` + body;
  if (script) writeFileSync(join(root, label + '.ps1'), script);
  const result = spawnSync('powershell.exe', args || ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  writeFileSync(join(root, label + '.stdout.txt'), result.stdout || '');
  writeFileSync(join(root, label + '.stderr.txt'), result.stderr || '');
  writeFileSync(join(root, label + '.result.json'), JSON.stringify({ status: result.status, signal: result.signal, error: result.error?.message }, null, 2) + '\n');
  assert.equal(result.status, 0, `${root}\n${result.stderr || result.stdout}`);
  return JSON.parse(result.stdout.trim().replace(/^\uFEFF/u, ''));
}

test('PS5 atomic JSON replaces an existing record and retains the old record on NewFile collision', { skip: process.platform !== 'win32' }, () => {
  const root = fixture('atomic'), path = join(root, 'worker.json');
  const actual = ps(root, 'atomic', `
$record=${quote(path)}
Write-R4AtomicJson -Path $record -Value ([ordered]@{state='STARTING';pid=$null}) -NewFile
$original=[IO.File]::ReadAllText($record)
$collision=$null
try {Write-R4AtomicJson -Path $record -Value @{state='MUST_NOT_REPLACE'} -NewFile;throw 'COLLISION_ACCEPTED'}catch{$collision=$_.Exception.GetType().FullName}
if([IO.File]::ReadAllText($record) -cne $original){throw 'COLLISION_CHANGED_RECORD'}
$replaceError=$null
try {Write-R4AtomicJson -Path $record -Value ([ordered]@{state='COMPLETE';pid=1234})}catch{$replaceError=[ordered]@{type=$_.Exception.GetType().FullName;innerType=$_.Exception.InnerException.GetType().FullName;message=$_.Exception.InnerException.Message;hresult=$_.Exception.InnerException.HResult}}
[ordered]@{version=$PSVersionTable.PSVersion.ToString();record=([IO.File]::ReadAllText($record)|ConvertFrom-Json);replaceError=$replaceError;collision=$collision;temporaries=@([IO.Directory]::GetFiles(${quote(root)},'worker.json.tmp-*')).Count}|ConvertTo-Json -Depth 8 -Compress
`);
  assert.match(actual.version, /^5\.1\./u);
  assert.equal(actual.replaceError, null, JSON.stringify(actual));
  assert.deepEqual(actual.record, { state: 'COMPLETE', pid: 1234 });
  assert.equal(actual.collision, 'System.Management.Automation.MethodInvocationException');
  // The deliberately collided write remains available for failure inspection.
  assert.equal(actual.temporaries, 1);
});

for (const realWriter of [false, true]) test('PS5 gzip EncodedCommand worker publishes serialized natural completion with ' + (realWriter ? 'the real atomic writer' : 'an isolated writer') + ' and captures a fake child', { skip: process.platform !== 'win32' }, () => {
  const root = fixture('natural-completion');
  const child = `[Console]::OpenStandardOutput().Write([byte[]](0,255,65,13,10),0,5);[Console]::OpenStandardError().Write([byte[]](254,0,66),0,3);exit 7`;
  // Both fixtures mock admission only; the isolated fixture also mocks the
  // writer, while the joint fixture preserves its body and traces failures.
  // The actual worker and capture are serialized by the production helper.
  const actual = ps(root, 'serialize', `
function Assert-R4PlainPath {}
function Assert-R4SourcePins {}
function New-R4SchedulerPlan {param($ManifestBytes,$QaManifestPath,$QaManifestSha256,$ScriptRoot) [pscustomobject]@{sourceRoot=$ScriptRoot;files=@{}}}
${realWriter ? '' : "function Write-R4AtomicJson {param([string]$Path,$Value,[switch]$NewFile) [IO.File]::WriteAllText($Path,((ConvertTo-Json -InputObject $Value -Depth 40 -Compress)+[Environment]::NewLine));[IO.File]::AppendAllText(($Path+'.states'),([string]$Value.state+[Environment]::NewLine))}"}
${realWriter ? `
$atomic=(Get-Command Write-R4AtomicJson -CommandType Function).ScriptBlock.ToString()
$bodyOffset=$atomic.IndexOf('$temporary=')
if($bodyOffset -lt 0){throw 'EXACT_TEST_ATOMIC_ANCHOR'}
$atomic=$atomic.Substring(0,$bodyOffset)+'try {'+$atomic.Substring($bodyOffset)+@'
[IO.File]::AppendAllText(($Path+'.states'),([string]$Value.state+[Environment]::NewLine))
}catch{
  $inner=$_.Exception.InnerException
  [IO.File]::WriteAllText(($Path+'.exception.json'),(ConvertTo-Json -InputObject ([ordered]@{state=$Value.state;path=$Path;temporary=$temporary;type=$_.Exception.GetType().FullName;message=$_.Exception.Message;hresult=$_.Exception.HResult;innerType=$(if($inner){$inner.GetType().FullName});innerMessage=$(if($inner){$inner.Message});innerHresult=$(if($inner){$inner.HResult});innerStack=$(if($inner){$inner.StackTrace});stack=$_.ScriptStackTrace;position=$_.InvocationInfo.PositionMessage}) -Depth 8))
  throw
}
'@
Set-Item Function:Write-R4AtomicJson -Value ([scriptblock]::Create($atomic))
` : ''}
$worker=(Get-Command Invoke-R4Worker -CommandType Function).ScriptBlock.ToString()
# The literal single-quoted copy avoids interpolating the production guard.
$guard='if($state.identity -cne $Plan.identity -or $env:USERPROFILE -cne $Plan.userProfile -or $state.sessionId -ne 1 -or $state.isInRoleAdministrator -or -not $state.userInteractive){throw ''ORDINARY_DESKTOP_GUARD''}'
if(($worker.Split(@($guard),[StringSplitOptions]::None).Length-1) -ne 1){throw 'EXACT_TEST_ADMISSION_ANCHOR'}
$worker=$worker.Replace($guard,'if($Plan.testOnly -cne ''FAKE_CHILD_ONLY''){throw ''TEST_ONLY_PLAN_REQUIRED''}')
Set-Item Function:Invoke-R4Worker -Value ([scriptblock]::Create($worker))
$shell=Join-Path $env:WINDIR 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
$plan=[pscustomobject]@{task='FAKE_CHILD_ONLY';scope='FAKE_CHILD_ONLY';runId='11111111-1111-4111-8111-111111111111';qaManifestSha256=('1'*64);taskName='NEVER_REGISTERED';candidatePinAuditReportSha256=('2'*64);testOnly='FAKE_CHILD_ONLY';qaManifestPath=${quote(join(root, 'qa-mock.json'))};sourceRoot=${quote(root)};workerPath=${quote(join(root, 'worker.json'))};stdoutPath=${quote(join(root, 'out.bin'))};stderrPath=${quote(join(root, 'err.bin'))};electron=$shell;powershell=$shell;arguments=@('-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand','${Buffer.from(child, 'utf16le').toString('base64')}')}
[IO.File]::WriteAllText($plan.qaManifestPath,'{}')
[ordered]@{version=$PSVersionTable.PSVersion.ToString();arguments=(Get-R4TaskActionArguments -Plan $plan);worker=(Get-R4WorkerSource -Plan $plan)}|ConvertTo-Json -Depth 5 -Compress
`);
  assert.match(actual.version, /^5\.1\./u);
  const args = actual.arguments.split(' ');
  assert.ok(args.join(' ').length + 100 < 25_000);
  const bootstrap = Buffer.from(args.at(-1), 'base64').toString('utf16le');
  const packed = bootstrap.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/u);
  assert.ok(packed); assert.equal(gunzipSync(Buffer.from(packed[1], 'base64')).toString('utf8'), actual.worker);
  writeFileSync(join(root, 'serialized-worker.ps1'), actual.worker);
  const run = spawnSync('powershell.exe', args, { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  writeFileSync(join(root, 'bootstrap.stdout.txt'), run.stdout || '');
  writeFileSync(join(root, 'bootstrap.stderr.txt'), run.stderr || '');
  writeFileSync(join(root, 'bootstrap.result.json'), JSON.stringify({ status: run.status, signal: run.signal, error: run.error?.message }, null, 2) + '\n');
  const record = JSON.parse(readFileSync(join(root, 'worker.json'), 'utf8'));
  assert.equal(record.state, 'NATURAL_EXIT', root + '\n' + JSON.stringify(record));
  assert.equal(record.error, undefined); assert.equal(record.errorType, undefined);
  assert.equal(run.status, 7, root + '\n' + run.stderr);
  assert.ok(Number.isInteger(record.pid) && record.pid > 0, JSON.stringify(record));
  assert.equal(record.exitCode, 7); assert.equal(record.naturalExit, true); assert.equal(record.captureComplete, true); assert.equal(record.streamsSettled, true);
  assert.deepEqual(readFileSync(join(root, 'out.bin')), Buffer.from([0,255,65,13,10]));
  assert.deepEqual(readFileSync(join(root, 'err.bin')), Buffer.from([254,0,66]));
  if (realWriter) assert.deepEqual(readdirSync(root).filter(name => name.startsWith('worker.json.tmp-')), []);
  assert.deepEqual(readFileSync(join(root, 'worker.json.states'), 'utf8').trim().split(/\r?\n/u), ['STARTING', 'NATURAL_EXIT']);
});
