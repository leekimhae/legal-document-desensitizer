import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-metadata-timing/probe.ps1');
const q=s=>"'"+s.replaceAll("'","''")+"'";
const sha=b=>createHash('sha256').update(b).digest('hex');
function temporary(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-metadata-timing-entry-'));t.after(()=>{const real=fs.realpathSync(dir);assert.equal(path.dirname(real),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(real).startsWith('wb08-metadata-timing-entry-'));fs.rmSync(real,{recursive:true,force:true});});return dir;}
function ps(body){
 assert.ok(fs.existsSync(source),'P2_METADATA_TIMING_ENTRY_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'TIMING_ENTRY_PARSE'};foreach($f in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($f.Extent.Text))};${body}`;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
const fake=String.raw`
$fixture=@{statuses=@('OK');made=0;starts=0;handles=0;stdin=0;waits=0;disposes=0;calls=0;waitOk=$true;disposeOk=$true;parameters=$null}
$newProcess={
 $fixture.made++;$index=$fixture.made;$stream=[pscustomobject]@{Fixture=$fixture};$stream|Add-Member ScriptMethod Close {$this.Fixture.stdin++}
 $p=[pscustomobject]@{Id=[int](9000+$index);StartTime=[DateTime]::Parse('2026-11-18T00:00:00Z').ToUniversalTime().AddMilliseconds($index);SessionId=[int]1;HasExited=$false;ExitCode=[int]1;StandardInput=$stream;Fixture=$fixture}
 $p|Add-Member ScriptMethod Start {$this.Fixture.starts++;$true};$p|Add-Member ScriptProperty Handle {$this.Fixture.handles++;[IntPtr]1234}
 $p|Add-Member ScriptMethod WaitForExit {param($ms)if($ms-ne5000){throw 'PRIVATE_WAIT_BUDGET'};$this.Fixture.waits++;$this.HasExited=$this.Fixture.waitOk;$this.Fixture.waitOk}
 $p|Add-Member ScriptMethod Dispose {$this.Fixture.disposes++;if(!$this.Fixture.disposeOk){throw 'PRIVATE_DISPOSE'}};$p
}.GetNewClosure()
$attempt={param($parameters)$fixture.parameters=$parameters;$index=$fixture.calls;$fixture.calls++;$status=$fixture.statuses[[Math]::Min($index,$fixture.statuses.Count-1)];@{schemaVersion=1;scope='READ_P2_NATIVE_METADATA_ONLY';status=$status;timing=@{totalMs=[long]120;queryMs=[long]70;ownerMs=[long]40;windowMs=[long]5;otherMs=[long]5};calls=@{nativeReader=1;query=1;owner=1;window=1};errorCode=$(if($status-ceq'ERROR'){'SOURCE_EXCEPTION'}else{$null});raw='PRIVATE_METADATA'}}.GetNewClosure()
$operations=@{NewProcess=$newProcess;Attempt=$attempt;Query={param($id,$properties)throw 'PRIVATE_NEVER_QUERY'};Owner={param($c)throw 'PRIVATE_NEVER_OWNER'};Window={param($api,$id)throw 'PRIVATE_NEVER_WINDOW'};Clock={[long]1};WindowApi=[pscustomobject]@{};ProviderPath='C:\fixture\provider.ps1';ExpectedSession=[int]1}
`;

test('the complete owning source parses on PS5.1 and contains no process-query warmup or force action',()=>{
 const r=ps(`$cmd=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$methods=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{version=$PSVersionTable.PSVersion.ToString();queries=@($cmd|Where-Object{$_-ceq'Get-CimInstance'}).Count;owners=@($cmd|Where-Object{$_-ceq'Invoke-CimMethod'}).Count;addTypes=@($cmd|Where-Object{$_-ceq'Add-Type'}).Count;starts=@($methods|Where-Object{$_-ceq'Start'}).Count;forbidden=@($cmd|Where-Object{$_-match'^(Start-Process|Stop-Process|Set-ExecutionPolicy|Register-CimIndicationEvent|Get-WinEvent|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter)$'});kills=@($methods|Where-Object{$_-in@('Kill','Terminate','CloseMainWindow')});windowOnly=($text-match"Add-Type -TypeDefinition.*window-metadata.cs");cmd=($text-match'/d /q /c.*set /p WB08_SAMPLE=')}|ConvertTo-Json -Depth 5`);
 assert.match(r.version,/^5\.1\./u);assert.equal(r.queries,1);assert.equal(r.owners,1);assert.equal(r.addTypes,1);assert.equal(r.starts,1);assert.equal(r.windowOnly,true);assert.equal(r.cmd,true);assert.deepEqual(r.forbidden,[]);assert.deepEqual(r.kills,[]);
});

test('five pinned source members plus manifest accept only the one fixed transport proof and reject drift',t=>{
 const dir=temporary(t),members=['probe.ps1','timing.ps1','recorder.ps1','provider.ps1','window-metadata.cs'];for(const name of members)fs.writeFileSync(path.join(dir,name),'fixture '+name);
 const m={schemaVersion:1,kind:'WB08_P2_METADATA_TIMING_MANIFEST',run:'p2-metadata-timing-20261118-01',files:members.map(name=>{const b=fs.readFileSync(path.join(dir,name));return {name,bytes:b.length,sha256:sha(b)};})};const bytes=Buffer.from(JSON.stringify(m));fs.writeFileSync(path.join(dir,'manifest.json'),bytes);fs.writeFileSync(path.join(dir,'remote-root-proof.json'),'{}');
 const r=ps(`$first=Read-P2TimingPinnedInputs ${q(dir)} ${q(sha(bytes))};[IO.File]::AppendAllText(${q(path.join(dir,'provider.ps1'))},'drift');$failed=$false;try{$null=Read-P2TimingPinnedInputs ${q(dir)} ${q(sha(bytes))}}catch{$failed=$true};@{members=$first.sources.Count;failed=$failed}|ConvertTo-Json`);assert.equal(r.members,5);assert.equal(r.failed,true);
});

test('ordinary context and fixed disconnected network gates reject drift without querying processes',()=>{
 const r=ps(String.raw`$c=[pscustomobject]@{identity='DESKTOP-NTBK127\小李';session=[int]1;elevated=$false;psVersion='5.1.fixture';apartment='STA';effectivePolicy='Restricted';processPolicy=$null;scopes=@('MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'|ForEach-Object{[pscustomobject]@{scope=$_;policy='Undefined'}});commandFlags=@{noProfile=$true;nonInteractive=$true;sta=$true;hidden=$true;encodedCommand=$true;noBypass=$true}};Assert-P2TimingContext $c;Assert-P2TimingNetwork @([pscustomobject]@{name='Ethernet0';status='Disconnected'});$bad=0;foreach($key in @('identity','session','elevated','effectivePolicy','processPolicy')){$copy=$c|ConvertTo-Json -Depth 7|ConvertFrom-Json;if($key-ceq'session'){$copy.$key=2}elseif($key-ceq'elevated'){$copy.$key=$true}else{$copy.$key='bad'};try{Assert-P2TimingContext $copy}catch{$bad++}};try{Assert-P2TimingNetwork @([pscustomobject]@{name='Ethernet0';status='Up'})}catch{$bad++};@{rejected=$bad}|ConvertTo-Json`);assert.equal(r.rejected,6);
});

test('one successful sample holds its process handle and closes stdin waits exits and disposes before writing evidence',t=>{
 const dir=temporary(t);const r=ps(fake+`$operations.Context=[pscustomobject]@{identity='fixture';session=1};$operations.Network=@([pscustomobject]@{name='Ethernet0';status='Disconnected'});$result=Invoke-P2TimingOwnedSequence ${q(dir)} $operations;@{result=$result;starts=$fixture.starts;handles=$fixture.handles;stdin=$fixture.stdin;waits=$fixture.waits;disposes=$fixture.disposes;pid=$fixture.parameters.ProcessId;provider=$fixture.parameters.ProviderPath;files=@([IO.Directory]::GetFiles(${q(dir)})|ForEach-Object{[IO.Path]::GetFileName($_)})}|ConvertTo-Json -Depth 14`);
 assert.equal(r.result.status,'OK');assert.equal(r.result.context?.identity,'fixture');assert.deepEqual(r.result.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.equal(r.result.attempts.length,1);assert.equal(r.result.attempts[0].cleanup.verified,true);assert.equal(r.result.attempts[0].cleanup.exitCode,1);assert.equal(r.starts,1);assert.ok(r.handles>=1);assert.equal(r.stdin,1);assert.equal(r.waits,1);assert.equal(r.disposes,1);assert.equal(r.pid,9001);assert.equal(r.provider,'C:\\fixture\\provider.ps1');assert.ok(r.files.includes('measurement.claim.json'));assert.ok(r.files.includes('attempt-01.json'));assert.ok(r.files.includes('result.json'));assert.doesNotMatch(JSON.stringify(r.result),/PRIVATE|raw|commandLine|"handle"\s*:/iu);
});

for(const statuses of [['METADATA_TIMEOUT','OK'],['METADATA_TIMEOUT','METADATA_TIMEOUT','METADATA_TIMEOUT'],['ERROR','OK']])test('only verified timeouts may advance: '+statuses.join(','),t=>{
 const dir=temporary(t);const r=ps(fake+`$fixture.statuses=@(${statuses.map(q).join(',')});$result=Invoke-P2TimingOwnedSequence ${q(dir)} $operations;@{result=$result;starts=$fixture.starts;stdin=$fixture.stdin;disposes=$fixture.disposes}|ConvertTo-Json -Depth 14`);const count=statuses[0]==='ERROR'?1:statuses.length;assert.equal(r.starts,count);assert.equal(r.stdin,count);assert.equal(r.disposes,count);assert.equal(r.result.attempts.length,count);assert.equal(r.result.status,statuses[count-1]);assert.equal(r.result.limitReached,count===3&&statuses.at(-1)==='METADATA_TIMEOUT');assert.equal(new Set(r.result.attempts.map(a=>a.sample.pid)).size,count);assert.equal(new Set(r.result.attempts.map(a=>a.sample.startedUtc)).size,count);assert.equal(r.result.productStarts,0);assert.equal(r.result.uiaSamples,0);
});

test('failed normal cleanup blocks another sample even after a timing timeout',t=>{
 const dir=temporary(t);const r=ps(fake+`$fixture.statuses=@('METADATA_TIMEOUT');$fixture.waitOk=$false;$result=Invoke-P2TimingOwnedSequence ${q(dir)} $operations;@{result=$result;starts=$fixture.starts;disposes=$fixture.disposes}|ConvertTo-Json -Depth 14`);assert.equal(r.result.status,'CLEANUP_ERROR');assert.equal(r.result.attempts.length,1);assert.equal(r.result.attempts[0].cleanup.verified,false);assert.equal(r.starts,1);assert.equal(r.disposes,1);assert.equal(r.result.limitReached,false);
});

test('a create-new measurement claim rejects reuse before starting another process',t=>{
 const dir=temporary(t);const r=ps(fake+`$first=Invoke-P2TimingOwnedSequence ${q(dir)} $operations;$bytes=[IO.File]::ReadAllText(${q(path.join(dir,'measurement.claim.json'))});$rejected=$false;try{$null=Invoke-P2TimingOwnedSequence ${q(dir)} $operations}catch{$rejected=$true};@{rejected=$rejected;starts=$fixture.starts;unchanged=($bytes-ceq[IO.File]::ReadAllText(${q(path.join(dir,'measurement.claim.json'))}))}|ConvertTo-Json`);assert.deepEqual(r,{rejected:true,starts:1,unchanged:true});
});
