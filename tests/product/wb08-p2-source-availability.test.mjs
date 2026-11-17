import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-source-availability/probe.ps1');
const q=value=>"'"+value.replaceAll("'","''")+"'";
function ps(body){
 assert.ok(fs.existsSync(source),'P2_SOURCE_AVAILABILITY_PROBE_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$t=$null;$e=$null;$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$t,[ref]$e);if($e.Count){throw 'P2_FIXTURE_PARSE_FAILED'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
function assertPrivate(value){assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|"(?:Message|Properties|Value|CommandLine|SourceEventArgs)"/iu);}
const eventSeed=`
$script:fixtureCalls=@();$script:recordDisposals=0;$script:logDisposals=0;$script:privateReads=0;$script:eventMode='good';$script:expectedLog='Security';$script:expectedEventId=4688
function New-FixtureRecord{
 $r=[pscustomobject]@{Id=$script:expectedEventId;RecordId=[long]73;TimeCreated=[DateTime]::Parse('2026-11-17T00:00:00.0000000Z').ToUniversalTime();ProviderName='FixtureProvider'}
 foreach($name in @('Message','Properties','Value','CommandLine')){$r|Add-Member ScriptProperty $name {$script:privateReads++;throw 'PRIVATE_EVENT_PAYLOAD'}}
 $r|Add-Member ScriptMethod ToXml {$script:privateReads++;throw 'PRIVATE_EVENT_XML'}
 $r|Add-Member ScriptMethod Dispose {$script:recordDisposals++;if($script:eventMode-ceq'record-dispose-failure'){throw [InvalidOperationException]::new('PRIVATE_RECORD_DISPOSE')}}
 if($script:eventMode-in@('bad-getter','bad-getter-denied')){$r.PSObject.Properties.Remove('TimeCreated');$r|Add-Member ScriptProperty TimeCreated {if($script:eventMode-ceq'bad-getter-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_METADATA_DENIED')};throw 'PRIVATE_METADATA_GETTER'}}
 $r
}
function Raise-FixtureEventFailure([string]$mode){
 switch($mode){
  denied{throw [UnauthorizedAccessException]::new('PRIVATE_DENIED')}
  noevents{Write-Error -Message 'PRIVATE_NO_EVENTS' -ErrorId NoMatchingEventsFound -Category ObjectNotFound -ErrorAction Stop}
  nolog{Write-Error -Message 'PRIVATE_NO_LOGS' -ErrorId NoMatchingLogsFound -Category ObjectNotFound -ErrorAction Stop}
  missing{throw [System.Diagnostics.Eventing.Reader.EventLogNotFoundException]::new('PRIVATE_MISSING_CHANNEL')}
  default{throw [InvalidOperationException]::new('PRIVATE_QUERY_FAILURE')}
 }
}
function Get-WinEvent{
 [CmdletBinding()]param([string]$ListLog,[hashtable]$FilterHashtable,[long]$MaxEvents)
 if($PSBoundParameters.ContainsKey('ListLog')){
  $script:fixtureCalls+=@(@{kind='list';log=$ListLog})
  if($script:eventMode-in@('denied','nolog','missing','unknown')){Raise-FixtureEventFailure $script:eventMode}
  $log=[pscustomobject]@{LogName=$ListLog;IsEnabled=$true;RecordCount=[long]10};$log|Add-Member ScriptMethod Dispose {$script:logDisposals++;if($script:eventMode-ceq'log-dispose-failure'){throw [InvalidOperationException]::new('PRIVATE_LOG_DISPOSE')}}
  if($script:eventMode-in@('bad-log-getter','bad-log-getter-denied')){$log.PSObject.Properties.Remove('IsEnabled');$log|Add-Member ScriptProperty IsEnabled {if($script:eventMode-ceq'bad-log-getter-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_LOG_METADATA_DENIED')};throw 'PRIVATE_LOG_METADATA'}}
  return $log
 }
 $script:fixtureCalls+=@(@{kind='record';log=$FilterHashtable.LogName;id=$FilterHashtable.Id;maxEvents=$MaxEvents})
 if($script:eventMode-ceq'noevents'){Raise-FixtureEventFailure 'noevents'}
 New-FixtureRecord
}
function Start-Process{throw 'FIXTURE_PRODUCT_START_FORBIDDEN'}
function Get-Process{throw 'FIXTURE_UNAPPROVED_PROCESS_QUERY'}
function Get-CimInstance{throw 'FIXTURE_UNAPPROVED_SOURCE_QUERY'}
`;

for(const [log,eventId] of [['Security',4688],['Microsoft-Windows-Sysmon/Operational',1]])test('existing '+log+' record is queried once and projected without event payload',()=>{
 const r=ps(eventSeed+`$script:expectedLog=${q(log)};$script:expectedEventId=${eventId};$r=Read-P2SourceEvent $script:expectedLog $script:expectedEventId;@{result=$r;calls=$script:fixtureCalls;disposed=$script:recordDisposals;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'AVAILABLE');assert.equal(r.result.channelReadable,true);assert.equal(r.result.existingRecordFound,true);
 assert.deepEqual(r.result.record,{eventId,recordId:73,timeCreatedUtc:'2026-11-17T00:00:00.0000000Z',provider:'FixtureProvider'});
 assert.deepEqual(r.calls,[{kind:'list',log},{kind:'record',log,id:eventId,maxEvents:1}]);assert.equal(r.disposed,1);assert.equal(r.privateReads,0);assertPrivate(r.result);
});

test('unapproved log or event combinations are rejected before any source query',()=>{
 const r=ps(eventSeed+`$rejected=0;foreach($pair in @(@('Application',1),@('Security',1),@('Microsoft-Windows-Sysmon/Operational',4688))){try{$null=Read-P2SourceEvent $pair[0] $pair[1]}catch{$rejected++}};@{rejected=$rejected;queries=$script:fixtureCalls.Count}|ConvertTo-Json`);
 assert.equal(r.rejected,3);assert.equal(r.queries,0);
});

for(const [mode,status,reason] of [
 ['denied','UNAVAILABLE','CURRENT_SESSION_ACCESS_DENIED'],
 ['noevents','UNKNOWN','NO_MATCH_IN_RETAINED_LOG'],
 ['nolog','UNKNOWN','LOG_PRESENCE_UNCONFIRMED'],
 ['missing','UNAVAILABLE','CHANNEL_NOT_FOUND'],
 ['unknown','UNKNOWN','QUERY_FAILED'],
])test('event source '+mode+' has the conservative '+status+' classification',()=>{
 const r=ps(eventSeed+`$script:eventMode=${q(mode)};Read-P2SourceEvent 'Security' 4688|ConvertTo-Json -Depth 12`);
 assert.equal(r.status,status);assert.equal(r.reason,reason);assert.equal(r.record,null);assertPrivate(r);
 if(mode==='noevents'){assert.equal(r.channelReadable,true);assert.equal(r.existingRecordFound,false);}
});

test('metadata getter failure cannot become AVAILABLE and the read record is still disposed',()=>{
 const r=ps(eventSeed+`$script:eventMode='bad-getter';$r=Read-P2SourceEvent 'Security' 4688;@{result=$r;disposed=$script:recordDisposals;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.record,null);assert.equal(r.disposed,1);assert.equal(r.privateReads,0);assertPrivate(r.result);
});

test('optional channel metadata getter failure is UNKNOWN and never leaks the provider body',()=>{
 const r=ps(eventSeed+`$script:eventMode='bad-log-getter';$r=Read-P2SourceEvent 'Security' 4688;@{result=$r;disposed=$script:logDisposals;calls=$script:fixtureCalls}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.record,null);assert.equal(r.disposed,1);assert.equal(r.calls.filter(x=>x.kind==='record').length,0);assertPrivate(r.result);
});

test('an access-denied event metadata getter is UNKNOWN rather than evidence of query permission denial',()=>{
 const r=ps(eventSeed+`$script:eventMode='bad-getter-denied';$r=Read-P2SourceEvent 'Security' 4688;@{result=$r;recordDisposals=$script:recordDisposals;logDisposals=$script:logDisposals;calls=$script:fixtureCalls}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.failureStage,'RECORD_METADATA');assert.equal(r.result.record,null);
 assert.equal(r.recordDisposals,1);assert.equal(r.logDisposals,1);assert.equal(r.calls.filter(x=>x.kind==='record').length,1);assertPrivate(r.result);
});

test('an access-denied channel metadata getter is UNKNOWN rather than a log access conclusion',()=>{
 const r=ps(eventSeed+`$script:eventMode='bad-log-getter-denied';$r=Read-P2SourceEvent 'Security' 4688;@{result=$r;recordDisposals=$script:recordDisposals;logDisposals=$script:logDisposals;calls=$script:fixtureCalls}|ConvertTo-Json -Depth 12`);
 assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.failureStage,'LOG_METADATA');assert.equal(r.result.record,null);
 assert.equal(r.recordDisposals,0);assert.equal(r.logDisposals,1);assert.equal(r.calls.filter(x=>x.kind==='record').length,0);assertPrivate(r.result);
});

test('log or record disposal failures cannot leave an AVAILABLE claim',()=>{
 for(const mode of ['log-dispose-failure','record-dispose-failure']){
  const r=ps(eventSeed+`$script:eventMode=${q(mode)};$r=Read-P2SourceEvent 'Security' 4688;@{result=$r;logDisposals=$script:logDisposals;recordDisposals=$script:recordDisposals}|ConvertTo-Json -Depth 12`);
  assert.equal(r.result.status,'UNKNOWN');assert.equal(r.logDisposals,1);if(mode==='record-dispose-failure')assert.equal(r.recordDisposals,1);assertPrivate(r.result);
 }
});

const subscriptionSeed=`
$script:sid='WB08-P2-SOURCE-AVAILABILITY-20261117-01';$script:ownSubscriber=$false;$script:foreignSubscriber=$true;$script:ownQueued=$false;$script:foreignQueued=$true;$script:subscriptionMode='good';$script:registrations=@();$script:unregistered=@();$script:removed=@();$script:privateReads=0
function Get-EventSubscriber{
 [CmdletBinding()]param([string]$SourceIdentifier)
 if($script:subscriptionMode-ceq'collision-denied'){throw [UnauthorizedAccessException]::new('PRIVATE_COLLISION_CHECK_DENIED')}
 $items=@();if($script:ownSubscriber){$items+=@([pscustomobject]@{SourceIdentifier=$script:sid;SubscriptionId=11})};if($script:foreignSubscriber){$items+=@([pscustomobject]@{SourceIdentifier='FOREIGN_SOURCE';SubscriptionId=22})}
 if($PSBoundParameters.ContainsKey('SourceIdentifier')){$items|Where-Object{$_.SourceIdentifier-ceq$SourceIdentifier}}else{$items}
}
function Register-CimIndicationEvent{
 [CmdletBinding()]param([string]$Namespace,[string]$ClassName,[string]$SourceIdentifier,[uint32]$OperationTimeoutSec,[int]$MaxTriggerCount)
 $script:registrations+=@(@{namespace=$Namespace;class=$ClassName;sid=$SourceIdentifier;timeout=$OperationTimeoutSec;max=$MaxTriggerCount})
 if($script:subscriptionMode-ceq'denied'){throw [UnauthorizedAccessException]::new('PRIVATE_SUBSCRIPTION_DENIED')}
 $script:ownSubscriber=$true
 if($script:subscriptionMode-ceq'partial'){throw [InvalidOperationException]::new('PRIVATE_PARTIAL_REGISTRATION')}
 if($script:subscriptionMode-ceq'queued'){$script:ownSubscriber=$false;$script:ownQueued=$true}
 [pscustomobject]@{SourceIdentifier=$SourceIdentifier;SubscriptionId=11}
}
function Unregister-Event{
 [CmdletBinding()]param([string]$SourceIdentifier,[int]$SubscriptionId)
 if($SourceIdentifier-ceq$script:sid-or$SubscriptionId-eq11){$script:unregistered+=@($script:sid);if($script:subscriptionMode-ceq'cleanup-failure'){throw [InvalidOperationException]::new('PRIVATE_CLEANUP_FAILURE')};$script:ownSubscriber=$false}else{$script:foreignSubscriber=$false;throw 'FIXTURE_FOREIGN_SUBSCRIPTION_TOUCHED'}
}
function Get-Event{
 [CmdletBinding()]param([string]$SourceIdentifier)
 $items=@();if($script:ownQueued){$items+=@([pscustomobject]@{SourceIdentifier=$script:sid;EventIdentifier=101})};if($script:foreignQueued){$items+=@([pscustomobject]@{SourceIdentifier='FOREIGN_SOURCE';EventIdentifier=202})}
 foreach($item in $items){$item|Add-Member ScriptProperty SourceEventArgs {$script:privateReads++;throw 'PRIVATE_INDICATION_PAYLOAD'}}
 if($PSBoundParameters.ContainsKey('SourceIdentifier')){$items|Where-Object{$_.SourceIdentifier-ceq$SourceIdentifier}}else{$items}
}
function Remove-Event{
 [CmdletBinding()]param([int]$EventIdentifier,[string]$SourceIdentifier)
 if($EventIdentifier-eq101-or$SourceIdentifier-ceq$script:sid){$script:removed+=@(101);$script:ownQueued=$false}else{$script:foreignQueued=$false;throw 'FIXTURE_FOREIGN_EVENT_TOUCHED'}
}
function Start-Sleep{param($Milliseconds,$Seconds)if($Seconds-or$Milliseconds-gt1000){throw 'FIXTURE_SUBSCRIPTION_WAIT_TOO_LONG'}}
function Start-Process{throw 'FIXTURE_PROCESS_TRIGGER_FORBIDDEN'}
function Get-Process{throw 'FIXTURE_UNAPPROVED_PROCESS_QUERY'}
function Get-CimInstance{throw 'FIXTURE_UNAPPROVED_SOURCE_QUERY'}
`;
function subscription(body){return ps(subscriptionSeed+body);}
function assertLimitedSubscription(r){assert.equal(r.source,'root/cimv2:Win32_ProcessStartTrace');assert.equal(r.deliveryValidated,false);assert.equal(r.parentBirthProof,'UNKNOWN');assertPrivate(r);}

test('temporary local subscription acceptance proves registration only and cleans its own subscriber',()=>{
 const r=subscription(`$r=Test-P2SourceSubscription;@{result=$r;registrations=$script:registrations;unregistered=$script:unregistered;foreignSubscriber=$script:foreignSubscriber;foreignQueued=$script:foreignQueued;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'AVAILABLE');assert.equal(r.result.registrationAttempted,true);assert.equal(r.result.registrationAccepted,true);assert.equal(r.result.subscriptionConfirmed,true);
 assert.deepEqual(r.registrations,[{namespace:'root/cimv2',class:'Win32_ProcessStartTrace',sid:'WB08-P2-SOURCE-AVAILABILITY-20261117-01',timeout:3,max:1}]);
 assert.equal(r.result.cleanup.verified,true);assert.equal(r.result.cleanup.remainingSubscribers,0);assert.equal(r.result.cleanup.remainingQueuedEvents,0);assert.deepEqual(r.result.cleanup.errors,[]);
 assert.deepEqual(r.unregistered,['WB08-P2-SOURCE-AVAILABILITY-20261117-01']);assert.equal(r.foreignSubscriber,true);assert.equal(r.foreignQueued,true);assert.equal(r.privateReads,0);
});

test('ordinary subscription access denial is UNAVAILABLE without escalating privileges',()=>{
 const r=subscription(`$script:subscriptionMode='denied';$r=Test-P2SourceSubscription;@{result=$r;foreignSubscriber=$script:foreignSubscriber;foreignQueued=$script:foreignQueued;registrations=$script:registrations.Count}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNAVAILABLE');assert.equal(r.result.reason,'CURRENT_SESSION_ACCESS_DENIED');assert.equal(r.result.registrationAccepted,false);assert.equal(r.result.cleanup.verified,true);assert.equal(r.registrations,1);assert.equal(r.foreignSubscriber,true);assert.equal(r.foreignQueued,true);
});

test('subscription collision-check denial stays UNKNOWN before registration is attempted',()=>{
 const r=subscription(`$script:subscriptionMode='collision-denied';$r=Test-P2SourceSubscription;@{result=$r;registrations=$script:registrations;unregistered=$script:unregistered;removed=$script:removed;foreignSubscriber=$script:foreignSubscriber;foreignQueued=$script:foreignQueued}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.failureStage,'COLLISION_CHECK');assert.equal(r.result.registrationAttempted,false);assert.equal(r.result.registrationAccepted,false);
 assert.deepEqual(r.registrations,[]);assert.deepEqual(r.unregistered,[]);assert.deepEqual(r.removed,[]);assert.equal(r.foreignSubscriber,true);assert.equal(r.foreignQueued,true);
});

test('a registration that throws after creating a partial subscriber is still cleaned',()=>{
 const r=subscription(`$script:subscriptionMode='partial';$r=Test-P2SourceSubscription;@{result=$r;ownSubscriber=$script:ownSubscriber;unregistered=$script:unregistered;foreignSubscriber=$script:foreignSubscriber}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.cleanup.verified,true);assert.equal(r.ownSubscriber,false);assert.deepEqual(r.unregistered,['WB08-P2-SOURCE-AVAILABILITY-20261117-01']);assert.equal(r.foreignSubscriber,true);
});

test('an existing same-name subscriber is a collision and is never owned or removed by this probe',()=>{
 const r=subscription(`$script:ownSubscriber=$true;$r=Test-P2SourceSubscription;@{result=$r;ownSubscriber=$script:ownSubscriber;registrations=$script:registrations.Count;unregistered=$script:unregistered}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.reason,'SOURCE_IDENTIFIER_COLLISION');assert.equal(r.result.registrationAttempted,false);assert.equal(r.ownSubscriber,true);assert.equal(r.registrations,0);assert.deepEqual(r.unregistered,[]);
});

test('a preexisting same-name queued event is a collision and is never consumed by this probe',()=>{
 const r=subscription(`$script:ownQueued=$true;$r=Test-P2SourceSubscription;@{result=$r;ownQueued=$script:ownQueued;registrations=$script:registrations.Count;unregistered=$script:unregistered;removed=$script:removed}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.reason,'SOURCE_IDENTIFIER_COLLISION');assert.equal(r.result.registrationAttempted,false);assert.equal(r.registrations,0);assert.equal(r.ownQueued,true);assert.deepEqual(r.unregistered,[]);assert.deepEqual(r.removed,[]);
});

test('cleanup failure prevents a successful subscription availability claim',()=>{
 const r=subscription(`$script:subscriptionMode='cleanup-failure';Test-P2SourceSubscription|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r);assert.equal(r.status,'UNKNOWN');assert.equal(r.reason,'CLEANUP_UNVERIFIED');assert.equal(r.cleanup.verified,false);assert.ok(r.cleanup.errors.length>0);assert.equal(r.cleanup.remainingSubscribers,1);
});

test('an uninspected queued indication does not become process-birth evidence',()=>{
 const r=subscription(`$script:subscriptionMode='queued';$r=Test-P2SourceSubscription;@{result=$r;ownQueued=$script:ownQueued;removed=$script:removed;foreignQueued=$script:foreignQueued;privateReads=$script:privateReads}|ConvertTo-Json -Depth 12`);
 assertLimitedSubscription(r.result);assert.equal(r.result.status,'UNKNOWN');assert.equal(r.result.subscriptionConfirmed,false);assert.equal(r.result.cleanup.verified,true);assert.equal(r.ownQueued,false);assert.deepEqual(r.removed,[101]);assert.equal(r.foreignQueued,true);assert.equal(r.privateReads,0);
});

const contextSeed=`
$script:sourceReads=0
function New-FixtureContext{
 [pscustomobject]@{identity='DESKTOP-NTBK127\\小李';session=1;elevated=$false;psVersion='5.1.19041.6328';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});requiredCommandFlags=$true;bypassPresent=$false}
}
function Get-WinEvent{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Register-CimIndicationEvent{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Get-EventSubscriber{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Get-Event{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Get-Process{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Get-CimInstance{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Get-ExecutionPolicy{$script:sourceReads++;throw 'FIXTURE_SOURCE_QUERY_FORBIDDEN'}
function Start-Process{throw 'FIXTURE_PRODUCT_START_FORBIDDEN'}
`;

test('ordinary context guard accepts the approved identity and five Undefined scopes without source queries',()=>{
 const r=ps(contextSeed+`$context=New-FixtureContext;Assert-P2SourceContext $context;@{accepted=$true;sourceReads=$script:sourceReads}|ConvertTo-Json -Depth 4`);
 assert.equal(r.accepted,true);assert.equal(r.sourceReads,0);
});

test('ordinary context guard rejects identity session elevation runtime policy scopes and command drift before source queries',()=>{
 const ordinary='P2_SOURCE_ORDINARY_CONTEXT_REQUIRED';const scopes='P2_SOURCE_FIVE_UNDEFINED_REQUIRED';
 const cases=[
  ['identity',"$context.identity='DESKTOP-NTBK127\\Other'",ordinary],
  ['session','$context.session=2',ordinary],
  ['elevated','$context.elevated=$true',ordinary],
  ['nonboolean elevation',"$context.elevated='False'",ordinary],
  ['PowerShell version',"$context.psVersion='7.4.0'",ordinary],
  ['apartment',"$context.apartment='MTA'",ordinary],
  ['effective policy',"$context.effectivePolicy='RemoteSigned'",ordinary],
  ['process policy',"$context.processPolicy='Bypass'",ordinary],
  ['four scopes','$context.scopes=@($context.scopes|Select-Object -First 4)',scopes],
  ['six scopes',"$context.scopes+=@([pscustomobject]@{scope='Unexpected';policy='Undefined'})",scopes],
  ['changed scope policy',"$context.scopes[2].policy='Restricted'",scopes],
  ['renamed scope',"$context.scopes[2].scope='Unexpected'",scopes],
  ['duplicate scope','$context.scopes[4].scope=$context.scopes[0].scope',scopes],
  ['required command flags','$context.requiredCommandFlags=$false',ordinary],
  ['Bypass present','$context.bypassPresent=$true',ordinary],
 ];
 const fixture=cases.map(([name,mutation])=>`$context=New-FixtureContext;${mutation};$rejected=$false;$reason=$null;try{Assert-P2SourceContext $context}catch{$rejected=$true;$reason=$_.Exception.Message};$results+=@([pscustomobject]@{name=${q(name)};rejected=$rejected;reason=$reason;sourceReads=$script:sourceReads})`).join(';');
 const r=ps(contextSeed+`$results=@();${fixture};ConvertTo-Json -InputObject $results -Depth 6`);
 assert.equal(r.length,cases.length);
 for(const [index,[name,,reason]] of cases.entries()){assert.equal(r[index].name,name);assert.equal(r[index].rejected,true,name);assert.equal(r[index].reason,reason,name);assert.equal(r[index].sourceReads,0,name);}
});

test('the probe AST contains no product, audit, service, permission or permanent-subscription mutation',()=>{
 const r=ps(`$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{forbidden=@($commands|Where-Object{$_-match'^(Start-Process|Stop-Process|auditpol|sc|sc.exe|New-Service|Set-Service|Start-Service|Stop-Service|Set-Acl|Set-ExecutionPolicy|Set-CimInstance|New-CimInstance|Remove-CimInstance|Invoke-CimMethod|Set-WmiInstance|Remove-WmiObject|Clear-EventLog|Remove-EventLog|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter|Read-R17InitialSample|Invoke-P2SingleSample)$'});dangerousMethods=@($methods|Where-Object{$_-in@('SaveChanges','Kill','Terminate','Put','Delete','CloseMainWindow')});permanentSource=($text-match'__EventFilter|__EventConsumer|ActiveScriptEventConsumer|root[\\/]subscription')}|ConvertTo-Json -Depth 6`);
 assert.deepEqual(r.forbidden,[]);assert.deepEqual(r.dangerousMethods,[]);assert.equal(r.permanentSource,false);
});
