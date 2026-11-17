import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const q=s=>"'"+s.replaceAll("'","''")+"'";
const directory=path.resolve('tools/wb08/p2-recorder');
function ps(body){
 const code="$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+body;
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}
test('the complete PS5.1 reference parses as strict UTF-8 and has definitions only at file scope',()=>{
 const r=ps(`$s=[IO.File]::ReadAllText(${q(path.join(directory,'recorder.ps1'))},[Text.UTF8Encoding]::new($false,$true));$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput($s,[ref]$t,[ref]$e);@{psVersion=$PSVersionTable.PSVersion.ToString();errors=$e.Count;actions=@($a.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count}|ConvertTo-Json`);
 assert.match(r.psVersion,/^5\.1\./u);assert.equal(r.errors,0);assert.equal(r.actions,0);
});
test('both C# helpers compile together without constructing a native provider or making a source query',()=>{
 const r=ps(`$p=@(${q(path.join(directory,'query-pin.cs'))},${q(path.join(directory,'process-snapshot.cs'))});foreach($f in $p){$null=[IO.File]::ReadAllText($f,[Text.UTF8Encoding]::new($false,$true))};Add-Type -Path $p;$flags=[Reflection.BindingFlags]'NonPublic,Static';$imports=@(foreach($type in @([Wb08.P2Recorder.NativeQueryApi],[Wb08.P2Recorder.NativeProcessSnapshotApi])){foreach($m in $type.GetMethods($flags)){if($m.GetCustomAttributes([Runtime.InteropServices.DllImportAttribute],$false).Count){$m.Name}}});@{compiled=$true;imports=@($imports|Sort-Object -Unique)}|ConvertTo-Json -Depth 4`);
 assert.equal(r.compiled,true);assert.deepEqual(r.imports,['CloseHandle','CreateToolhelp32Snapshot','GetProcessId','GetProcessTimes','OpenProcess','Process32FirstW','Process32NextW','WaitForSingleObject']);
});

test('all real adapter modules parse as definitions only and the three native helpers compile with read-only imports',()=>{
 const files=['provider.ps1','runner.ps1','entry.ps1','native-entry.ps1'];
 const r=ps(`$counts=@(foreach($f in @(${files.map(f=>q(path.join(directory,f))).join(',')})){$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($f,[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);@{errors=$e.Count;actions=@($a.EndBlock.Statements|Where-Object{$_-isnot[Management.Automation.Language.FunctionDefinitionAst]}).Count}});Add-Type -Path @(${['query-pin.cs','process-snapshot.cs','window-metadata.cs'].map(f=>q(path.join(directory,f))).join(',')});$imports=@(foreach($type in @([Wb08.P2Recorder.NativeQueryApi],[Wb08.P2Recorder.NativeProcessSnapshotApi],[Wb08.P2Recorder.NativeWindowMetadataApi])){foreach($m in $type.GetMethods([Reflection.BindingFlags]'NonPublic,Static')){if($m.GetCustomAttributes([Runtime.InteropServices.DllImportAttribute],$false).Count){$m.Name}}});@{counts=$counts;imports=@($imports|Sort-Object -Unique)}|ConvertTo-Json -Depth 6`);
 for(const item of r.counts){assert.equal(item.errors,0);assert.equal(item.actions,0);}
 assert.deepEqual(r.imports,['CloseHandle','CreateToolhelp32Snapshot','EnumWindows','GetClassNameW','GetProcessId','GetProcessTimes','GetWindowThreadProcessId','IsWindowVisible','OpenProcess','Process32FirstW','Process32NextW','WaitForSingleObject']);
});
