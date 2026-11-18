import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const directory = path.resolve('tools/wb08/p2-getowner-measurement');
const entry = path.join(directory, 'probe.ps1');
const timing = path.join(directory, 'timing.ps1');
const q = value => "'" + value.replaceAll("'", "''") + "'";

function ps(sources, body, payload) {
  const code = `
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$astByFile=@{}
foreach($file in @(${sources.map(q).join(',')})){
 $text=[IO.File]::ReadAllText($file,[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ('P2_GETOWNER_FIXTURE_PARSE ' + $errors[0].ErrorId)}
 $astByFile[[IO.Path]::GetFileName($file)]=$ast
 foreach($definition in $ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$false)){
  . ([scriptblock]::Create($definition.Extent.Text))
 }
}
$inputText=[Console]::In.ReadToEnd();$fixtureInput=if($inputText){$inputText|ConvertFrom-Json}else{$null}
${body}`;
  // Only definitions and explicitly injected Fake callbacks are executed.
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64'),
  ], {input:payload === undefined ? '' : JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:20000});
  assert.equal(result.status, 0, String(result.error ?? '') + result.stderr + result.stdout);
  return JSON.parse(result.stdout.replace(/^\uFEFF/u, ''));
}

test('the ordinary-session GetOwner entry exists', () => {
  assert.ok(fs.existsSync(entry), 'P2_GETOWNER_ENTRY_NOT_IMPLEMENTED');
});

test('the independent GetOwner timing core exists', () => {
  assert.ok(fs.existsSync(timing), 'P2_GETOWNER_TIMING_NOT_IMPLEMENTED');
});

const seed = String.raw`
$state=@{ms=[long]0;query=0;owner=0;check=0;exit=0;reads=0;clockReads=0;badClock=$false;privateReads=0;mismatches=0;properties=@();alive=$true;mode=$fixtureInput.mode}
$started='2026-11-19T00:00:00.0000010Z';$ended='2026-11-19T00:00:00.1000000Z'
$born=[DateTime]::ParseExact($started,'o',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind)
$pin=[pscustomobject]@{fixture='PRIVATE_PIN'}
$row=[pscustomobject]@{ProcessId=[uint32]71;CreationDate=$born}
if($state.mode-ceq'birth-raced'){$row.CreationDate=$born.AddTicks(100)}
$row|Add-Member ScriptProperty CommandLine {$state.privateReads++;throw 'PRIVATE_ROW_ARGUMENTS'}
$clock={
 $state.clockReads++
 if(($state.mode-ceq'query-preclock'-and$state.clockReads-eq2)-or($state.mode-ceq'owner-postclock'-and$state.owner-eq1-and!$state.badClock)){
  $state.badClock=$true;return 'PRIVATE_INVALID_CLOCK'
 }
 return [long]$state.ms
}.GetNewClosure()
$query={param($id,$properties)
 $state.query++;$state.properties=@($properties);$state.ms+=11
 if($state.mode-ceq'query-error'){throw [Microsoft.Management.Infrastructure.CimException]::new('PRIVATE_QUERY_ERROR')}
 if($state.mode-ceq'query-empty'){return}
 $row
}.GetNewClosure()
$owner={param($actual)
 $state.owner++;$state.ms+=7
 if(![object]::ReferenceEquals($actual,$row)){$state.mismatches++}
 if($state.owner-eq1-and$state.mode-ceq'overlap'){$state.alive=$false}
 if($state.owner-eq1-and$state.mode-in@('cim','cim-and-exit-error')){throw [Microsoft.Management.Infrastructure.CimException]::new('PRIVATE_CIM_ERROR')}
 $view=[pscustomobject]@{state=$state}
 $view|Add-Member ScriptProperty Domain {$this.state.privateReads++;throw 'PRIVATE_DOMAIN'}
 $view|Add-Member ScriptProperty User {$this.state.privateReads++;throw 'PRIVATE_USER'}
 $view|Add-Member ScriptProperty ReturnValue {
  $this.state.reads++;$this.state.ms+=3
  if($this.state.owner-eq1){
   if($this.state.mode-ceq'getter-error'){throw 'PRIVATE_GETTER_ERROR'}
   if($this.state.mode-ceq'type-error'){return 'PRIVATE_WRONG_TYPE'}
   if($this.state.mode-ceq'nonzero'){return [uint32]2}
   if($this.state.mode-ceq'unlisted'){return [uint32]123456789}
  }
  return [uint32]0
 }
 $view
}.GetNewClosure()
$check={param($actual)
 $state.check++;$state.ms+=2
 if(![object]::ReferenceEquals($actual,$pin)){$state.mismatches++}
 if($state.check-eq2-and$state.mode-ceq'ambiguous'){return [pscustomobject]@{checked=$false;exited=$false;exitUtc=$null}}
 if($state.check-eq1-and$state.mode-ceq'exit-before-active'){$state.alive=$false}
 [pscustomobject]@{checked=$true;exited=(!$state.alive);exitUtc=$(if(!$state.alive){$ended}else{$null})}
}.GetNewClosure()
$requestExit={param($actual)
 $state.exit++;$state.ms+=9
 if(![object]::ReferenceEquals($actual,$pin)){$state.mismatches++}
 if($state.mode-ceq'cim-and-exit-error'){throw 'PRIVATE_CLEANUP_ERROR'}
 $state.alive=$false
 [pscustomobject]@{checked=$true;exited=$true;exitUtc=$ended}
}.GetNewClosure()
$result=Invoke-P2GetOwnerTimingAttempt -ProcessId 71 -StartedUtc $started -Pin $pin -Query $query -Owner $owner -CheckLive $check -RequestExit $requestExit -Clock $clock
$receipt=if($fixtureInput.project){Copy-P2GetOwnerCoreResult $result}else{$null}
@{result=$result;receipt=$receipt;actual=@{query=$state.query;owner=$state.owner;check=$state.check;exit=$state.exit;reads=$state.reads;privateReads=$state.privateReads;mismatches=$state.mismatches;properties=$state.properties}}|ConvertTo-Json -Depth 20
`;

