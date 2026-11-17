import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const q=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body){
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'P2_PARSE_FAILED'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}
const seed=`
$install='C:\\fixture';$account='fixture\\user';$notBefore=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();
$cmd=[pscustomobject]@{mainPid=90;startedUtc='2026-11-17T00:00:00.0000000Z';parentPid=80;account=$account;session=1;exe=(Join-Path $env:SystemRoot 'System32\\cmd.exe');handle=0;appName='';role='CMD';argumentKind='START_PORTABLE'};
$boot=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:01.0000000Z';parentPid=90;account=$account;session=1;exe='C:\\fixture\\runtime\\electron\\electron.exe';handle=0;appName='';role='BOOTSTRAP';argumentKind='PORTABLE_START'};
$gui=[pscustomobject]@{mainPid=72;startedUtc='2026-11-17T00:00:02.0000000Z';parentPid=71;account=$account;session=1;exe='C:\\fixture\\runtime\\electron\\electron.exe';handle=0;appName='Fixture window';role='GUI';argumentKind='INSTALL_ROOT'};
function At([double]$seconds){$notBefore.AddSeconds($seconds)}
function Copy-Node($node){$node|ConvertTo-Json|ConvertFrom-Json}
function Set-FixtureRetainedPin($node,[bool]$retained){if($node-is[Collections.IDictionary]){$node['pinRetained']=$retained}else{$node|Add-Member -NotePropertyName pinRetained -NotePropertyValue $retained -Force}}
`;
function lineage(body){return ps(seed+`$state=New-P2LaunchState $cmd $install $account $notBefore;`+body);}

test('bootstrap exit hands off to the already proved GUI and records only the three safe process layers',()=>{
 const result=lineage(`$first=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$second=Update-P2LaunchState $state @($boot,$gui) (At 2.5);$gui.handle=123;$anchor=Update-P2LaunchState $state @($gui) (At 3);[ordered]@{firstWasNull=($null-eq$first);secondWasNull=($null-eq$second);anchor=$anchor;nodes=$state.nodes}|ConvertTo-Json -Depth 15`);
 assert.equal(result.firstWasNull,true);assert.equal(result.secondWasNull,true);
 assert.equal(result.anchor.mainPid,72);assert.equal(result.anchor.parentPid,71);assert.equal(result.anchor.handle,123);assert.equal(result.anchor.role,'GUI');assert.equal(result.anchor.bindingStage,'WINDOW');
 assert.deepEqual(result.nodes.map(row=>[row.mainPid,row.parentPid,row.role,row.argumentKind]),[[90,80,'CMD','START_PORTABLE'],[71,90,'BOOTSTRAP','PORTABLE_START'],[72,71,'GUI','INSTALL_ROOT']]);
 assert.deepEqual(result.anchor.lineage.map(row=>row.mainPid),[90,71,72]);
 for(const node of result.nodes){for(const key of ['mainPid','startedUtc','parentPid','account','session','exe'])assert.ok(Object.hasOwn(node,key),key);assert.equal(node.account,String.raw`fixture\user`);assert.equal(node.session,1);assert.equal(Object.hasOwn(node,'commandLine'),false);assert.equal(Object.hasOwn(node,'CommandLine'),false);}
});

