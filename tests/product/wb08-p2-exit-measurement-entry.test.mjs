import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertMeasurement, assertMeasurementClaim, makeAuthorization, makeManifest, makeStageClaim,
  makeDispatchClaim, sourceInputs, sha,
} from '../../tools/wb08/p2-exit-measurement/transport.mjs';

const nonce = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const probe = path.resolve('tools/wb08/p2-exit-measurement/probe.ps1');
const q = value => "'" + value.replaceAll("'", "''") + "'";
const json = value => Buffer.from(JSON.stringify(value,null,2)+'\n');
const warmupFields = ['warmupAcquirePinMs','warmupQueryMs','warmupOwnerMs','warmupWindowApiMs',
  'warmupProviderMetadataMs','warmupExitProofMs','warmupReleaseTemporaryPinMs','warmupInternalTotalMs'];

function temporary(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wb08-exit-entry-'));
  t.after(() => {
    const real = fs.realpathSync(directory);
    assert.equal(path.dirname(real), fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(real).startsWith('wb08-exit-entry-'));
    fs.rmSync(real, {recursive: true});
  });
  return directory;
}

function fixture(t, overrides = '', mutate = () => {}, wrapProvider = false, sourceOverrides = {}) {
  const directory = temporary(t);
  const inputs = {...sourceInputs(), ...sourceOverrides};
  const localPins = Object.entries(sourceOverrides).map(([name, bytes]) =>
    `$script:P2ExitSources[${q(name)}]=${q(sha(bytes))}`).join('\n');
  const manifest = json(makeManifest(inputs));
  const manifestSha256 = sha(manifest);
  const auth = json(makeAuthorization(manifestSha256));
  const authorizationSha256 = sha(auth);
  const pins = {manifestSha256, authorizationSha256, probeSha256:sha(inputs['probe.ps1'])};
  const code = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$d=${q(directory)}
$text=[IO.File]::ReadAllText(${q(probe)},[Text.UTF8Encoding]::new($false,$true))
if (${wrapProvider ? '$true' : '$false'}) {
 $text=$text.Replace('$provider = New-P2NativeProvider $config', '$provider = New-P2TestNativeProvider $config')
}
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'PROBE_PARSE'}
foreach($statement in $ast.EndBlock.Statements){
 if($statement-isnot[Management.Automation.Language.TryStatementAst]){. ([scriptblock]::Create($statement.Extent.Text))}
}
$script:P2ExitRoot=$d
$script:P2ExitAccount=(Get-P2ExitContext).identity
function Get-NetAdapter { [pscustomobject]@{Name='Ethernet0';Status='Disconnected'} }
${localPins}
${overrides}
try { Invoke-P2ExitProbe $d ${q(manifestSha256)} ${q(authorizationSha256)} ${q(nonce)} }
catch { [Console]::Error.WriteLine('BLOCKED'); exit 1 }
`;
  const args = ['-NoProfile','-NonInteractive','-STA','-WindowStyle','Hidden','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')];
  const stage = makeStageClaim(pins, nonce, directory);
  const dispatch = makeDispatchClaim(pins, nonce, sha(Buffer.from(args.join(' '))));
  const files = {...inputs, 'manifest.json':manifest, 'authorization.json':auth,
    'stage.claim.json':json(stage), 'dispatch.claim.json':json(dispatch)};
  mutate(files);
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), bytes, {flag:'wx'});
  // A scheduler-created PS5.1 process does not inherit the invoking PS7 module path.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toUpperCase()!=='PSMODULEPATH'));
  const execute = () => spawnSync('powershell.exe',args,{env,encoding:'utf8',windowsHide:true,timeout:25000});
  const receipt = () => {
    const result = JSON.parse(fs.readFileSync(path.join(directory,'result.json')));
    assertMeasurement(result,pins,nonce);
    const claim = path.join(directory,'measurement.claim.json');
    assertMeasurementClaim(fs.existsSync(claim) ? JSON.parse(fs.readFileSync(claim)) : null, result);
    return result;
  };
  return {directory, execute, receipt};
}

test('ordinary PS5.1 STA measures a single real no-window CMD through both retained EXIT checks', t => {
  const {directory,execute,receipt} = fixture(t);
  const child = execute();
  assert.equal(child.status,0,child.error?.message ?? child.stderr);
  assert.equal(child.stdout,'');
  assert.equal(child.stderr,'');
  const result = receipt();
  assert.equal(result.status,'OBSERVED',JSON.stringify(result));
  assert.equal(result.outcome,'PASS',JSON.stringify(result));
  assert.ok(result.warmupMs<=300 && result.frameGuardMs<=100);
  for (const key of warmupFields) assert.ok(Number.isFinite(result[key]) && result[key]>=0,key);
  assert.deepEqual([result.baselineFrames,result.captureFrames,result.liveChecked,result.liveExited,
    result.exitChecked,result.exited,result.exactFiletimeUtc,result.sampleStarts,result.sampleExited,
    result.cleanupVerified,result.remainingHandles,result.productStarts,result.uiaSamples,result.permits],
  [2,1,true,false,true,true,true,1,true,true,0,0,0,0]);
  assert.ok(result.exitUtc<=result.checkedUtc);
  t.diagnostic(JSON.stringify(result));
  const original = fs.readFileSync(path.join(directory,'result.json'));
  assert.equal(execute().status,1);
  assert.deepEqual(fs.readFileSync(path.join(directory,'result.json')),original);
});

test('current recorder warms privately, then proves the first real CMD frame and exact FILETIME in PS5.1', t => {
  const names = ['recorder.ps1', 'provider.ps1', 'query-pin.cs'];
  const sources = Object.fromEntries(names.map(name => [name, fs.readFileSync(`tools/wb08/p2-recorder/${name}`)]));
  const {execute,receipt} = fixture(t, '', undefined, false, sources);
  const child = execute();
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  const result = receipt();
  assert.equal(result.outcome, 'PASS', JSON.stringify(result));
  assert.ok(result.frameGuardMs <= 100 && result.warmupMs <= 300);
  assert.deepEqual([result.baselineFrames, result.captureFrames, result.sampleStarts, result.liveChecked,
    result.liveExited, result.exitChecked, result.exited, result.exactFiletimeUtc, result.sampleExited,
    result.cleanupVerified, result.remainingHandles, result.productStarts, result.uiaSamples, result.permits],
  [2, 1, 1, true, false, true, true, true, true, true, 0, 0, 0, 0]);
  t.diagnostic(JSON.stringify(result));
});

test('warmup over the probe limit reports all measured segments and leaves no sample or handles', t => {
  const {execute,receipt} = fixture(t,String.raw`