function attempt(mode, project = false) {
  const data = ps(project ? [timing, entry] : [timing], seed, {mode,project});
  assert.equal(data.actual.mismatches, 0);
  assert.equal(data.actual.privateReads, 0);
  assert.doesNotMatch(JSON.stringify(data.result), /PRIVATE|"(?:commandLine|title|value|handle|message|innerException|rows|domain|user)"\s*:/iu);
  return data;
}

test('the same retained CMD is live for its first call and exited for its second call, with one query and one exit request', () => {
  const {result, actual} = attempt('normal');
  assert.equal(result.status, 'OBSERVED');
  assert.equal(result.exitSequence, 'ACTIVE_TO_EXITED');
  assert.deepEqual(result.calls, {query:1, ownerActive:1, requestExit:1, ownerExited:1, checkLive:4});
  assert.deepEqual(actual, {query:1, owner:2, check:4, exit:1, reads:2, privateReads:0, mismatches:0, properties:['ProcessId','CreationDate']});
  assert.equal(result.identity.queryPidMatched, true);
  assert.equal(result.identity.queryBirthMatched, true);
  assert.equal(result.active.lifetime, 'ACTIVE_BRACKET');
  assert.equal(result.exited.lifetime, 'EXITED_BRACKET');
  assert.equal(result.active.returnValue, 0);
  assert.equal(result.exited.returnValue, 0);
  assert.equal(result.active.returnValueClrType, 'System.UInt32');
  assert.equal(result.query.elapsedMs, 11);
  assert.equal(result.active.elapsedMs, 7);
  assert.equal(result.active.returnReadMs, 3);
  assert.equal(result.firstError, null);
});

test('exit during the call or postcheck interval does not assert a precise GetOwner lifetime', () => {
  const {result} = attempt('overlap');
  assert.equal(result.active.lifetime, 'EXIT_OVERLAPS_CALL_OR_POSTCHECK');
  assert.equal(result.active.before.exited, false);
  assert.equal(result.active.after.exited, true);
});

test('ambiguous after state and already-exited first state do not establish a live comparison', () => {
  const ambiguous = attempt('ambiguous');
  assert.equal(ambiguous.result.active.lifetime, 'UNPROVEN');
  assert.equal(ambiguous.result.active.before.exited, false);
  const early = attempt('exit-before-active');
  assert.equal(early.result.calls.ownerActive, 0);
  assert.notEqual(early.result.active?.lifetime, 'ACTIVE_BRACKET');
});

test('query failure, zero rows and PID/start drift suppress GetOwner entirely', () => {
  for (const mode of ['query-error','query-empty','birth-raced']) {
    const {result,actual} = attempt(mode);
    assert.equal(result.status, 'ERROR', mode);
    assert.equal(actual.query, 1, mode);
    assert.equal(actual.owner, 0, mode);
    assert.equal(actual.reads, 0, mode);
    assert.ok(result.firstError, mode);
    if (mode === 'birth-raced') assert.equal(result.identity.queryBirthMatched, false);
  }
});

test('a bad clock preserves the first failure and does not count or run later timing callbacks', () => {
  for (const mode of ['query-preclock','owner-postclock']) {
    const {result,actual} = attempt(mode);
    const started = mode === 'owner-postclock' ? 1 : 0;
    assert.equal(result.status, 'ERROR', mode);
    assert.equal(result.firstError.code, 'P2_GETOWNER_CLOCK_INVALID', mode);
    assert.equal(result.calls.query, started, mode);
    assert.equal(actual.query, started, mode);
    assert.equal(result.calls.ownerActive, started, mode);
    assert.equal(actual.owner, started, mode);
    assert.equal(result.calls.ownerExited, 0, mode);
    assert.equal(result.calls.requestExit, 0, mode);
    assert.equal(actual.exit, 0, mode);
  }
});

