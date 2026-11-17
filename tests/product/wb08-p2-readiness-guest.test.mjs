import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const readiness=path.resolve('tools/wb08/r4-round17/initial-readiness.ps1');
const q=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body){
 assert.ok(fs.existsSync(source),'Independent P2 guest diagnostic must exist');
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(source)},[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors);if($errors.Count){throw 'P2_PARSE_FAILED'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}
function withTemp(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-p2-test-'));
 try{return fn(root);}finally{const actual=fs.realpathSync(root);assert.equal(path.dirname(actual).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.match(path.basename(actual),/^wb08-p2-test-/u);fs.rmSync(actual,{recursive:true,force:true});}
}

test('PS5.1 parses the diagnostic; only one launch, sample, verdict and normal-close call exist',()=>{
 const result=ps(`$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});[ordered]@{version=$PSVersionTable.PSVersion.ToString();starts=@($commands|Where-Object{$_-eq'Start-Process'}).Count;samples=@($commands|Where-Object{$_-eq'Read-R17InitialSample'}).Count;verdicts=@($commands|Where-Object{$_-eq'Get-R17InitialVerdict'}).Count;closes=@($methods|Where-Object{$_-eq'CloseMainWindow'}).Count;forbidden=@($commands|Where-Object{$_-match'^(Stop-Process|Wait-R17InitialReadiness|Invoke-R17Control|Set-R17CaseLabel|taskkill)$'});kills=@($methods|Where-Object{$_-match'^(Kill|Terminate)$'})}|ConvertTo-Json -Depth 5`);
 assert.match(result.version,/^5\.1\./u);assert.equal(result.starts,1);assert.equal(result.samples,1);assert.equal(result.verdicts,1);assert.equal(result.closes,1);assert.deepEqual(result.forbidden,[]);assert.deepEqual(result.kills,[]);
});

test('P1 extraction returns only the nine selected definitions and never its entry point or polling',()=>{
 const result=ps(`$text=Get-P2ReadinessDefinitions ${q(readiness)};$errors=$null;$t=$null;$a=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$errors);[ordered]@{errors=$errors.Count;names=@($a.EndBlock.Statements|ForEach-Object{$_.Name});polling=($text-match'function Wait-R17InitialReadiness');entry=($text-match'Get-R17ReadinessStartAnchor') }|ConvertTo-Json -Depth 5`);
 assert.equal(result.errors,0);assert.equal(result.names.length,9);assert.equal(result.polling,false);assert.equal(result.entry,false);assert.ok(result.names.includes('Read-R17InitialSample'));assert.ok(result.names.includes('Get-R17FieldCandidates'));
});

test('CreateNew claims reject reuse without changing the first bytes',()=>withTemp(root=>{
 const result=ps(`$path=${q(path.join(root,'sample.claim.json'))};Write-P2NewJson $path @{attempt=1};$before=[IO.File]::ReadAllText($path);$rejected=$false;try{Write-P2NewJson $path @{attempt=2}}catch{$rejected=$true};[ordered]@{rejected=$rejected;unchanged=($before-ceq[IO.File]::ReadAllText($path))}|ConvertTo-Json`);
 assert.deepEqual(result,{rejected:true,unchanged:true});
}));

test('one sample attempt consumes its budget even when provider throws; errors never copy its message',()=>withTemp(root=>{
 const result=ps(`$script:P2Root=${q(root)};$script:P2Samples=0;$script:reads=0;$script:verdicts=0;function Read-R17InitialSample{param($a)$script:reads++;throw 'PRIVATE_PROVIDER_BODY'};function Get-R17InitialVerdict{param($s)$script:verdicts++;@{status='BLOCKED'}};$first=$null;try{Invoke-P2SingleSample @{mainPid=71}}catch{$first=Get-P2SafeError $_ 'SAMPLE'};$second=$null;try{Invoke-P2SingleSample @{mainPid=71}}catch{$second=Get-P2SafeError $_ 'SAMPLE'};[ordered]@{samples=$script:P2Samples;reads=$script:reads;verdicts=$script:verdicts;first=$first;second=$second}|ConvertTo-Json -Depth 5`);
 assert.equal(result.samples,1);assert.equal(result.reads,1);assert.equal(result.verdicts,0);assert.equal(result.second.code,'P2_SAMPLE_BUDGET_SPENT');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PROVIDER_BODY/u);
}));