for(const mode of ['bootstrap-parent','gui-parent','parent-not-observed']){
 test('lineage rejects '+mode+' instead of adopting an unproved child',()=>{
  const result=lineage(`$mode=${q(mode)};$rejected=$false;try{if($mode-ceq'bootstrap-parent'){$boot.parentPid=999;$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5)}elseif($mode-ceq'gui-parent'){$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$gui.parentPid=90;$null=Update-P2LaunchState $state @($boot,$gui) (At 2.5)}else{$null=Update-P2LaunchState $state @($gui) (At 2.5)}}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
  assert.equal(result.rejected,true);
 });
}

for(const field of ['startedUtc','account','session','exe','parentPid']){
 test('lineage rejects observed process identity drift in '+field,()=>{
  const result=lineage(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$changed=Copy-Node $boot;switch(${q(field)}){startedUtc{$changed.startedUtc='2026-11-17T00:00:01.2000000Z'}account{$changed.account='other\\user'}session{$changed.session=2}exe{$changed.exe='C:\\foreign\\electron.exe'}parentPid{$changed.parentPid=999}};$rejected=$false;try{$null=Update-P2LaunchState $state @($changed) (At 2)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
  assert.equal(result.rejected,true);
 });
}

test('lineage refuses multiple owned GUI candidates even if only one has a window handle',()=>{
 const result=lineage(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$other=Copy-Node $gui;$other.mainPid=73;$gui.handle=123;$rejected=$false;try{$null=Update-P2LaunchState $state @($boot,$gui,$other) (At 2.5)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,true);
});

test('lineage refuses an unapproved argument role rather than recording a raw command line',()=>{
 const result=lineage(`$boot.argumentKind='ARBITRARY_ARGUMENTS';$rejected=$false;try{$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,true);
});

test('lineage refuses an unseen handoff when the absent bootstrap has no retained pin',()=>{
 const result=lineage(`function Test-P2RetainedPin($Node){return $false};function Get-P2PinExitUtc($Node){return $null};$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);foreach($node in $state.nodes){Set-FixtureRetainedPin $node $false};$null=Update-P2LaunchState $state @() (At 1.8);$gui.handle=123;$rejected=$false;try{$null=Update-P2LaunchState $state @($gui) (At 3)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,true);
});

test('a retained bootstrap pin proves a GUI first observed after bootstrap exit',()=>{
 const result=lineage(`function Test-P2RetainedPin($Node){return ($Node.pinRetained-eq$true)};function Get-P2PinExitUtc($Node){if($Node.mainPid-eq90){return (At 1.7)};if($Node.mainPid-eq71){return (At 2.4)};return $null};$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);foreach($node in $state.nodes){Set-FixtureRetainedPin $node $true};$gui.handle=123;$anchor=Update-P2LaunchState $state @($gui) (At 3);@{anchor=$anchor;retainedParent=(@($state.nodes|Where-Object{$_.mainPid-eq71})[0].pinRetained)}|ConvertTo-Json -Depth 15`);
 assert.equal(result.retainedParent,true);assert.equal(result.anchor.mainPid,72);assert.equal(result.anchor.parentPid,71);assert.equal(result.anchor.handle,123);assert.equal(result.anchor.role,'GUI');assert.equal(result.anchor.bindingStage,'WINDOW');
 assert.deepEqual(result.anchor.lineage.map(row=>row.mainPid),[90,71,72]);
});

test('a retained bootstrap pin cannot prove a GUI born after the actual bootstrap exit',()=>{
 const result=lineage(`function Test-P2RetainedPin($Node){return ($Node.pinRetained-eq$true)};function Get-P2PinExitUtc($Node){if($Node.mainPid-eq90){return (At 1.7)};if($Node.mainPid-eq71){return (At 1.9)};return $null};$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);foreach($node in $state.nodes){Set-FixtureRetainedPin $node $true};$gui.handle=123;$rejected=$false;try{$null=Update-P2LaunchState $state @($gui) (At 3)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,true);
});

test('a retained flag cannot replace a verified private process pin',()=>{
 const result=lineage(`function Test-P2RetainedPin($Node){return $false};function Get-P2PinExitUtc($Node){return (At 2.4)};$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);foreach($node in $state.nodes){Set-FixtureRetainedPin $node $true};$gui.handle=123;$rejected=$false;try{$null=Update-P2LaunchState $state @($gui) (At 3)}catch{$rejected=$true};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,true);
});

test('safe lineage records never copy raw command lines supplied by a process provider',()=>{
 const result=lineage(`$cmd|Add-Member -NotePropertyName commandLine -NotePropertyValue 'PRIVATE_CMD_CREDENTIAL';$boot|Add-Member -NotePropertyName CommandLine -NotePropertyValue 'PRIVATE_BOOT_CREDENTIAL';$gui|Add-Member -NotePropertyName commandLine -NotePropertyValue 'PRIVATE_GUI_CREDENTIAL';$state=New-P2LaunchState $cmd $install $account $notBefore;$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$gui.handle=123;$anchor=Update-P2LaunchState $state @($boot,$gui) (At 2.5);@{anchor=$anchor;nodes=$state.nodes}|ConvertTo-Json -Depth 15`);
 assert.equal(result.anchor.mainPid,72);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_(?:CMD|BOOT|GUI)_CREDENTIAL|commandLine/iu);
});

test('a proved GUI with no window is retained without fixing an anchor',()=>{
 const result=lineage(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$anchor=Update-P2LaunchState $state @($boot,$gui) (At 2.5);@{noAnchor=($null-eq$anchor);guiRecorded=(@($state.nodes|Where-Object{$_.mainPid-eq72}).Count-eq1)}|ConvertTo-Json`);
 assert.equal(result.noAnchor,true);assert.equal(result.guiRecorded,true);
});

test('a final remaining-process read failure stays UNKNOWN with null remaining and explicit errors',()=>{
 const result=ps(seed+`$script:gui=$gui;$script:gui.handle=123;$script:gui|Add-Member -NotePropertyName bindingStage -NotePropertyValue WINDOW;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)$script:gui};function Get-CimInstance{[CmdletBinding()]param($ClassName,$Filter)throw 'P2_FIXTURE_REMAINING_READ_FAILED'};Close-P2OwnedProcess $script:gui $install|ConvertTo-Json -Depth 12`);
 assert.equal(result.status,'UNKNOWN');assert.equal(result.remainingChecked,false);assert.equal(result.remaining,null);
 assert.ok(Array.isArray(result.errors));assert.ok(result.errors.length>0);assert.equal(result.forceUsed,false);
});

for(const fixture of ['null','incomplete','null-array','errors']){
 test('close refuses '+fixture+' remaining snapshot instead of promoting an empty-looking result',()=>{
  const result=ps(seed+`$script:gui=$gui;$script:gui.handle=123;$script:gui|Add-Member -NotePropertyName bindingStage -NotePropertyValue WINDOW;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)$script:gui};function Get-P2Candidates{param($Install)@()};function Get-P2CandidateSnapshot{param($Install)switch(${q(fixture)}){null{return $null}incomplete{return @{completed=$false;remaining=@();error=$null;errors=@()}}null-array{return @{completed=$true;remaining=$null;error=$null;errors=@()}}errors{return @{completed=$true;remaining=@();error=$null;errors=@(@{code='P2_FIXTURE_REMAINING_READ_FAILED'})}}}};Close-P2OwnedProcess $script:gui $install|ConvertTo-Json -Depth 12`);
  assert.equal(result.status,'UNKNOWN');assert.equal(result.remainingChecked,false);assert.equal(result.remaining,null);assert.ok(result.errors.length>0);
 });
}

test('argument roles accept only the exact portable command, bootstrap and GUI targets',()=>{
 const result=ps(seed+`$cmdExe=Join-Path $env:SystemRoot 'System32\\cmd.exe';$electron='C:\\fixture\\runtime\\electron\\electron.exe';$good=@(@{line=('"'+$cmdExe+'" /d /c start-portable.cmd');cmd=$true;want='CMD'},@{line=('"'+$electron+'" "C:\\fixture\\tools\\portable-start.mjs"');cmd=$false;want='BOOTSTRAP'},@{line=($electron+' C:\\fixture');cmd=$false;want='GUI'});$roles=@(foreach($row in $good){Get-P2ArgumentRole $row.line $install -Cmd:$row.cmd});$ignored=@(foreach($type in @('renderer','gpu-process','utility','crashpad-handler')){Get-P2ArgumentRole ('"'+$electron+'" --type='+$type+' --private=PRIVATE_RENDERER_TOKEN') $install});$rejected=0;foreach($row in $good){try{$null=Get-P2ArgumentRole ($row.line+' --extra') $install -Cmd:$row.cmd}catch{$rejected++}};foreach($line in @(('"'+$electron+'" --type=unapproved'),('"'+$electron+'" "C:\\foreign"'))){try{$null=Get-P2ArgumentRole $line $install}catch{$rejected++}};@{roles=$roles;ignored=$ignored;rejected=$rejected}|ConvertTo-Json`);
 assert.deepEqual(result.roles,['CMD','BOOTSTRAP','GUI']);assert.deepEqual(result.ignored,['IGNORE','IGNORE','IGNORE','IGNORE']);assert.equal(result.rejected,5);
});

const snapshotSeed=`
$state=New-P2LaunchState $cmd $install $account $notBefore;
$cmdLine='"'+(Join-Path $env:SystemRoot 'System32\\cmd.exe')+'" /d /c start-portable.cmd';
$script:provider=@([pscustomobject]@{ProcessId=90;ParentProcessId=80;ExecutablePath=$cmd.exe;CreationDate=[DateTime]::Parse($cmd.startedUtc);CommandLine=$cmdLine},[pscustomobject]@{ProcessId=71;ParentProcessId=90;ExecutablePath=$boot.exe;CreationDate=[DateTime]::Parse($boot.startedUtc);CommandLine='"C:\\fixture\\runtime\\electron\\electron.exe" "C:\\fixture\\tools\\portable-start.mjs"'},[pscustomobject]@{ProcessId=72;ParentProcessId=71;ExecutablePath=$gui.exe;CreationDate=[DateTime]::Parse($gui.startedUtc);CommandLine='"C:\\fixture\\runtime\\electron\\electron.exe" "C:\\fixture"'},[pscustomobject]@{ProcessId=73;ParentProcessId=72;ExecutablePath=$gui.exe;CreationDate=[DateTime]::Parse($gui.startedUtc);CommandLine='"C:\\fixture\\runtime\\electron\\electron.exe" --type=renderer --private=PRIVATE_RENDERER_TOKEN'});
$script:fixtureIdentities=@{'90'=$cmd;'71'=$boot;'72'=$gui};
function Get-CimInstance{[CmdletBinding()]param($ClassName,$Filter)$script:provider}
function Get-P2PinnedIdentity{param($ProcessId)$result=[ordered]@{};foreach($property in $script:fixtureIdentities[[string]$ProcessId].PSObject.Properties){$result[$property.Name]=$property.Value};$result}
`;
test('launch snapshots filter renderer rows and never copy private provider command lines',()=>{
 const result=ps(seed+snapshotSeed+`$rows=Get-P2LaunchSnapshot $state;@{rows=$rows}|ConvertTo-Json -Depth 12`);
 assert.deepEqual(result.rows.map(row=>[row.mainPid,row.role,row.argumentKind]),[[90,'CMD','START_PORTABLE'],[71,'BOOTSTRAP','PORTABLE_START'],[72,'GUI','INSTALL_ROOT']]);
 assert.doesNotMatch(JSON.stringify(result),/CommandLine|PRIVATE_RENDERER_TOKEN/iu);
});

test('launch snapshots reject an unknown role without exposing the original arguments',()=>{
 const result=ps(seed+snapshotSeed+`$script:provider[2].CommandLine+=' --inspect=PRIVATE_INSPECT_TOKEN';$fixtureFailure=$null;try{$null=Get-P2LaunchSnapshot $state}catch{$fixtureFailure=Get-P2SafeError $_ 'WINDOW'};@{error=$fixtureFailure}|ConvertTo-Json -Depth 5`);
 assert.equal(result.error.code,'P2_LINEAGE_ROLE_UNAPPROVED');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_INSPECT_TOKEN/u);
});

