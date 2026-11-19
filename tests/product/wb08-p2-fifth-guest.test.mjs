import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-fifth/diagnose.ps1');
const moduleRoot=path.resolve('tools/wb08/p2-recorder');
const frozen=path.resolve('artifacts/WB-08/p2-readiness-20261117/p2-readiness-diag-20261117-03/tools/readiness.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
function ps(body){
 assert.ok(fs.existsSync(source),'P2_FIFTH_GUEST_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$source=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'P2_FIFTH_PARSE'};foreach($definition in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($definition.Extent.Text))};${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:25000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}

test('the full fifth wrapper parses on PS5.1 and uses one recorder startup original cmd and P1 sample',()=>{
 const r=ps(`$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$members=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{version=$PSVersionTable.PSVersion.ToString();starts=@($commands|Where-Object{$_-ceq'Start-Process'}).Count;runner=@($commands|Where-Object{$_-ceq'Start-P2RecorderRunner'}).Count;native=@($commands|Where-Object{$_-ceq'New-P2RecorderNativeEntryCallbacks'}).Count;legacy=@($commands|Where-Object{$_-ceq'Invoke-P2RecorderLegacyEntry'}).Count;samples=@($commands|Where-Object{$_-ceq'Read-R17InitialSample'}).Count;closes=@($members|Where-Object{$_-ceq'CloseMainWindow'}).Count;forbidden=@($commands|Where-Object{$_-match'^(Stop-Process|Wait-R17InitialReadiness|Update-P2LaunchState|New-P2LaunchState|Get-P2LaunchSnapshot|Register-CimIndicationEvent|Set-ExecutionPolicy)$'});kills=@($members|Where-Object{$_-in@('Kill','Terminate')})}|ConvertTo-Json -Depth 6`);
 assert.match(r.version,/^5\.1\./u);for(const name of ['starts','runner','native','legacy','samples','closes'])assert.equal(r[name],1,name);assert.deepEqual(r.forbidden,[]);assert.deepEqual(r.kills,[]);
});

test('P1 selected definitions retain byte-identical sample implementation and field diagnostics',()=>{
 const r=ps(`$defs=Get-P2ReadinessDefinitions ${q(frozen)};$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($defs,[ref]$t,[ref]$e);$original=[IO.File]::ReadAllText(${q(frozen)});$oa=[Management.Automation.Language.Parser]::ParseInput($original,[ref]$t,[ref]$e);$one=@($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Read-R17InitialSample'},$true))[0].Extent.Text;$two=@($oa.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Read-R17InitialSample'},$true))[0].Extent.Text;@{same=($one-ceq$two);definitions=$a.EndBlock.Statements.Count;tree=($one-match'treeDiagnostics');fields=($one-match'fieldCandidates')}|ConvertTo-Json`);
 assert.deepEqual(r,{same:true,definitions:9,tree:true,fields:true});
});

test('the real startup-attempt counter is spent immediately before the original startup and cannot retry',()=>{
 const r=ps(`$b=@{starts=0;launchAttempted=$false};$seen=0;$start={param($i,$r)$script:seen=$b.starts;throw 'PRIVATE_START'};$a=$false;$z=$false;try{Start-P2FifthOriginalEntry 'C:\fixture' $b $start 'C:\fixture-root'}catch{$a=$true};try{Start-P2FifthOriginalEntry 'C:\fixture' $b $start 'C:\fixture-root'}catch{$z=$true};@{first=$a;second=$z;starts=$b.starts;attempted=$b.launchAttempted;atCall=$script:seen}|ConvertTo-Json`);
 assert.deepEqual(r,{first:true,second:true,starts:1,attempted:true,atCall:1});
});

test('one P1 observation preserves tree field and visibility diagnostics without resampling',()=>{
 const r=ps(`$script:P2Samples=0;$script:P2Root='C:\fixture-root';$script:reads=0;function Write-P2NewJson($p,$v){};function Read-R17InitialSample($a){$script:reads++;[pscustomobject]@{contextError=$null;mainRect=@{width=3;height=3};fields=@();buttons=@();treeDiagnostics=@{complete=$false;errorCount=1};fieldCandidates=@(@{type='Edit';pid=72});fieldCandidateDiagnostics=@{complete=$true}}};function Get-R17InitialVerdict($s){@{status='BLOCKED'}};$one=Invoke-P2SingleSample @{mainPid=72};$failed=$false;try{$null=Invoke-P2SingleSample @{mainPid=72}}catch{$failed=$true};@{samples=$script:P2Samples;reads=$script:reads;secondRejected=$failed;tree=$one.sample.treeDiagnostics;fields=$one.sample.fieldCandidates;visible=$one.sample.visible}|ConvertTo-Json -Depth 8`);
 assert.equal(r.samples,1);assert.equal(r.reads,1);assert.equal(r.secondRejected,true);assert.equal(r.tree.errorCount,1);assert.equal(r.fields[0].type,'Edit');assert.ok(r.visible);
});

test('P1 verdict sees original values before the safe output envelope removes raw command and field strings',()=>{
 const r=ps(`$script:P2Samples=0;$script:P2Root='C:\fixture-root';$script:seenRaw=$false;function Write-P2NewJson($p,$v){};function Read-R17InitialSample($a){[pscustomobject]@{contextError=$null;context=[pscustomobject]@{identity='fixture';session=1;elevated=$false;psVersion='5.1';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@();commandLine='powershell.exe -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand PRIVATE_COMMAND'};product=[pscustomobject]@{mainPid=72;title='PRIVATE_WINDOW_TITLE'};mainRect=@{width=3;height=3};fields=@([pscustomobject]@{type='Edit';pid=72;password=$false;enabled=$true;offscreen=$false;readOnly=$false;value='PRIVATE_FIELD';rect=@{width=1;height=1}});buttons=@();treeDiagnostics=@{complete=$false};fieldCandidates=@(@{type='Edit';pid=72});fieldCandidateDiagnostics=@{complete=$true}}};function Get-R17InitialVerdict($s){$script:seenRaw=($s.fields[0].value-ceq'PRIVATE_FIELD'-and$s.context.commandLine-match'PRIVATE_COMMAND'-and$s.product.title-ceq'PRIVATE_WINDOW_TITLE');@{status='BLOCKED'}};$out=Invoke-P2SingleSample @{mainPid=72};@{seenRaw=$script:seenRaw;result=$out}|ConvertTo-Json -Depth 12`);
 assert.equal(r.seenRaw,true);assert.equal(r.result.sample.fields[0].valueType,'System.String');assert.equal(r.result.sample.fields[0].valueChars,13);assert.equal(r.result.sample.context.commandFlags.noProfile,true);assert.equal(r.result.sample.context.commandFlags.noBypass,true);assert.equal(r.result.sample.product.expectedApplicationName,'法律文书脱敏助手');assert.equal(r.result.sample.fieldCandidates[0].type,'Edit');assert.equal(r.result.sample.treeDiagnostics.complete,false);assert.ok(r.result.sample.visible);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|commandLine|"value"\s*:|"title"\s*:/iu);
});

const closeSeed=String.raw`
$a=[pscustomobject]@{mainPid=[int]72;startedUtc='2026-11-17T00:00:00.0000000Z';parentPid=[int]71;account='fixture\user';session=[int]1;exe='C:\fixture\runtime\electron\electron.exe';handle=[long]444;visible=$true;role='GUI';bindingStage='WINDOW'}
$state=@{closes=0;disposes=0;proofs=0;metadata=0;residual=0;drift=$false;failResidual=$false}
$pin=[pscustomobject]@{Pid=[int]72;StartedUtc=$a.startedUtc;State=$state}
$pin|Add-Member ScriptMethod ExitProof {$this.State.proofs++;[pscustomobject]@{Checked=$true;Exited=($this.State.closes-gt0);ExitUtc=$(if($this.State.closes-gt0){'2026-11-17T00:00:01.0000000Z'}else{$null});Source='GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE'}}
$process=[pscustomobject]@{Id=[int]72;MainWindowHandle=[IntPtr]444;State=$state}
$process|Add-Member ScriptMethod CloseMainWindow {$this.State.closes++;$true};$process|Add-Member ScriptMethod Dispose {$this.State.disposes++;if($this.State.failDispose){throw 'PRIVATE_DISPOSE'}}
$provider=@{Metadata={param($held,$row)$state.metadata++;$copy=$a|ConvertTo-Json|ConvertFrom-Json;if($state.drift){$copy.startedUtc='different'};$copy}.GetNewClosure()}
$deps=@{ReadProcess={param($id)$process}.GetNewClosure();Snapshot={param($i)$state.residual++;if($state.failResidual-and$state.residual-eq1){throw 'PRIVATE_RESIDUAL'};[pscustomobject]@{completed=$true;remaining=@();error=$null;errors=@()}}.GetNewClosure();Sleep={param($ms)}}
`;

test('normal close retains same PID birth query pin proves actual exit and closes the wrapper once',()=>{
 const r=ps(closeSeed+`$close=Close-P2FifthOwnedProcess $a 'C:\fixture' $pin $provider $deps;@{close=$close;calls=$state.closes;disposes=$state.disposes}|ConvertTo-Json -Depth 10`);
 assert.equal(r.close.status,'CLOSED');assert.equal(r.calls,1);assert.equal(r.disposes,1);assert.equal(r.close.exitProof.exited,true);assert.equal(r.close.exitProof.pid,72);assert.equal(r.close.exitProof.startedUtc,'2026-11-17T00:00:00.0000000Z');assert.equal(r.close.exitProof.source,'GET_PROCESS_TIMES_RETAINED_QUERY_HANDLE');assert.deepEqual(r.close.remaining,[]);
});

for(const mode of ['drift','residual'])test('normal close '+mode+' failure stays UNKNOWN and preserves its first error',()=>{
 const change=mode==='drift'?'$state.drift=$true;':'$state.failResidual=$true;';
 const r=ps(closeSeed+change+`$close=Close-P2FifthOwnedProcess $a 'C:\fixture' $pin $provider $deps;@{close=$close;calls=$state.closes}|ConvertTo-Json -Depth 10`);
 assert.equal(r.close.status,'UNKNOWN');assert.ok(r.close.error);assert.equal(r.calls,mode==='drift'?0:1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/u);
});

test('close wrapper Dispose failure retains private ownership until session cleanup can retry normally',()=>{
 const r=ps(closeSeed+`$script:P2WrapperRecovery=[Collections.Generic.List[object]]::new();$session=@{runner=$null;callbacks=$null;guiProvider=$null;guiPin=$null;wrapperRecovery=$script:P2WrapperRecovery};$state.failDispose=$true;$close=Close-P2FifthOwnedProcess $a 'C:\fixture' $pin $provider $deps;$retained=$script:P2WrapperRecovery.Count;$first=Stop-P2FifthRecorderSession $session;$state.failDispose=$false;$last=Stop-P2FifthRecorderSession $session;@{retained=$retained;close=$close;first=$first;last=$last;remaining=$script:P2WrapperRecovery.Count;disposes=$state.disposes}|ConvertTo-Json -Depth 12`);
 assert.equal(r.close.status,'UNKNOWN');assert.equal(r.retained,1);assert.equal(r.first.callerCleanup.verified,false);assert.equal(r.last.callerCleanup.verified,true);assert.equal(r.remaining,0);assert.equal(r.disposes,3);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|"process"/iu);
});

test('new guards bind only05 fourteen dependencies thirteen required roots and fixed recorder budgets',()=>{
 const r=ps(`@{run05=($source-match"p2-readiness-diag-20261117-05");manifest14=($source-match'Count-ne14');root15=($source-match'Count-ne15');roots13=(@(Get-P2FifthAdditionalRoots).Count-eq13-and$source-match'additionalRoots=13');recorder=($source-match'pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200');reports=($source-match'recorder-report.json'-and$source-match'close-proof.json')}|ConvertTo-Json`);
 assert.ok(Object.values(r).every(Boolean),JSON.stringify(r));
});
test('guest validates ten literal flat pins and verifies them independently on both protection passes',()=>{
 const r=ps(`$paths=@(Get-P2FifthFlatEvidencePaths);$pins=@($paths|ForEach-Object{[pscustomobject]@{path=$_;bytes=1;sha256=('a'*64)}});$script:flatReads=0;function Initialize-P2DirectoryId{};function Get-P2FilePin($path){$script:flatReads++;[pscustomobject]@{path=$path;bytes=1;sha256=('a'*64)}};$c=@{protection=@{directories=@();files=@();additionalRoots=@();flatEvidenceFiles=$pins};installPins=@()};$before=Get-P2Protection $c;$after=Get-P2Protection $c;$bad=$false;$pins[0].path='C:\\wrong';try{Assert-P2FifthFlatEvidencePins $pins}catch{$bad=$true};@{paths=$paths;beforeCount=@($before.flatEvidenceFiles).Count;afterCount=@($after.flatEvidenceFiles).Count;reads=$script:flatReads;badRejected=$bad;summaryCount=($source-match'flatEvidenceFiles=10')}|ConvertTo-Json -Depth 5`);
 assert.equal(r.paths.length,10);assert.match(r.paths[0],/p2-protection-paths-20261117-01-paths\.json$/u);assert.match(r.paths[9],/p2-protection-paths-20261117-01-cleanup\.json$/u);assert.equal(r.beforeCount,10);assert.equal(r.afterCount,10);assert.equal(r.reads,20);assert.equal(r.badRejected,true);assert.equal(r.summaryCount,true);
});
test('guest rejects malformed flat pin schema before reading any protected evidence',()=>{
 const r=ps(`$script:reads=0;function Get-P2FilePin($path){$script:reads++;throw 'PRIVATE_UNEXPECTED_READ'};function Initialize-P2DirectoryId{};$out=@();foreach($mode in @('missing','count','order','bytes','sha','extra')){$pins=@(Get-P2FifthFlatEvidencePaths|ForEach-Object{[pscustomobject]@{path=$_;bytes=1;sha256=('a'*64)}});switch($mode){missing{$pins=$null}count{$pins=$pins[0..8]}order{$swap=$pins[0];$pins[0]=$pins[1];$pins[1]=$swap}bytes{$pins[0].bytes='1'}sha{$pins[0].sha256=('A'*64)}extra{$pins[0]|Add-Member NoteProperty privateValue 'PRIVATE'}};$c=@{protection=@{directories=@();files=@();additionalRoots=@();flatEvidenceFiles=$pins};installPins=@()};$rejected=$false;try{$null=Get-P2Protection $c}catch{$rejected=($_.Exception.Message-ceq'P2_FLAT_EVIDENCE_SCHEMA')};$out+=@([pscustomobject]@{mode=$mode;rejected=$rejected})};@{rows=$out;reads=$script:reads}|ConvertTo-Json -Depth 5`);
 assert.equal(r.reads,0);assert.equal(r.rows.length,6);assert.ok(r.rows.every(row=>row.rejected),JSON.stringify(r));
});

test('the concrete fifth capture helper integrates the actual runner and native callback bundle using only fake sources',()=>{
 const nativeTest=fs.readFileSync(path.resolve('tests/product/wb08-p2-recorder-native-entry.test.mjs'),'utf8');
 const worker=nativeTest.match(/const workerFixture=String\.raw`([\s\S]*?)`;/u)?.[1];const seed=nativeTest.match(/const seed=String\.raw`([\s\S]*?)`;/u)?.[1];assert.ok(worker&&seed);
 // The assertion covers worker wiring. Real process timing is covered by the native EXIT fixture.
 const clock='Clock={$script:watch.ElapsedMilliseconds}';
 assert.equal(worker.split(clock).length,2);
 const deterministicWorker=worker.replace(clock,'Clock={$script:fifthTick++;[long]$script:fifthTick}');
 const modules=['recorder.ps1','provider.ps1','runner.ps1','entry.ps1','native-entry.ps1'].map(f=>q(path.join(moduleRoot,f))).join(',');
 const r=ps(`${seed};foreach($p in @(${modules})){. ([scriptblock]::Create([IO.File]::ReadAllText($p)))};$shared=[hashtable]::Synchronized(@{Phase=0;WorkerReleases=0});$born=[DateTime]::UtcNow.AddSeconds(-1);$pin.StartedUtc=$born.ToString('o');$launcher.startedUtc=$pin.StartedUtc;$provider.Metadata={param($held,$row)$shared.Phase=1;$launcher}.GetNewClosure();$config.run='p2-readiness-diag-20261117-05';$config.recorder=@{pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200};$setup=${q(`$script:fifthTick=[long]0\n${deterministicWorker}`)};$factory={param($c,$m)$c.Fixture=$shared;$c.Born=$born.ToString('o');Start-P2RecorderRunner -Config $c -ProviderFactory {param($rc)New-NativeEntryWorkerFixture $rc} -SetupScript $setup -ModuleRoot $m}.GetNewClosure();$deps=@{StartRunner=$factory;CallerProvider=$provider;StartProcess={param($i,$r)$f.starts++;$process}.GetNewClosure()};$session=@{budget=@{starts=0;launchAttempted=$false}};$entry=$null;$stop=$null;try{$entry=Invoke-P2FifthCapture $config ${q(moduleRoot)} $session $deps}finally{if($session.runner){$stop=Stop-P2RecorderRunner $session.runner}};@{entry=$entry;starts=$session.budget.starts;disposes=$f.disposes;stop=$stop}|ConvertTo-Json -Depth 20`);
 assert.ok(r.entry.anchor,JSON.stringify(r));assert.equal(r.entry.anchor.mainPid,72);assert.equal(r.starts,1);assert.equal(r.disposes,1);assert.equal(r.stop.cleanup.verified,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|commandLine|windowTitle/iu);
});