test('a PENDING verdict is saved as one observation without rereading',()=>withTemp(root=>{
 const result=ps(`$script:P2Root=${q(root)};$script:P2Samples=0;$script:reads=0;$script:verdicts=0;function Read-R17InitialSample{param($a)$script:reads++;[pscustomobject]@{contextError='PRIVATE_PROVIDER_BODY';mainRect=@{width=1;height=1};fields=@();buttons=@();treeDiagnostics=@{complete=$false};fieldCandidates=@()}};function Get-R17InitialVerdict{param($s)$script:verdicts++;@{status='PENDING_INITIAL_STATUS'}};$r=Invoke-P2SingleSample @{mainPid=71};[ordered]@{samples=$script:P2Samples;reads=$script:reads;verdicts=$script:verdicts;result=$r}|ConvertTo-Json -Depth 8`);
 assert.equal(result.samples,1);assert.equal(result.reads,1);assert.equal(result.verdicts,1);assert.equal(result.result.verdict.status,'PENDING_INITIAL_STATUS');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PROVIDER_BODY/u);assert.ok(result.result.sample.visible);
}));

test('binding rejects changed PID, start time, session, executable, account or handle',()=>{
 const result=ps(`$a=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:00.0000000Z';session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=123};$rejected=0;foreach($key in @('mainPid','startedUtc','session','exe','account','handle')){$p=$a|ConvertTo-Json|ConvertFrom-Json;if($key-in@('mainPid','session','handle')){$p.$key=999}else{$p.$key='different'};try{Assert-P2ProcessBinding $p $a;throw 'ACCEPTED'}catch{if($_.Exception.Message-eq'ACCEPTED'){throw};$rejected++}};[ordered]@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,6);
});

test('manifest closure rejects missing, colliding and traversal dependencies before execution',()=>withTemp(root=>{
 const result=ps(`$r=${q(root)};$names=@('config.json','readiness.ps1','diagnose.ps1','driver.mjs','prepare.mjs','transport.mjs');foreach($name in $names){[IO.File]::WriteAllText((Join-Path $r $name),'fixture')};$rows=@(foreach($name in $names){$b=[IO.File]::ReadAllBytes((Join-Path $r $name));@{name=$name;bytes=$b.Length;sha256=(Get-P2Sha $b)}});$m=@{kind='WB08_P2_TOOL_MANIFEST';run='p2-readiness-diag-20261117-01';files=$rows};[IO.File]::WriteAllText((Join-Path $r 'manifest.json'),($m|ConvertTo-Json -Depth 5));$good=Assert-P2Manifest $r;$rejected=0;foreach($mode in @('missing','duplicate','traversal','collision')){$bad=$m|ConvertTo-Json -Depth 6|ConvertFrom-Json;switch($mode){missing{$bad.files=@($bad.files|Select-Object -First 2)}duplicate{$bad.files[2].name='CONFIG.JSON'}traversal{$bad.files[2].name='../diagnose.ps1'}collision{[IO.File]::WriteAllText((Join-Path $r 'sample.claim.json'),'existing')}};[IO.File]::WriteAllText((Join-Path $r 'manifest.json'),($bad|ConvertTo-Json -Depth 5));try{$null=Assert-P2Manifest $r;throw 'ACCEPTED'}catch{if($_.Exception.Message-eq'ACCEPTED'){throw};$rejected++}};[ordered]@{good=$good.files.Count;rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.good,6);assert.equal(result.rejected,4);
}));