test('a tracked bootstrap PID changing into a renderer is identity drift, not an ignored process',()=>{
 const result=ps(seed+snapshotSeed+`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$script:provider[1].CommandLine='"C:\\fixture\\runtime\\electron\\electron.exe" --type=renderer --private=PRIVATE_CHANGED_ROLE';$fixtureFailure=$null;try{$null=Get-P2LaunchSnapshot $state}catch{$fixtureFailure=Get-P2SafeError $_ 'WINDOW'};@{failure=$fixtureFailure}|ConvertTo-Json -Depth 5`);
 assert.ok(result.failure,'a known bootstrap cannot disappear from the evidence by changing to an ignored role');assert.equal(result.failure.code,'P2_LINEAGE_IDENTITY_CHANGED');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_CHANGED_ROLE/u);
});

const pinSeed=`
$script:P2ProcessPins=@{};$script:pinEvents=New-Object 'Collections.Generic.List[string]';$script:disposed=0;
$process=[pscustomobject]@{Id=71;StartTime=[DateTime]::Parse($boot.startedUtc).ToUniversalTime()};
$process|Add-Member ScriptProperty Handle {$script:pinEvents.Add('handle');return [IntPtr]::new(1)};
$process|Add-Member ScriptMethod Dispose {$script:disposed++};
function Get-Process{[CmdletBinding()]param($Id)throw 'P2_FIXTURE_UNEXPECTED_OS_PROCESS_READ'}
function Get-P2ProcessIdentity{param($ProcessId)$script:pinEvents.Add('identity');$result=[ordered]@{};foreach($property in $boot.PSObject.Properties){$result[$property.Name]=$property.Value};$result}
`;
test('process identity is read only after the process handle has been retained',()=>{
 const result=ps(seed+pinSeed+`$actual=Get-P2PinnedIdentity 71 $process;@{pid=$actual.mainPid;events=@($script:pinEvents.ToArray());pins=$script:P2ProcessPins.Count;disposed=$script:disposed}|ConvertTo-Json`);
 assert.equal(result.pid,71);assert.deepEqual(result.events,['handle','identity']);assert.equal(result.pins,1);assert.equal(result.disposed,0);
});

