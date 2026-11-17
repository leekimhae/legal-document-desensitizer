import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=path.resolve('tools/wb08/p2-recorder');
const fixture=fs.readFileSync('tests/product/wb08-p2-recorder-integration.test.mjs','utf8');
const fake=fixture.match(/const fake=String\.raw`([\s\S]*?)`;/u)?.[1];assert.ok(fake);
const q=s=>"'"+s.replaceAll("'","''")+"'";
test('the real owner runspace and concrete provider preserve metadata failure projection and release every Fake handle',()=>{
 const setup=String.raw`
function Start-Process {throw 'FORBIDDEN_REAL_START'};function Get-CimInstance {throw 'FORBIDDEN_REAL_QUERY'};function Invoke-CimMethod {throw 'FORBIDDEN_REAL_OWNER'}
. ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $Config.fixture.Root 'provider.ps1'))))
function New-MetadataWorkerProvider($Config){
 $fixture=$Config.fixture;$control=$fixture.Control
 $dependencies=@{QueryApi=$fixture.Query;SnapshotApi=$fixture.Snapshot;CurrentPid=[int]4;Clock={[long]100};UtcNow={$control.Epoch.AddMilliseconds(100)}.GetNewClosure();ReadMetadata={param($id)if($id-eq71){throw [UnauthorizedAccessException]::new('PRIVATE_WORKER_METADATA')};$control.Raw($id)}.GetNewClosure()}
 New-P2NativeProvider $Config $dependencies -ModuleRoot $fixture.Root
}
`;
 const sources=['query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(n=>q(path.join(dir,n))).join(',');
 const modules=['recorder.ps1','provider.ps1','runner.ps1'].map(n=>q(path.join(dir,n))).join(',');
 const code=String.raw`
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
function Start-Process {throw 'FORBIDDEN_REAL_START'};function Get-CimInstance {throw 'FORBIDDEN_REAL_QUERY'};function Invoke-CimMethod {throw 'FORBIDDEN_REAL_OWNER'}
$src=(@(${sources})|ForEach-Object{[IO.File]::ReadAllText($_)})-join[Environment]::NewLine
$imports=([regex]::Matches($src,'(?m)^using [^;]+;')|ForEach-Object{$_.Value}|Select-Object -Unique)-join[Environment]::NewLine
Add-Type -TypeDefinition ($imports+[Environment]::NewLine+[regex]::Replace($src,'(?m)^using [^;]+;','')+${q(fake)})
foreach($file in @(${modules})){. ([scriptblock]::Create([IO.File]::ReadAllText($file)))}
$control=[P2IntegrationControl]::new();$query=[P2IntegrationQuery]::new($control,$true);$snapshot=[P2IntegrationSnapshot]::new($control)
$config=@{install='C:\fixture';account='fixture\user';session=1;pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200;fixture=@{Root=${q(dir)};Control=$control;Query=$query;Snapshot=$snapshot}}
$runner=Start-P2RecorderRunner -Config $config -ModuleRoot ${q(dir)} -SetupScript ${q(setup)} -ProviderFactory {param($Config)New-MetadataWorkerProvider $Config};$first=$null;$last=$null
try{
 $ready=Get-P2RecorderRunnerReport $runner
 if($ready.status-ceq'READY'){$grant=Request-P2RecorderRunnerPermit $runner $ready.generation;if(!$grant.permit){throw 'FIXTURE_PERMIT_MISSING'};$control.Active=$true
 $wait=[Diagnostics.Stopwatch]::StartNew();do{$first=Get-P2RecorderRunnerReport $runner;if($first.status-ceq'BLOCKED'){break};Start-Sleep -Milliseconds 5}while($wait.ElapsedMilliseconds-lt2000)}
}finally{$last=Stop-P2RecorderRunner $runner}
@{ready=$ready.status;readyReport=$ready;first=$first;last=$last;queryOpened=$query.Opened;queryClosed=$query.Closed;queryRemaining=$query.Remaining;queryDoubleClose=$query.DuplicateClose;snapCreated=$snapshot.Created;snapClosed=$snapshot.Closed;snapRemaining=$snapshot.Remaining;snapDoubleClose=$snapshot.DuplicateClose;productStarts=$control.Starts}|ConvertTo-Json -Depth 20
`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);const out=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
 assert.equal(out.ready,'READY',JSON.stringify(out.readyReport));assert.equal(out.first.status,'BLOCKED');const f=out.first.failure;
 assert.equal(f.code,'CAPTURE_UNPROVEN');assert.equal(f.stage,'METADATA');assert.equal(f.pid,71);assert.equal(f.metadataSubstage,'PROPERTY_READ');assert.equal(f.reasonCode,'SOURCE_EXCEPTION');assert.equal(f.fieldCode,'IDENTITY');assert.equal(f.observedClrType,null);assert.equal(f.cachedSnapshotPid,71);assert.equal(f.cachedSnapshotParentPid,90);assert.equal(f.cachedSnapshotName,'electron.exe');
 assert.deepEqual(out.last.failure,f);assert.equal(out.last.cleanup.verified,true);assert.equal(out.queryOpened,out.queryClosed);assert.equal(out.queryRemaining,0);assert.equal(out.queryDoubleClose,0);assert.equal(out.snapCreated,out.snapClosed);assert.equal(out.snapRemaining,0);assert.equal(out.snapDoubleClose,0);assert.equal(out.productStarts,0);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|FORBIDDEN_REAL|CommandLine|MainWindowTitle|InnerException|queryHandle|nativeHandle/iu);
});