test('ordinary context rejects policy, scope, elevation, session, identity and command drift',()=>{
 const result=ps(`$seed=[pscustomobject]@{identity='DESKTOP-NTBK127\\小李';session=1;elevated=$false;psVersion='5.1.26100.1';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});commandLine='powershell.exe -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand fixture'};Assert-P2OrdinaryContext $seed;$rejected=0;foreach($mode in @('identity','session','elevated','version','apartment','effective','process','scopeName','scopePolicy','bypass','profile')){$c=$seed|ConvertTo-Json -Depth 6|ConvertFrom-Json;switch($mode){identity{$c.identity='fixture'}session{$c.session=2}elevated{$c.elevated=$true}version{$c.psVersion='7.0'}apartment{$c.apartment='MTA'}effective{$c.effectivePolicy='Bypass'}process{$c.processPolicy='Bypass'}scopeName{$c.scopes[0].scope='Unknown'}scopePolicy{$c.scopes[0].policy='RemoteSigned'}bypass{$c.commandLine+=' -ExecutionPolicy Bypass'}profile{$c.commandLine=$c.commandLine.Replace('-NoProfile','')}};try{Assert-P2OrdinaryContext $c;throw 'ACCEPTED'}catch{if($_.Exception.Message-eq'ACCEPTED'){throw};$rejected++}};@{rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.rejected,11);
});

test('normal close is called once only for the unchanged owned process',()=>{
 const result=ps(`$script:closeFixture=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:00.0000000Z';session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=123};$script:closeCalls=0;$script:drift=$false;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {$script:closeCalls++;return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)$o=$script:closeFixture|ConvertTo-Json|ConvertFrom-Json;if($script:drift){$o.startedUtc='different'};$o};function Get-P2Candidates{param($Install)@()};$normal=Close-P2OwnedProcess $script:closeFixture 'C:\\fixture';$script:drift=$true;$blocked=Close-P2OwnedProcess $script:closeFixture 'C:\\fixture';@{calls=$script:closeCalls;normal=$normal;blocked=$blocked}|ConvertTo-Json -Depth 7`);
 assert.equal(result.calls,1);assert.equal(result.normal.status,'CLOSED');assert.equal(result.normal.closeCalls,1);assert.equal(result.normal.forceUsed,false);assert.deepEqual(result.normal.remaining,[]);assert.equal(result.blocked.closeCalls,0);assert.equal(result.blocked.status,'UNKNOWN');assert.equal(result.blocked.error.code,'P2_PROCESS_ANCHOR_CHANGED');
});

test('an early anchor with no handle still normally closes its same process after a window appears',()=>{
 const result=ps(`$script:early=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:00.0000000Z';session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=0};$script:closeCalls=0;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {$script:closeCalls++;return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)$o=$script:early|ConvertTo-Json|ConvertFrom-Json;$o.handle=123;$o};function Get-P2Candidates{param($Install)@()};$r=Close-P2OwnedProcess $script:early 'C:\\fixture';@{calls=$script:closeCalls;result=$r}|ConvertTo-Json -Depth 7`);
 assert.equal(result.calls,1);assert.equal(result.result.status,'CLOSED');assert.equal(result.result.normalCloseRequested,true);
});

test('an absent anchor remains UNKNOWN even if no candidates remain',()=>{
 const result=ps(`function Get-P2Candidates{param($Install)@()};Close-P2OwnedProcess $null 'C:\\fixture'|ConvertTo-Json -Depth 7`);
 assert.equal(result.status,'UNKNOWN');assert.equal(result.closeCalls,0);assert.equal(result.error.code,'P2_CLOSE_ANCHOR_UNAVAILABLE');assert.deepEqual(result.remaining,[]);
});

test('an absent anchor reports unknown remaining processes without attempting close or polling',()=>{
 const result=ps(`$script:remainingReads=0;function Get-P2Candidates{param($Install)$script:remainingReads++;if($script:remainingReads-eq1){[pscustomobject]@{ProcessId=71;ExecutablePath='C:\\fixture\\electron.exe'}}};$r=Close-P2OwnedProcess $null 'C:\\fixture';@{reads=$script:remainingReads;result=$r}|ConvertTo-Json -Depth 7`);
 assert.equal(result.reads,1);assert.equal(result.result.status,'UNKNOWN');assert.equal(result.result.remaining[0].ProcessId,71);assert.equal(result.result.closeCalls,0);
});

test('early binding accepts a new owned main process before any window and excludes renderer or old processes',()=>{
 const result=ps(`$script:launchTime=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();$exe='C:\\fixture\\runtime\\electron\\electron.exe';$main=[pscustomobject]@{ProcessId=71;ExecutablePath=$exe;CommandLine='electron.exe app';CreationDate=$script:launchTime.AddSeconds(1)};$renderer=[pscustomobject]@{ProcessId=72;ExecutablePath=$exe;CommandLine='electron.exe --type=renderer app';CreationDate=$script:launchTime.AddSeconds(1)};$script:rows=@($main,$renderer);$script:identityReads=0;function Get-CimInstance{[CmdletBinding()]param($ClassName,$Filter)$script:rows};function Get-P2ProcessIdentity{param($ProcessId)$script:identityReads++;[ordered]@{mainPid=$ProcessId;startedUtc=$script:launchTime.AddSeconds(1).ToString('o');session=1;exe='C:\\fixture\\runtime\\electron\\electron.exe';account='fixture\\user';handle=0;appName=''}};$a=Find-P2EarlyAnchor 'C:\\fixture' 'fixture\\user' $script:launchTime 90;$firstReads=$script:identityReads;$duplicate=$main|ConvertTo-Json|ConvertFrom-Json;$duplicate.ProcessId=73;$duplicate.CreationDate=$main.CreationDate;$script:rows=@($main,$duplicate,$renderer);$rejected=$false;try{$null=Find-P2EarlyAnchor 'C:\\fixture' 'fixture\\user' $script:launchTime 90}catch{$rejected=($_.Exception.Message-ceq'P2_UNIQUE_STARTED_PROCESS_REQUIRED')};$main.CreationDate=$script:launchTime.AddSeconds(-1);$script:rows=@($main,$renderer);$old=Find-P2EarlyAnchor 'C:\\fixture' 'fixture\\user' $script:launchTime 90;@{anchor=$a;firstReads=$firstReads;rejected=$rejected;oldWasNull=($null-eq$old)}|ConvertTo-Json -Depth 7`);
 assert.equal(result.anchor.mainPid,71);assert.equal(result.anchor.handle,0);assert.equal(result.anchor.bindingStage,'PROCESS');assert.equal(result.firstReads,1);assert.equal(result.rejected,true);assert.equal(result.oldWasNull,true);
});

test('window anchor upgrades only the already bound PID and preserves launch metadata',()=>{
 const result=ps(`$script:early=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:00.0000000Z';session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=0;entry='C:\\fixture\\start-portable.cmd';launcherPid=90;launcher='cmd.exe';parameters='/d /c start-portable.cmd';run='p2-readiness-diag-20261117-01';expectedApplicationName='fixture'};$script:handle=0;function Get-P2ProcessIdentity{param($ProcessId)[ordered]@{mainPid=$ProcessId;startedUtc=$script:early.startedUtc;session=1;exe=$script:early.exe;account=$script:early.account;handle=$script:handle}};$none=Get-P2WindowAnchor $script:early;$script:handle=123;$full=Get-P2WindowAnchor $script:early;@{none=($null-eq$none);full=$full}|ConvertTo-Json -Depth 6`);
 assert.equal(result.none,true);assert.equal(result.full.mainPid,71);assert.equal(result.full.handle,123);assert.equal(result.full.bindingStage,'WINDOW');assert.equal(result.full.launcherPid,90);
});

test('normal close refuses PID or start drift and still records the observed remaining processes',()=>{
 const result=ps(`$script:early=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:00.0000000Z';session=1;exe='C:\\fixture\\electron.exe';account='fixture\\user';handle=0};$script:closeCalls=0;function Get-Process{[CmdletBinding()]param($Id)$o=[pscustomobject]@{};$o|Add-Member ScriptMethod CloseMainWindow {$script:closeCalls++;return $true};$o};function Get-P2ProcessIdentity{param($ProcessId)$o=$script:early|ConvertTo-Json|ConvertFrom-Json;if($script:drift-ceq'mainPid'){$o.mainPid=72}else{$o.startedUtc='different'};$o};function Get-P2Candidates{param($Install)[pscustomobject]@{ProcessId=71;ExecutablePath='C:\\fixture\\electron.exe'}};$results=@(foreach($script:drift in @('mainPid','startedUtc')){Close-P2OwnedProcess $script:early 'C:\\fixture'});@{calls=$script:closeCalls;results=$results}|ConvertTo-Json -Depth 7`);
 assert.equal(result.calls,0);for(const r of result.results){assert.equal(r.status,'UNKNOWN');assert.equal(r.closeCalls,0);assert.equal(r.error.code,'P2_PROCESS_ANCHOR_CHANGED');assert.equal(r.remaining[0].ProcessId,71);assert.equal(r.remainingChecked,true);}
});

test('protected file bytes are checked without parsing case content',()=>withTemp(root=>{
 const result=ps(`$p=${q(path.join(root,'opaque.bin'))};[IO.File]::WriteAllBytes($p,[byte[]]@(1,2,3));$pin=Get-P2FilePin $p;$valid=@(Assert-P2FilePins @($pin));[IO.File]::WriteAllBytes($p,[byte[]]@(3,2,1));$rejected=$false;try{$null=Assert-P2FilePins @($pin)}catch{$rejected=($_.Exception.Message-ceq'P2_PROTECTED_FILE_CHANGED')};@{valid=$valid.Count;rejected=$rejected}|ConvertTo-Json`);
 assert.equal(result.valid,1);assert.equal(result.rejected,true);
}));