for(const mode of ['zero-handle','null-handle','handle-access-failure','start-reuse']){
 test('process pins refuse '+mode+' and dispose the untrusted object',()=>{
  const result=ps(seed+pinSeed+`$mode=${q(mode)};if($mode-ceq'zero-handle'){$process|Add-Member ScriptProperty Handle {$script:pinEvents.Add('handle');return [IntPtr]::Zero} -Force}elseif($mode-ceq'null-handle'){$process|Add-Member ScriptProperty Handle {$script:pinEvents.Add('handle');return $null} -Force}elseif($mode-ceq'handle-access-failure'){$process|Add-Member ScriptProperty Handle {$script:pinEvents.Add('handle');throw 'P2_FIXTURE_HANDLE_ACCESS_FAILED'} -Force}else{$process.StartTime=$process.StartTime.AddSeconds(1)};$fixtureFailure=$null;try{$null=Get-P2PinnedIdentity 71 $process}catch{$fixtureFailure=Get-P2SafeError $_ 'WINDOW'};@{error=$fixtureFailure;pins=$script:P2ProcessPins.Count;disposed=$script:disposed;events=@($script:pinEvents.ToArray())}|ConvertTo-Json -Depth 6`);
  assert.ok(result.error);assert.equal(result.pins,0);assert.equal(result.disposed,1);
  if(mode==='start-reuse'){assert.equal(result.error.code,'P2_LINEAGE_PID_REUSED');assert.deepEqual(result.events,['handle','identity']);}else{assert.deepEqual(result.events,['handle']);}
 });
}

