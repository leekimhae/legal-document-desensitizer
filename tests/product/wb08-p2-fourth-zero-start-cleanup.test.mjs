import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-fourth/zero-start-cleanup.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const seed=String.raw`
$result=[pscustomobject]@{schemaVersion=1;kind='WB08_P2_READINESS_DIAGNOSTIC_RESULT';run='p2-readiness-diag-20261117-04';status='FAIL';maxStarts=1;starts=0;maxSamples=1;samples=0;anchor=$null;verdict=$null;recorder=$null;launchLineage=$null;close=[pscustomobject]@{status='NOT_STARTED';normalCloseRequested=$false;closeCalls=0;forceUsed=$false;anchor=$null;before=$null;exitProof=$null;remaining=@();remainingChecked=$false;error=$null;remainingError=$null;errors=@()};callerCleanup=[pscustomobject]@{verified=$true;wrapperRemainingCount=0;errors=@()};error=[pscustomobject]@{stage='PROTECTION_BEFORE';code='P2_OPERATION_UNAVAILABLE';type='System.Management.Automation.ItemNotFoundException';hresult=-2146233087};forceUsed=$false;caseCreated=$false;businessReplayed=$false;fullR4PassClaimed=$false;nextRoundAllowed=$false;functionalAcceptance=$false;formalAcceptance=$false;distributionAllowed=$false;productionReady=$false}
$taskName='WB08-P2-READINESS-DIAG-20261117-04';$args='-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ZgBpAHgAdAB1AHIAZQA='
function Hash-Text([string]$Text){$h=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($h.ComputeHash([Text.UTF8Encoding]::new($false).GetBytes($Text)))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}}
$expected=Hash-Text $args;$script:calls=@();$script:mode='good'
$task=[pscustomobject]@{TaskName=$taskName;TaskPath='\';State='Ready';Principal=[pscustomobject]@{RunLevel='Limited';LogonType='Interactive';UserId='DESKTOP-NTBK127\小李'};Actions=@([pscustomobject]@{Execute='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe';Arguments=$args})}
$info=[pscustomobject]@{LastTaskResult=[uint32]0};$xml='<Task>fixture zero-start administrative evidence</Task>'
$deps=@{
 GetTask={param($Name)$script:calls+=@('GetTask');if($Name-cne$taskName){throw 'WRONG_TASK'};$task}
 GetTaskInfo={param($Name)$script:calls+=@('GetTaskInfo');$info}
 ExportTask={param($Name)$script:calls+=@('ExportTask');$xml}
 WriteXml={param($Xml,$Sha)$script:calls+=@('WriteXml');if($Xml-cne$xml-or$Sha-cne(Hash-Text $xml)){throw 'XML_PIN'};if($script:mode-ceq'write-fails'){return $false};$true}
 Unregister={param($Name)$script:calls+=@('Unregister');if($script:mode-ceq'unregister-fails'){throw 'PRIVATE_UNREGISTER_FAILURE'};$true}
 RemainingTasks={param($Name)$script:calls+=@('RemainingTasks');if($script:mode-ceq'remaining-null'){return $null};if($script:mode-ceq'remaining-nonempty'){return ,@($task)};return ,@()}
}
`;
function ps(body){
 assert.ok(fs.existsSync(source),'P2_FOURTH_ZERO_START_CLEANUP_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);. ([scriptblock]::Create([IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true))));${seed}${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
test('zero-start administrative cleanup exports and pins XML before exact task unregister',()=>{
 const r=ps(`$receipt=Invoke-P2FourthZeroStartTaskCleanup $result $expected $deps;@{receipt=$receipt;calls=$script:calls;expectedXmlSha=(Hash-Text $xml)}|ConvertTo-Json -Depth 8`);
 assert.deepEqual(r.calls,['GetTask','GetTaskInfo','ExportTask','WriteXml','Unregister','RemainingTasks']);
 assert.deepEqual(r.receipt,{status:'ZERO_START_TASK_REMOVED',task:'WB08-P2-READINESS-DIAG-20261117-04',remaining:false,originalLastResult:0,productStarts:0,uiaSamples:0,forceUsed:false,xmlSha256:r.expectedXmlSha});
 assert.doesNotMatch(JSON.stringify(r.receipt),/fixture|PRIVATE|Arguments|<Task|recorder/iu);
});
test('wrong run, nonzero or missing counters, active evidence, and unverified cleanup cannot query or mutate tasks',()=>{
 const mutations=["$result.run='p2-readiness-diag-20261117-03'",'$result.starts=1',"$result.starts='0'",'$result.starts=$false',"$result.PSObject.Properties.Remove('samples')",'$result.close.closeCalls=1','$result.close.anchor=@{mainPid=9}','$result.recorder=@{}','$result.callerCleanup.verified=1','$result.callerCleanup.wrapperRemainingCount=1',"$result.error.stage='WINDOW'",'$result|Add-Member NoteProperty runner @{}'];
 for(const change of mutations){const r=ps(`${change};$rejected=$false;try{$null=Invoke-P2FourthZeroStartTaskCleanup $result $expected $deps}catch{$rejected=$true};@{rejected=$rejected;calls=$script:calls}|ConvertTo-Json`);assert.equal(r.rejected,true,change);assert.deepEqual(r.calls,[],change);}
});
test('changed task identity, state, principal, action, or argument hash rejects before XML write and unregister',()=>{
 const changes=["$task.TaskName='other'","$task.State='Running'",'$info.LastTaskResult=[uint32]1',"$task.Principal.RunLevel='Highest'","$task.Principal.UserId='other'","$task.Actions[0].Execute='C:\\other.exe'",'$task.Actions[0].Arguments+=\' drift\'',"$expected=('0'*64)","$task.PSObject.Properties.Remove('TaskPath')",'$task.TaskPath=$null',"$task.TaskPath='\\other\\'"];
 for(const change of changes){const r=ps(`${change};$rejected=$false;try{$null=Invoke-P2FourthZeroStartTaskCleanup $result $expected $deps}catch{$rejected=$true};@{rejected=$rejected;calls=$script:calls}|ConvertTo-Json`);assert.equal(r.rejected,true,change);assert.equal(r.calls.includes('ExportTask'),false,change);assert.equal(r.calls.includes('WriteXml'),false,change);assert.equal(r.calls.includes('Unregister'),false,change);}
});
test('write, unregister, or missing/nonempty final task check failure never returns a removal receipt',()=>{
 for(const mode of ['write-fails','unregister-fails','remaining-null','remaining-nonempty']){const r=ps(`$script:mode=${q(mode)};$message=$null;$receipt=$null;try{$receipt=Invoke-P2FourthZeroStartTaskCleanup $result $expected $deps}catch{$message=$_.Exception.Message};@{receipt=$receipt;message=$message;calls=$script:calls}|ConvertTo-Json`);assert.equal(r.receipt,null);assert.match(r.message,/^P2_ZERO_START_/u);assert.doesNotMatch(r.message,/PRIVATE/iu);if(mode==='write-fails')assert.equal(r.calls.includes('Unregister'),false);}
});
