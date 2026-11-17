import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import * as prepare from '../../tools/wb08/p2-fifth/prepare.mjs';
import {createNetworkPrecheck,task as networkTask,guestRoot as networkGuestRoot,run} from '../../tools/wb08/p2-fifth/network.mjs';

const q=s=>"'"+s.replaceAll("'","''")+"'";
function fixture(t,kind){
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-fifth-task-cleanup-'));t.after(()=>{assert.equal(path.dirname(path.resolve(temporary)),path.resolve(os.tmpdir()));fs.rmSync(temporary,{recursive:true,force:true});});
 if(kind==='main'){
  const config=JSON.parse(fs.readFileSync(path.resolve('artifacts/WB-08/p2-readiness-20261117/p2-readiness-diag-20261117-03/tools/config.json'),'utf8'));
  Object.assign(config,{run,guestRoot:prepare.guestRoot,outputRoot:prepare.outputRoot,recorder:{...prepare.recorderDefaults}});config.protection.additionalRoots=[...prepare.protectedRoots];config.protection.flatEvidenceFiles=prepare.flatEvidencePaths.map(path=>({path,bytes:1,sha256:'a'.repeat(64)}));
  const task=prepare.taskCommand(config,'a'.repeat(64),'b'.repeat(64));return {temporary,script:prepare.cleanupCommand(config,task),taskName:task.taskName,argument:task.argument,guestRoot:config.guestRoot};
 }
 const root=path.join(temporary,'network');const tool=createNetworkPrecheck({hostRoot:root,parsePowerShell:()=>({version:'5.1.fixture',errors:0,ids:[]}),invokeBroker:()=>{throw Error('CAPTURE_ONLY_NO_BROKER');}});tool.prepare();
 fs.writeFileSync(path.join(root,'network-result.json'),JSON.stringify({run,productStarts:0,uiaSamples:0}),{flag:'wx'});assert.throws(()=>tool.cleanup(),/CAPTURE_ONLY_NO_BROKER/u);
 const binding=JSON.parse(fs.readFileSync(path.join(root,'task-binding.json'),'utf8'));return {temporary,script:fs.readFileSync(path.join(root,'cleanup.ps1'),'utf8'),taskName:networkTask,argument:'-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand '+Buffer.from(binding.bootstrap,'utf16le').toString('base64'),guestRoot:networkGuestRoot};
}
function execute(f,mode){
 const script=f.script.replaceAll(f.guestRoot,f.temporary);
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$script:mode=${q(mode)};$script:unregistered=0;$script:queries=@();$script:exports=0;$script:hashes=0;$task=[pscustomobject]@{TaskName=${q(f.taskName)};TaskPath='\\';State='Ready';Principal=[pscustomobject]@{RunLevel='Limited';LogonType='Interactive';UserId='DESKTOP-NTBK127\\小李'};Actions=@([pscustomobject]@{Execute='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';Arguments=${q(f.argument)}})};if($script:mode-ceq'wrong-task-path'){$task.TaskPath='\\other\\'}
function Get-ScheduledTask {param($TaskName,$TaskPath,$ErrorAction)$script:queries+=@([pscustomobject]@{name=$TaskName;path=$TaskPath;errorAction=$ErrorAction});if($script:unregistered-gt0){if($script:mode-ceq'query-fails'){if($ErrorAction-ceq'SilentlyContinue'){return};throw [UnauthorizedAccessException]::new('PRIVATE_QUERY_FAILURE')};return};$task}
function Get-ScheduledTaskInfo {param($TaskName,$TaskPath,$ErrorAction)[pscustomobject]@{LastTaskResult=0}}
function Export-ScheduledTask {param($TaskName,$TaskPath,$ErrorAction)$script:exports++;'<Task>local synthetic fifth cleanup metadata</Task>'}
function Unregister-ScheduledTask {param($TaskName,$TaskPath,$Confirm,$ErrorAction)$script:unregistered++}
function Get-FileHash {param($LiteralPath,$Algorithm)$script:hashes++;if($script:mode-ceq'xml-mismatch'){[pscustomobject]@{Hash=('0'*64)};return};$h=[Security.Cryptography.SHA256]::Create();try{[pscustomobject]@{Hash=([BitConverter]::ToString($h.ComputeHash([IO.File]::ReadAllBytes($LiteralPath)))).Replace('-','')}}finally{$h.Dispose()}}
$failed=$false;$receipt=$null;try{$receipt=& ([scriptblock]::Create(${q(script)}))}catch{$failed=$true};@{failed=$failed;receipt=$receipt;unregistered=$script:unregistered;queries=$script:queries;exports=$script:exports;hashes=$script:hashes}|ConvertTo-Json -Depth 6`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(r.status,0,r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
for(const kind of ['main','network']){
 test(kind+' task cleanup cannot infer removal from a failed final root task query',t=>{const f=fixture(t,kind),r=execute(f,'query-fails');assert.equal(r.failed,true);assert.equal(r.receipt,null);assert.equal(r.unregistered,1);assert.equal(r.queries.at(-1).errorAction,'Stop');assert.equal(r.queries.at(-1).path,'\\');});
 test(kind+' XML must flush and match its expected hash before unregister',t=>{const f=fixture(t,kind),r=execute(f,'xml-mismatch');assert.equal(r.failed,true);assert.equal(r.unregistered,0);assert.ok(r.hashes>0);assert.match(f.script,/\.Flush\(\$true\)/u);});
 test(kind+' task cleanup rejects a nonroot task path before export or unregister',t=>{const r=execute(fixture(t,kind),'wrong-task-path');assert.equal(r.failed,true);assert.equal(r.exports,0);assert.equal(r.unregistered,0);});
 test(kind+' task cleanup proves root absence only after successful explicit enumeration',t=>{const f=fixture(t,kind),r=execute(f,'normal');assert.equal(r.failed,false);assert.equal(r.unregistered,1);assert.ok(r.queries.every(q=>q.path==='\\'&&q.errorAction==='Stop'));assert.equal(r.queries.at(-1).name,null);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_/u);});
}