test('a real CLR process Handle getter exception is preserved before reading identity',()=>{
 const result=ps(seed+`Add-Type -TypeDefinition 'using System; public class P2ThrowingHandleFixture { public int Id {get;set;} public DateTime StartTime {get;set;} public IntPtr Handle {get {throw new InvalidOperationException("P2_FIXTURE_CLR_HANDLE_GETTER");}} public int DisposeCalls; public void Dispose(){DisposeCalls++;} }';$script:P2ProcessPins=@{};$script:identityReads=0;$p=New-Object P2ThrowingHandleFixture;$p.Id=71;$p.StartTime=[DateTime]::Parse($boot.startedUtc).ToUniversalTime();function Get-P2ProcessIdentity{param($ProcessId)$script:identityReads++;[ordered]@{mainPid=71;startedUtc='2026-11-17T00:00:01.0000000Z'}};$fixtureFailure=$null;try{$null=Get-P2PinnedIdentity 71 $p}catch{$fixtureFailure=Get-P2SafeError $_ 'WINDOW'};@{error=$fixtureFailure;reads=$script:identityReads;pins=$script:P2ProcessPins.Count;disposed=$p.DisposeCalls}|ConvertTo-Json -Depth 6`);
 assert.ok(result.error);assert.equal(result.reads,0);assert.equal(result.pins,0);assert.equal(result.disposed,1);
});

test('retained pin validation requires both the original start time and an accessible nonzero handle',()=>{
 const result=ps(seed+pinSeed+`$null=Get-P2PinnedIdentity 71 $process;$valid=Test-P2RetainedPin $boot;$changed=Copy-Node $boot;$changed.startedUtc='2026-11-17T00:00:09.0000000Z';$reused=Test-P2RetainedPin $changed;$process|Add-Member ScriptProperty Handle {return [IntPtr]::Zero} -Force;$zero=Test-P2RetainedPin $boot;$process|Add-Member ScriptProperty Handle {throw 'P2_FIXTURE_HANDLE_ACCESS_FAILED'} -Force;$inaccessible=Test-P2RetainedPin $boot;@{valid=$valid;reused=$reused;zero=$zero;inaccessible=$inaccessible}|ConvertTo-Json`);
 assert.deepEqual(result,{valid:true,reused:false,zero:false,inaccessible:false});
});

