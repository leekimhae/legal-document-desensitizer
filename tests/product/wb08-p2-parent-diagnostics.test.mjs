import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const q=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body){
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$parseErrors=$null;$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$parseErrors);if($parseErrors.Count){throw 'P2_FIXTURE_SOURCE_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}
const seed=`
$install='C:\\fixture';$account='fixture\\user';$notBefore=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();
$cmd=[pscustomobject]@{mainPid=90;startedUtc='2026-11-17T00:00:00.0000000Z';parentPid=80;account=$account;session=1;exe=(Join-Path $env:SystemRoot 'System32\\cmd.exe');handle=0;appName='';role='CMD';argumentKind='START_PORTABLE'};
$boot=[pscustomobject]@{mainPid=71;startedUtc='2026-11-17T00:00:01.0000000Z';parentPid=90;account=$account;session=1;exe='C:\\fixture\\runtime\\electron\\electron.exe';handle=0;appName='';role='BOOTSTRAP';argumentKind='PORTABLE_START'};
$gui=[pscustomobject]@{mainPid=72;startedUtc='2026-11-17T00:00:02.0000000Z';parentPid=71;account=$account;session=1;exe='C:\\fixture\\runtime\\electron\\electron.exe';handle=123;appName='fixture';role='GUI';argumentKind='INSTALL_ROOT'};
function At([double]$seconds){$notBefore.AddSeconds($seconds)}
function Reject-Fixture($State,$Rows,[DateTime]$When){try{$null=Update-P2LaunchState $State $Rows $When;return 'ACCEPTED'}catch{return $_.Exception.Message}}
`;
const safeKeys=['mainPid','startedUtc','parentPid','account','session','exe','role','argumentKind','handle'];
function assertSafeIdentity(actual,expected){
 assert.ok(actual&&typeof actual==='object','safe candidate identity must be present');
 assert.deepEqual(Object.keys(actual).sort(),[...safeKeys].sort());
 for(const [key,value] of Object.entries(expected))assert.equal(actual[key],value,key);
}
function assertRejection(result,branch,role){
 assert.equal(result.code,'P2_LINEAGE_PARENT_UNPROVEN','the original guard result must remain unchanged');
 assert.ok(result.diag,'the refusal must retain structured evidence');
 assert.equal(result.diag.schemaVersion,1);assert.equal(result.diag.code,'P2_LINEAGE_PARENT_UNPROVEN');
 assert.equal(result.diag.branch,branch);assert.equal(result.diag.failedRole,role);
 assert.equal(result.diag.captureComplete,true);assert.deepEqual(result.diag.captureErrors,[]);
}
function run(body){return ps(seed+`$state=New-P2LaunchState $cmd $install $account $notBefore;`+body);}

test('a new lineage state explicitly starts with no refusal record',()=>{
 const result=run(`@{hasDiagnosticKey=$state.Contains('lineageRejection');diag=$state.lineageRejection}|ConvertTo-Json`);
 assert.equal(result.hasDiagnosticKey,true);assert.equal(result.diag,null);
});

test('missing exact CMD parent records the refused bootstrap and the accepted parent candidate',()=>{
 const result=run(`$boot.parentPid=999;$code=Reject-Fixture $state @($cmd,$boot) (At 2);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','BOOTSTRAP');
 assertSafeIdentity(result.diag.candidate,{mainPid:71,startedUtc:'2026-11-17T00:00:01.0000000Z',parentPid:999,account:String.raw`fixture\user`,session:1,exe:String.raw`C:\fixture\runtime\electron\electron.exe`,role:'BOOTSTRAP',argumentKind:'PORTABLE_START',handle:0});
 assert.deepEqual(result.diag.expectedParent,{mainPid:999,role:'CMD'});assert.equal(result.diag.matchingParentCount,0);assert.equal(result.diag.selectedParent,null);
 assert.equal(result.diag.parentCandidates.length,1);assert.equal(result.diag.parentCandidates[0].source,'ACCEPTED_LINEAGE');
 assertSafeIdentity(result.diag.parentCandidates[0].identity,{mainPid:90,parentPid:80,role:'CMD',argumentKind:'START_PORTABLE'});
 assert.equal(result.diag.candidateProof.processPinRetained,false);assert.equal(result.diag.candidateProof.processPinSource,'Test-P2RetainedPin');assert.equal(result.diag.candidateProof.windowHandleSource,'Get-P2ProcessIdentity.MainWindowHandle');
 assert.equal(result.diag.parentProof.processPinRetained,null);assert.equal(result.diag.parentProof.actualExitUtc,null);assert.equal(result.diag.parentProof.actualExitSource,'NOT_EVALUATED');
});

test('a missing bootstrap bridge identifies the GUI refusal without inventing an unseen parent',()=>{
 const result=run(`$code=Reject-Fixture $state @($gui) (At 3);@{code=$code;diag=$state.lineageRejection;accepted=@($state.nodes|ForEach-Object{$_.mainPid})}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','GUI');assertSafeIdentity(result.diag.candidate,{mainPid:72,parentPid:71,role:'GUI',handle:123});
 assert.deepEqual(result.diag.expectedParent,{mainPid:71,role:'BOOTSTRAP'});assert.deepEqual(result.diag.parentCandidates,[]);assert.equal(result.diag.selectedParent,null);assert.deepEqual(result.accepted,[90]);
});

test('child-before-parent refusal records the unique parent and does not fabricate an exit read',()=>{
 const result=ps(seed+`$cmd.startedUtc=(At 2).ToString('o');$state=New-P2LaunchState $cmd $install $account $notBefore;$code=Reject-Fixture $state @($cmd,$boot) (At 3);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'CHILD_BEFORE_PARENT','BOOTSTRAP');assert.equal(result.diag.matchingParentCount,1);
 assertSafeIdentity(result.diag.candidate,{mainPid:71,startedUtc:'2026-11-17T00:00:01.0000000Z'});assertSafeIdentity(result.diag.selectedParent,{mainPid:90,startedUtc:'2026-11-17T00:00:02.0000000Z'});
 assert.equal(result.diag.parentProof.processPinRetained,false);assert.equal(result.diag.parentProof.processPinSource,'Test-P2RetainedPin');assert.equal(result.diag.parentProof.actualExitUtc,null);assert.equal(result.diag.parentProof.actualExitSource,'NOT_EVALUATED');
});

const retainedSeed=`function Test-P2RetainedPin($Node){return $true};$script:fixtureExit=$null;function Get-P2PinExitUtc($Node){if($Node.mainPid-eq71){return $script:fixtureExit};return $null};`;
test('a GUI born after retained bootstrap exit records the actual exit provenance',()=>{
 const result=ps(seed+retainedSeed+`$state=New-P2LaunchState $cmd $install $account $notBefore;$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$script:fixtureExit=At 1.9;$code=Reject-Fixture $state @($gui) (At 3);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_TEMPORAL_PROOF_MISSING','GUI');assert.equal(result.diag.subCondition,'CHILD_AFTER_PARENT_EXIT');assertSafeIdentity(result.diag.selectedParent,{mainPid:71,parentPid:90,role:'BOOTSTRAP'});
 assert.equal(result.diag.parentProof.processPinRetained,true);assert.equal(result.diag.parentProof.processPinSource,'Test-P2RetainedPin');assert.equal(result.diag.parentProof.processPinRelation,'CACHED_AT_LINEAGE_OBSERVATION');assert.equal(result.diag.parentProof.actualExitUtc,'2026-11-17T00:00:01.9000000Z');assert.equal(result.diag.parentProof.actualExitSource,'RETAINED_PROCESS_HANDLE_EXITTIME');
 assert.equal(result.diag.parentProof.lastObservedUtc,'2026-11-17T00:00:01.5000000Z');assert.equal(result.diag.parentProof.lastObservedSource,'ACCEPTED_LINEAGE_LAST_OBSERVATION');
});

test('a GUI without a retained parent pin or overlap records why absence cannot prove actual exit',()=>{
 const result=run(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$null=Update-P2LaunchState $state @() (At 1.8);$code=Reject-Fixture $state @($gui) (At 3);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_TEMPORAL_PROOF_MISSING','GUI');assert.equal(result.diag.subCondition,'NO_RETAINED_PIN_OR_COVISIBILITY');
 assert.equal(result.diag.parentProof.processPinRetained,false);assert.equal(result.diag.parentProof.processPinRelation,'CACHED_AT_LINEAGE_OBSERVATION');assert.equal(result.diag.parentProof.actualExitUtc,null);assert.equal(result.diag.parentProof.actualExitSource,'GET_P2_PIN_EXIT_UTC_RETURNED_NULL');assert.equal(result.diag.parentProof.lastObservedUtc,'2026-11-17T00:00:01.5000000Z');
});

test('accepted parent identities win over duplicate snapshot candidates without hiding a wrong-role parent',()=>{
 const result=run(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$gui.parentPid=90;$code=Reject-Fixture $state @($boot,$gui) (At 3);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','GUI');assert.equal(result.diag.matchingParentCount,0);assert.equal(result.diag.selectedParent,null);
 assert.deepEqual(result.diag.parentCandidates.map(row=>row.identity.mainPid).sort((a,b)=>a-b),[71,90]);assert.ok(result.diag.parentCandidates.every(row=>row.source==='ACCEPTED_LINEAGE'));
});

test('an unaccepted parent in the current snapshot is labelled as observation rather than accepted lineage',()=>{
 const result=run(`$foreign=[pscustomobject]@{mainPid=999;startedUtc=(At 0.5).ToString('o');parentPid=88;account=$account;session=1;exe=$cmd.exe;handle=0;appName='';role='CMD';argumentKind='START_PORTABLE'};$boot.parentPid=999;$code=Reject-Fixture $state @($cmd,$foreign,$boot) (At 2);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','BOOTSTRAP');const observed=result.diag.parentCandidates.find(row=>row.identity.mainPid===999);assert.ok(observed);assert.equal(observed.source,'CURRENT_SNAPSHOT');assert.equal(result.diag.selectedParent,null);
});

test('the first refusal is detached from mutable input nodes and is not overwritten by a second refusal',()=>{
 const result=run(`$boot.parentPid=999;$firstCode=Reject-Fixture $state @($cmd,$boot) (At 2);$firstJson=$state.lineageRejection|ConvertTo-Json -Depth 24 -Compress;$boot.parentPid=998;$secondCode=Reject-Fixture $state @($cmd,$boot) (At 3);$boot.handle=999;$state.nodes[0].handle=888;@{code=$firstCode;secondCode=$secondCode;unchanged=(($state.lineageRejection|ConvertTo-Json -Depth 24 -Compress)-ceq$firstJson);diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','BOOTSTRAP');assert.equal(result.secondCode,'P2_LINEAGE_PARENT_UNPROVEN');assert.equal(result.unchanged,true);assert.equal(result.diag.candidate.parentPid,999);assert.equal(result.diag.candidate.handle,0);assert.equal(result.diag.parentCandidates[0].identity.handle,0);
});

test('refusal evidence neither reads nor records CommandLine or Value getters and unrelated payloads',()=>{
 const result=run(`$script:privateReads=0;foreach($node in @($cmd,$boot)){$node|Add-Member ScriptProperty CommandLine {$script:privateReads++;throw 'PRIVATE_COMMANDLINE_BODY'};$node|Add-Member ScriptProperty Value {$script:privateReads++;throw 'PRIVATE_VALUE_BODY'};$node|Add-Member -NotePropertyName unrelatedPayload -NotePropertyValue @{Value='PRIVATE_NESTED_VALUE'}};$boot.parentPid=999;$code=Reject-Fixture $state @($cmd,$boot) (At 2);@{code=$code;diag=$state.lineageRejection;privateReads=$script:privateReads}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','BOOTSTRAP');assert.equal(result.privateReads,0);assert.doesNotMatch(JSON.stringify(result.diag),/CommandLine|"Value"|PRIVATE_/iu);assertSafeIdentity(result.diag.candidate,{mainPid:71,parentPid:999});
});

test('a diagnostic property read failure cannot replace the original temporal rejection',()=>{
 const result=ps(seed+retainedSeed+`$state=New-P2LaunchState $cmd $install $account $notBefore;$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$parent=@($state.nodes|Where-Object{$_.mainPid-eq71})[0];$parent.PSObject.Properties.Remove('lastObservedUtc');$parent|Add-Member ScriptProperty lastObservedUtc {throw 'PRIVATE_OBSERVATION_BODY'};$script:fixtureExit=At 1.9;$code=Reject-Fixture $state @($gui) (At 3);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assert.equal(result.code,'P2_LINEAGE_PARENT_UNPROVEN');assert.ok(result.diag);assert.equal(result.diag.branch,'PARENT_TEMPORAL_PROOF_MISSING');assert.equal(result.diag.captureComplete,false);assert.ok(result.diag.captureErrors.length>0);assert.doesNotMatch(JSON.stringify(result.diag),/PRIVATE_OBSERVATION_BODY|"Value"|CommandLine/iu);
});

test('the final result keeps refusal evidence after WINDOW fails before early or sample receipts',()=>{
 const result=run(`$code=Reject-Fixture $state @($gui) (At 3);$script:P2LaunchState=$state;$script:P2Starts=1;$script:P2Samples=0;$script:P2Anchor=$null;$before=$null;$after=$null;$observation=$null;$close=$null;$firstError=@{stage='WINDOW';code=$code;type='fixture';hresult=-1};$laterErrors=@();foreach($statement in $ast.EndBlock.Statements){if($statement-is[Management.Automation.Language.AssignmentStatementAst]-and$statement.Left.Extent.Text-in@('$result','$result.launchLineage','$result.lineageRejection')){. ([scriptblock]::Create($statement.Extent.Text))}};$roundTrip=$result|ConvertTo-Json -Depth 64|ConvertFrom-Json;@{code=$code;diag=$roundTrip.lineageRejection;status=$roundTrip.status;error=$roundTrip.error;anchor=$roundTrip.anchor;samples=$roundTrip.samples}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','GUI');assert.equal(result.status,'FAIL');assert.equal(result.error.code,'P2_LINEAGE_PARENT_UNPROVEN');assert.equal(result.anchor,null);assert.equal(result.samples,0);assertSafeIdentity(result.diag.candidate,{mainPid:72,parentPid:71,role:'GUI'});
});

test('a valid bootstrap to GUI handoff still fixes the same GUI without a refusal record',()=>{
 const result=run(`$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$anchor=Update-P2LaunchState $state @($boot,$gui) (At 3);@{pid=$anchor.mainPid;role=$anchor.role;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assert.equal(result.pid,72);assert.equal(result.role,'GUI');assert.equal(result.diag,null);
});

test('refusal capture uses existing pin and exit observations without any extra source query',()=>{
 const result=ps(seed+`$script:pinReads=0;$script:exitReads=0;$script:sourceReads=0;function Test-P2RetainedPin($Node){$script:pinReads++;return $true};function Get-P2PinExitUtc($Node){$script:exitReads++;if($Node.mainPid-eq71){return (At 1.9)};return $null};function Get-CimInstance{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'};function Get-Process{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'};function Get-WinEvent{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'};function Register-WmiEvent{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'};function Register-CimIndicationEvent{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'};$state=New-P2LaunchState $cmd $install $account $notBefore;$null=Update-P2LaunchState $state @($cmd,$boot) (At 1.5);$code=Reject-Fixture $state @($gui) (At 3);@{code=$code;diag=$state.lineageRejection;pinReads=$script:pinReads;exitReads=$script:exitReads;sourceReads=$script:sourceReads}|ConvertTo-Json -Depth 24`);
 assert.equal(result.pinReads,6);assert.equal(result.exitReads,2);assert.equal(result.sourceReads,0);assertRejection(result,'PARENT_TEMPORAL_PROOF_MISSING','GUI');
});

test('a cached retained flag with a null exit result is labelled unknown by the diagnostic projection',()=>{
 const result=run(`$parent=$state.nodes[0];$parent.pinRetained=$true;$boot|Add-Member -NotePropertyName pinRetained -NotePropertyValue $true;$script:extraReads=0;function Test-P2RetainedPin($Node){$script:extraReads++;throw 'FIXTURE_UNAPPROVED_PIN_REQUERY'};function Get-P2PinExitUtc($Node){$script:extraReads++;throw 'FIXTURE_UNAPPROVED_EXIT_REQUERY'};$setter=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Set-P2ParentRejection'},$true));if($setter.Count-eq1){Set-P2ParentRejection -State $state -Candidate $boot -Snapshot @($cmd,$boot) -ExpectedParentRole CMD -Parents @($parent) -Branch PARENT_TEMPORAL_PROOF_MISSING -FailedRole BOOTSTRAP -ExitUtc $null -ExitWasRead};@{diag=$state.lineageRejection;extraReads=$script:extraReads}|ConvertTo-Json -Depth 24`);
 assert.equal(result.extraReads,0);assert.ok(result.diag,'the diagnostic projection must retain the supplied observations');
 assert.equal(result.diag.parentProof.processPinRetained,true);assert.equal(result.diag.parentProof.processPinRelation,'CACHED_AT_LINEAGE_OBSERVATION');assert.equal(result.diag.parentProof.actualExitUtc,null);assert.equal(result.diag.parentProof.actualExitSource,'GET_P2_PIN_EXIT_UTC_RETURNED_NULL');
 assert.doesNotMatch(JSON.stringify(result.diag),/STILL_RUNNING|NO_RETAINED_PIN/iu);
});

test('duplicate accepted parents retain the same guard error and an explicit nonunique match count',()=>{
 const result=run(`$state.nodes+=@($state.nodes[0]);$code=Reject-Fixture $state @($cmd,$boot) (At 2);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assertRejection(result,'PARENT_NOT_UNIQUE_OR_MISSING','BOOTSTRAP');assert.equal(result.diag.matchingParentCount,2);assert.equal(result.diag.selectedParent,null);assertSafeIdentity(result.diag.candidate,{mainPid:71,parentPid:90});
});

test('nested provider data in an unaccepted parent account is never serialized into refusal evidence',()=>{
 const result=run(`$foreign=[pscustomobject]@{mainPid=999;startedUtc=(At 0.5).ToString('o');parentPid=88;account=@{Value='PRIVATE_ACCOUNT_PAYLOAD'};session=1;exe=$cmd.exe;handle=0;appName='';role='CMD';argumentKind='START_PORTABLE';extra=@{Value='PRIVATE_EXTRA_PAYLOAD'}};$boot.parentPid=999;$code=Reject-Fixture $state @($cmd,$foreign,$boot) (At 2);@{code=$code;diag=$state.lineageRejection}|ConvertTo-Json -Depth 24`);
 assert.equal(result.code,'P2_LINEAGE_PARENT_UNPROVEN');assert.ok(result.diag);assert.equal(result.diag.branch,'PARENT_NOT_UNIQUE_OR_MISSING');assert.equal(result.diag.captureComplete,false);assert.ok(result.diag.captureErrors.includes('INVALID_TYPE_account'));
 const observed=result.diag.parentCandidates.find(row=>row.identity.mainPid===999);assert.ok(observed);assert.equal(observed.source,'CURRENT_SNAPSHOT');assert.equal(observed.identity.account,null);assertSafeIdentity(observed.identity,{mainPid:999,parentPid:88,role:'CMD'});
 assert.doesNotMatch(JSON.stringify(result.diag),/PRIVATE_|"Value"|"extra"|CommandLine/iu);assert.ok(result.diag.captureErrors.every(item=>/^(?:INVALID_TYPE|PROPERTY_READ_FAILED)_[a-zA-Z]+$/u.test(item)));
});