test('CimException exposes only safe scalar status, keeps its first error through later exit failure and does not read ReturnValue', () => {
  for (const mode of ['cim','cim-and-exit-error']) {
    const {result,actual} = attempt(mode);
    assert.equal(result.status, mode === 'cim' ? 'OBSERVED' : 'PARTIAL', mode);
    assert.equal(result.active.returnValue, null, mode);
    assert.equal(result.active.returnValueClrType, null, mode);
    assert.equal(result.active.error.errorType, 'Microsoft.Management.Infrastructure.CimException', mode);
    assert.equal(result.active.error.cimStatusCode, 0, mode);
    assert.equal(result.active.error.cimNativeErrorCode, 'Ok', mode);
    assert.deepEqual(result.firstError, result.active.error, mode);
    assert.equal(actual.reads, mode === 'cim' ? 1 : 0, mode);
  }
});

test('ReturnValue is read once per callback and preserves numeric status or safe type only', () => {
  const projected = {'getter-error':null,'type-error':null,nonzero:2,unlisted:'OTHER'};
  for (const [mode, value] of Object.entries(projected)) {
    const {result,actual} = attempt(mode);
    assert.equal(result.status, 'OBSERVED', mode);
    assert.equal(result.active.status, 'ERROR', mode);
    assert.equal(actual.reads, actual.owner, mode);
    assert.equal(result.active.returnValue, value, mode);
    if (mode === 'type-error') assert.equal(result.active.returnValueClrType, 'System.String');
    if (mode === 'nonzero') assert.equal(result.active.returnValueClrType, 'System.UInt32');
    assert.deepEqual(result.firstError, result.active.error, mode);
    assert.doesNotMatch(JSON.stringify(result), /123456789/u);
  }
});

test('PowerShell 5.1 parses the owning entry while the fixture only loads definitions', () => {
  const result = ps([entry], `
$ast=$astByFile['probe.ps1']
$functions=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true)|ForEach-Object Name)
$forbidden=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()}|Where-Object{$_-in@('Stop-Process','Set-ExecutionPolicy','Set-NetAdapter','Read-R17InitialSample','Request-P2RecorderPermit')})
@{version=$PSVersionTable.PSVersion.ToString();functions=$functions;forbidden=$forbidden}|ConvertTo-Json -Depth 5`);
  assert.match(result.version, /^5\.1\./u);
  assert.ok(result.functions.includes('Invoke-P2GetOwnerOwnedSequence'));
  assert.deepEqual(result.forbidden, []);
});

test('the owning receipt preserves timing and typed failure evidence on its scalar schema', () => {
  const {result,receipt} = attempt('cim', true);
  assert.deepEqual(receipt, result);
  assert.doesNotMatch(JSON.stringify(receipt), /PRIVATE/u);
});

test('sample cleanup uses normal EOF and the same proof once, and retains a failed pin for recovery', () => {
  const body = `
$script:events=[Collections.Generic.List[string]]::new()
$inputPipe=[pscustomobject]@{}
$inputPipe|Add-Member ScriptMethod Close {$script:events.Add('eof')}
$process=[pscustomobject]@{StandardInput=$inputPipe;HasExited=$true;ExitCode=[int]0}
$process|Add-Member ScriptMethod WaitForExit {param($ms)if($ms-ne5000){throw 'BAD_TEST_WAIT_BOUND'};$script:events.Add('wait');$true}
$process|Add-Member ScriptMethod Dispose {$script:events.Add('wrapper')}
$pin=[pscustomobject]@{IsClosed=$false;fail=$fixtureInput.fail}
$pin|Add-Member ScriptMethod Dispose {$script:events.Add('pin');if($this.fail){throw 'PRIVATE_RELEASE_TEXT'};$this.IsClosed=$true}
$life=@{process=$process;exitAttempted=$false;exitResult=$null;stdinClosed=$false;processExitConfirmed=$false;pinExitConfirmed=$false;
 exitCode=$null;errors=[Collections.Generic.List[object]]::new();SafeError=(Get-Command Get-P2GetOwnerSafeError).ScriptBlock;
 ReadProof={param($p,$l)if(![object]::ReferenceEquals($p,$pin)){throw 'BAD_TEST_PIN'};$script:events.Add('proof');[pscustomobject]@{checked=$true;exited=$true;exitUtc='2026-11-19T00:00:01.0000000Z'}}}
$cleanup=Close-P2GetOwnerSample $process $pin $life $true
$retained=$false;if($script:P2GetOwnerRecovery){$retained=[object]::ReferenceEquals($script:P2GetOwnerRecovery[0].pin,$pin)}
@{cleanup=$cleanup;events=$script:events.ToArray();retained=$retained}|ConvertTo-Json -Depth 12`;
  for (const fail of [false,true]) {
    const r = ps([entry], body, {fail});
    assert.deepEqual(r.events, ['eof','wait','proof','pin','wrapper']);
    assert.equal(r.cleanup.processExitConfirmed, true);
    assert.equal(r.cleanup.pinExitConfirmed, true);
    assert.equal(r.cleanup.wrapperDisposed, true);
    assert.equal(r.cleanup.pinReleased, !fail);
    assert.equal(r.cleanup.verified, !fail);
    assert.equal(r.cleanup.retainedResourceCount, Number(fail));
    assert.equal(r.retained, fail);
    assert.doesNotMatch(JSON.stringify(r), /PRIVATE_RELEASE_TEXT/u);
  }
});
