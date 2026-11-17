import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {buildCommands} from '../../tools/wb08/p2-source-availability/transport.mjs';

const options={guestRoot:String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\source-availability-20261117-01`,probeSha:'a'.repeat(64),manifestSha:'b'.repeat(64),nonce:'d6df87f7-2206-4c9e-8c0a-d35a5bbe7f34'};
test('source transport rejects foreign roots and malformed pins before making commands',()=>{
 for(const change of [{guestRoot:options.guestRoot+'-other'},{guestRoot:options.guestRoot+'\\..'},{probeSha:'a'.repeat(63)},{manifestSha:'G'.repeat(64)},{nonce:"';Start-Process bad;'"}])assert.throws(()=>buildCommands({...options,...change}),/P2_SOURCE_TRANSPORT_SCOPE/u);
});
test('only a hidden ordinary interactive PS5.1 task executes the pinned source probe',()=>{
 const c=buildCommands(options);
 assert.equal(c.taskName,'WB08-P2-SOURCE-AVAILABILITY-20261117-01');
 assert.match(c.argument,/^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
 assert.equal(Buffer.from(c.argument.split(' ').at(-1),'base64').toString('utf16le'),c.bootstrap);
 assert.match(c.dispatch,/-LogonType Interactive -RunLevel Limited/u);
 assert.match(c.dispatch,/-UserId 'DESKTOP-NTBK127\\小李'/u);
 for(const sha of [options.probeSha,options.manifestSha])assert.ok(c.bootstrap.includes(sha));
 assert.match(c.rootCreate,/P2_SOURCE_ROOT_COLLISION/u);assert.match(c.rootCreate,/P2_SOURCE_TASK_COLLISION/u);
 assert.match(c.rootCreate,/root-proof\.json/u);assert.ok(c.rootCreate.includes(options.nonce));
 assert.match(c.cleanup,/P2_SOURCE_CLEANUP_BINDING/u);assert.match(c.cleanup,/task\.xml/u);assert.match(c.cleanup,/Unregister-ScheduledTask/u);
 assert.match(c.collect,/source-status\.json/u);assert.match(c.collect,/source-result\.json/u);
});
test('all generated commands parse in PS5.1 and contain only scoped metadata actions',()=>{
 const c=buildCommands(options),scripts=Object.fromEntries(['rootCreate','bootstrap','verify','dispatch','collect','cleanup'].map(k=>[k,c[k]]));
 const ps=`$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=[Console]::In.ReadToEnd()|ConvertFrom-Json;$out=@();foreach($p in $rows.PSObject.Properties){$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($p.Value,[ref]$tokens,[ref]$errors);$cmd=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$out+=@([pscustomobject]@{name=$p.Name;errors=$errors.Count;commands=$cmd})};$out|ConvertTo-Json -Depth 6`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],{input:JSON.stringify(scripts),encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 const rows=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));assert.equal(rows.length,6);
 for(const row of rows){assert.equal(row.errors,0,row.name);assert.doesNotMatch(row.commands.join('\n'),/Start-Process|Stop-Process|Get-Process|Get-CimInstance|auditpol|New-Service|Set-Acl|Set-ExecutionPolicy|Read-R17InitialSample/iu);}
 for(const script of Object.values(scripts)){assert.doesNotMatch(script,/Bypass|CommandLine|\.Value\b|\.Kill\(|CloseMainWindow|__EventFilter|Win32_ProcessStartTrace/iu);assert.ok(Buffer.from(script,'utf16le').toString('base64').length<26000,'encoded command length');}
});
test('completed owned failures can be unregistered while active or foreign tasks remain rejected',()=>{
 const c=buildCommands(options),sha=createHash('sha256').update(c.argument,'utf8').digest('hex');
 const body=`$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$text=[Console]::In.ReadToEnd();$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'FIXTURE_PARSE'};$guards=@($ast.FindAll({param($node)$node-is[Management.Automation.Language.IfStatementAst]-and$node.Extent.Text-match"throw 'P2_SOURCE_CLEANUP_BINDING'"},$true));if($guards.Count-ne2){throw 'FIXTURE_GUARD_COUNT'};$guard=[scriptblock]::Create(($guards.Extent.Text-join';'));$rows=@();foreach($case in @(@('Ready',0,'DESKTOP-NTBK127\\小李','${sha}'),@('Ready',1,'DESKTOP-NTBK127\\小李','${sha}'),@('Ready',2147942401,'DESKTOP-NTBK127\\小李','${sha}'),@('Running',1,'DESKTOP-NTBK127\\小李','${sha}'),@('Ready',1,'FOREIGN','${sha}'),@('Ready',1,'DESKTOP-NTBK127\\小李','${'0'.repeat(64)}'),@('Ready',1,'DESKTOP-NTBK127\\小李','${sha}','\\foreign\\'))){$t=[pscustomobject]@{State=$case[0];TaskPath=$(if($case.Count-gt4){$case[4]}else{'\\'});Principal=[pscustomobject]@{RunLevel='Limited';LogonType='Interactive';UserId=$case[2]};Actions=@([pscustomobject]@{Execute='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'})};$i=[pscustomobject]@{LastTaskResult=$case[1]};$aSha=$case[3];$rejected=$false;try{&$guard}catch{if($_.Exception.Message-cne'P2_SOURCE_CLEANUP_BINDING'){throw};$rejected=$true};$rows+=@($rejected)};ConvertTo-Json -InputObject $rows`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(body,'utf16le').toString('base64')],{input:c.cleanup,encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 assert.deepEqual(JSON.parse(r.stdout.replace(/^\uFEFF/u,'')),[false,false,false,true,true,true,true]);
 assert.match(c.cleanup,/originalLastResult=\$i.LastTaskResult/u);
});
test('task enumeration failures never become missing-task or clean-remaining evidence',()=>{
 const c=buildCommands(options),scripts={rootCreate:c.rootCreate,dispatch:c.dispatch,cleanup:c.cleanup};
 const body=`$ErrorActionPreference='Stop';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$scripts=[Console]::In.ReadToEnd()|ConvertFrom-Json;function Get-ScheduledTask{[CmdletBinding()]param([string]$TaskName)Write-Error -Exception ([UnauthorizedAccessException]::new('PRIVATE_TASK_ENUM_DENIED'))};function Get-FileHash{[CmdletBinding()]param($LiteralPath,$Algorithm)[pscustomobject]@{Hash=('c'*64)}};function Write-Meta($name,$value){$script:writes+=@($name)};$rows=@();foreach($p in $scripts.PSObject.Properties){$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($p.Value,[ref]$tokens,[ref]$errors);$script:writes=@();$failed=$false;$n='WB08-P2-SOURCE-AVAILABILITY-20261117-01';$r='C:\\fixture';$i=[pscustomobject]@{LastTaskResult=1};if($p.Name-ceq'cleanup'){$statement=@($ast.FindAll({param($x)$x-is[Management.Automation.Language.AssignmentStatementAst]-and$x.Left.Extent.Text-ceq'$remaining'},$true));if($statement.Count-ne1){throw 'FIXTURE_REMAINING_ASSIGNMENT'};$fragment=$p.Value.Substring($statement[0].Extent.StartOffset)}else{$guards=@($ast.FindAll({param($x)$x-is[Management.Automation.Language.IfStatementAst]-and$x.Extent.Text-match"throw 'P2_SOURCE_TASK_COLLISION'"},$true));if($guards.Count-ne1){throw 'FIXTURE_COLLISION_GUARD'};$fragment=$guards[0].Extent.Text};try{. ([scriptblock]::Create($fragment))}catch{$failed=$true};$rows+=@([pscustomobject]@{name=$p.Name;failed=$failed;writes=$script:writes})};$rows|ConvertTo-Json -Depth 6`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(body,'utf16le').toString('base64')],{input:JSON.stringify(scripts),encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);
 const rows=JSON.parse(r.stdout.replace(/^\uFEFF/u,''));assert.equal(rows.length,3);
 for(const row of rows){assert.equal(row.failed,true,row.name);assert.deepEqual(row.writes,[],row.name);}
 assert.match(c.cleanup,/-TaskPath '\\'/u);assert.match(c.cleanup,/\$t.TaskPath-cne'\\'/u);
});