for(const mode of ['null-exited','string-exited','invalid-exit-time']){
 test('pin exit bounds reject '+mode+' provider state',()=>{
  const result=ps(seed+pinSeed+`$null=Get-P2PinnedIdentity 71 $process;$process|Add-Member -NotePropertyName HasExited -NotePropertyValue $true;$process|Add-Member -NotePropertyName ExitTime -NotePropertyValue (At 2.4);switch(${q(mode)}){null-exited{$process.HasExited=$null}string-exited{$process.HasExited='false'}invalid-exit-time{$process.ExitTime='2026-11-17T00:00:02.4000000Z'}};$fixtureFailure=$null;try{$null=Get-P2PinExitUtc $boot}catch{$fixtureFailure=Get-P2SafeError $_ 'WINDOW'};@{error=$fixtureFailure}|ConvertTo-Json -Depth 6`);
  assert.ok(result.error);
 });
}

test('a live retained process has no exit bound and its ExitTime getter is never accessed',()=>{
 const result=ps(seed+pinSeed+`$null=Get-P2PinnedIdentity 71 $process;$process|Add-Member -NotePropertyName HasExited -NotePropertyValue $false;$script:exitReads=0;$process|Add-Member ScriptProperty ExitTime {$script:exitReads++;throw 'P2_FIXTURE_LIVE_EXIT_TIME_READ'};$bound=Get-P2PinExitUtc $boot;@{bound=$bound;exitReads=$script:exitReads}|ConvertTo-Json`);
 assert.equal(result.bound,null);assert.equal(result.exitReads,0);
});

test('retained process pins are disposed once and removed at local cleanup',()=>{
 const result=ps(seed+pinSeed+`$null=Get-P2PinnedIdentity 71 $process;$second=[pscustomobject]@{};$second|Add-Member ScriptMethod Dispose {$script:disposed++};$script:P2ProcessPins['90']=@{process=$second;startedUtc=$cmd.startedUtc};Close-P2ProcessPins;Close-P2ProcessPins;@{disposed=$script:disposed;pins=$script:P2ProcessPins.Count}|ConvertTo-Json`);
 assert.equal(result.disposed,2);assert.equal(result.pins,0);
});

test('pin cleanup attempts every retained process even when each Dispose fails',()=>{
 const result=ps(seed+`$script:P2ProcessPins=@{};$script:releaseAttempts=New-Object 'Collections.Generic.List[string]';foreach($name in @('first','second')){$p=[pscustomobject]@{fixtureName=$name};$p|Add-Member ScriptMethod Dispose {$script:releaseAttempts.Add($this.fixtureName);throw 'P2_FIXTURE_PIN_DISPOSE_FAILURE'};$script:P2ProcessPins[$name]=@{process=$p;startedUtc=$boot.startedUtc}};$fixtureFailure=$null;try{Close-P2ProcessPins}catch{$fixtureFailure=Get-P2SafeError $_ 'PIN_RELEASE'};@{attempts=@($script:releaseAttempts.ToArray()|Sort-Object);failure=$fixtureFailure}|ConvertTo-Json -Depth 6`);
 assert.deepEqual(result.attempts,['first','second'],'each retained process must receive a release attempt regardless of hashtable order');
 assert.equal(result.failure.code,'P2_PROCESS_PIN_RELEASE_FAILED');
});

for(const mode of ['handle-drift','identity-access-failure']){
 test('GUI normal close refuses '+mode+' before requesting a window close',()=>{
  const result=ps(seed+`$gui.handle=123;$gui|Add-Member -NotePropertyName bindingStage -NotePropertyValue WINDOW;$script:gui=$gui;$script:closeCalls=0;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {$script:closeCalls++;return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)if(${q(mode)}-ceq'identity-access-failure'){throw 'P2_FIXTURE_IDENTITY_ACCESS_FAILED'};$actual=Copy-Node $script:gui;$actual.handle=999;$actual};function Get-P2CandidateSnapshot{param($Install)@{completed=$true;remaining=@();error=$null;errors=@()}};$closed=Close-P2OwnedProcess $gui $install;@{calls=$script:closeCalls;closed=$closed}|ConvertTo-Json -Depth 10`);
  assert.equal(result.calls,0);assert.equal(result.closed.closeCalls,0);assert.equal(result.closed.normalCloseRequested,false);assert.equal(result.closed.status,'UNKNOWN');assert.equal(result.closed.forceUsed,false);assert.ok(result.closed.errors.length>0);
  if(mode==='handle-drift')assert.equal(result.closed.error.code,'P2_PROCESS_ANCHOR_CHANGED');
 });
}