function New-P2TestNativeProvider($Config,[string]$ModuleRoot) {
 $provider=New-P2NativeProvider $Config -ModuleRoot $ModuleRoot
 $realWarmup=$provider.MetadataWarmup
 $provider.MetadataWarmup={param([ref]$timing)
  $warmed=& $realWarmup $timing
  Start-Sleep -Milliseconds 301
  $warmed
 }.GetNewClosure()
 $provider
}
`,undefined,true);
  const child = execute();
  assert.equal(child.status,0,child.error?.message ?? child.stderr);
  assert.equal(child.stderr,'');
  const result = receipt();
  assert.deepEqual([result.status,result.outcome,result.errorCode,result.errorStage,result.reasonCode],
    ['OBSERVED','FAIL','WARMUP_UNPROVEN','WARMUP','WARMUP_LIMIT']);
  assert.ok(result.warmupMs>300);
  for (const key of warmupFields) assert.ok(Number.isFinite(result[key]) && result[key]>=0,key);
  assert.deepEqual([result.baselineFrames,result.captureFrames,result.sampleStarts,result.sampleExited,
    result.cleanupVerified,result.remainingHandles,result.productStarts,result.uiaSamples,result.permits],
  [0,0,0,false,true,0,0,0,0]);
  t.diagnostic(JSON.stringify(result));
});

test('wrong account and connected network stop before the one-use claim and mask unexpected text', t => {
  for (const [override, expected] of [
    ["$script:P2ExitAccount='WRONG_ACCOUNT'",'CONTEXT_UNPROVEN'],
    ["function Get-NetAdapter { [pscustomobject]@{Name='Ethernet0';Status='Up'} }",'OFFLINE_UNPROVEN'],
    ["function Get-NetAdapter { throw 'PRIVATE_EXCEPTION' }",'OFFLINE_UNPROVEN'],
  ]) {
    const {execute,receipt} = fixture(t,override);
    const child = execute();
    assert.equal(child.status,0,child.stderr);
    assert.equal(child.stderr,'');
    const result = receipt();
    assert.deepEqual([result.status,result.errorCode,result.measurements,result.sampleStarts],['BLOCKED',expected,0,0]);
    for (const key of warmupFields) assert.equal(result[key],null,key);
  }
});

test('session, elevation, PS version, apartment and every policy scope are fail-closed', t => {
  const edits = ["$c.session=2","$c.elevated=$true","$c.version=[version]'7.0'","$c.apartment='MTA'",
    "$c.policy='RemoteSigned'","$c.processPolicy='Restricted'","$c.scopes[0].ExecutionPolicy='Restricted'",
    '$c.scopes=@($c.scopes[0],$c.scopes[0],$c.scopes[2],$c.scopes[3],$c.scopes[4])'];
  const {execute,receipt} = fixture(t,String.raw`
$observed=Get-P2ExitContext
foreach($edit in @(${edits.map(q).join(',')})){
 $c=$observed.PSObject.Copy()
 $c.scopes=@($observed.scopes | ForEach-Object {$_.PSObject.Copy()})
 . ([scriptblock]::Create($edit))
 try { Assert-P2ExitContext $c;throw 'MUST_REJECT_CONTEXT' }
 catch { if($_.Exception.Message -cnotin @('EXIT_CONTEXT','EXIT_POLICY_SCOPES')){throw} }
}
function Get-NetAdapter { [pscustomobject]@{Name='WrongName';Status='Disconnected'} }
`);
  const child=execute();
  assert.equal(child.status,0,child.stderr);
  assert.equal(receipt().errorCode,'OFFLINE_UNPROVEN');
});

test('existing claim, dispatch drift, source tampering, and an incompatible writer block before measurement', t => {
  for (const mutate of [
    files => {files['measurement.claim.json']=Buffer.from('retain me');},
    files => {const dispatch=JSON.parse(files['dispatch.claim.json']); dispatch.taskArgumentSha256='0'.repeat(64); files['dispatch.claim.json']=json(dispatch);},
    files => {const auth=JSON.parse(files['authorization.json']); auth.firstExitClaimSha256='0'.repeat(64); files['authorization.json']=json(auth);},
    files => {files['provider.ps1']=Buffer.concat([files['provider.ps1'],Buffer.from('\n# tampered')]);},
  ]) {
    const {directory,execute} = fixture(t,'',mutate);
    const child = execute();
    assert.equal(child.status,1,child.stderr);
    assert.match(child.stderr,/^BLOCKED\s*$/u);
    assert.ok(!fs.existsSync(path.join(directory,'result.json')));
  }
  const {directory,execute} = fixture(t,String.raw`
$unshared=[IO.File]::Open((Join-Path $d 'provider.ps1'),'Open','Write','None')
`);
  assert.equal(execute().status,1);
  assert.ok(!fs.existsSync(path.join(directory,'measurement.claim.json')));
});
