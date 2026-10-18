import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {dirname,resolve,join,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),script=resolve(here,'repair-bundle/apply-repair.ps1');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const io1175="[IO.IOException]::new('controlled1175',[int]0x80070497)";
const permittedFixtureRoot=resolve('C:/Users/29628/Desktop/2026案件脱敏软件/.task-work/WB08-PREVIEW-CONFIRM-01/installer-tests');
const fixtureRoot=resolve(process.env.WB08_PREVIEW_REPAIR_FIXTURE_ROOT??permittedFixtureRoot);
assert.ok(fixtureRoot===permittedFixtureRoot||fixtureRoot.startsWith(permittedFixtureRoot+sep),'test fixture outside authorized short root');
mkdirSync(fixtureRoot,{recursive:true});

function execute(name,native,extra='',after=''){
 mkdirSync(join(fixtureRoot,'retry-fixtures'),{recursive:true});
 const fixture=mkdtempSync(join(fixtureRoot,'retry-fixtures/case-')),root=join(fixture,'owned-target-'+randomUUID().replaceAll('-',''));
 const source=join(root,'staging/source.bin'),destination=join(root,'out/main/chunks/window.js');
 for(const path of [source,destination])mkdirSync(dirname(path),{recursive:true});
 const next=Buffer.from('next-'+name),old=Buffer.from('old-'+name);writeFileSync(source,next);writeFileSync(destination,old);
 const body=`$ErrorActionPreference='Stop'
. ([scriptblock]::Create([IO.File]::ReadAllText(${quote(script)},[Text.Encoding]::UTF8))) -DefinitionsOnly
$root=${quote(root)};$source=${quote(source)};$destination=${quote(destination)}
$sourcePin=[pscustomobject]@{bytes=${next.length};sha256='${hash(next)}'};$destinationPin=[pscustomobject]@{bytes=${old.length};sha256='${hash(old)}'}
$script:WB08RetryCalls=0;$script:WB08ProcessChecks=0;$script:WB08NativeFirstError=$null
function Get-CimInstance {param($ClassName,$Filter) $script:WB08ProcessChecks++;return @()}
function Invoke-RepairNativeReplace([string]$Source,[string]$Destination){$script:WB08RetryCalls++;${native}}
${extra}
$outcome='success';$caught=$null;$hresult=$null
try{Replace-RepairFile $root $source $destination $sourcePin $destinationPin}catch{$outcome='refused';$caught=$_.Exception.Message;$io=$_.Exception;while($io-and$io-isnot[IO.IOException]){$io=$io.InnerException};if($io){$hresult=$io.HResult}}
${after}
$result=@{scenario=${quote(name)};outcome=$outcome;error=$caught;hresult=$hresult;nativeCalls=$script:WB08RetryCalls;processChecks=$script:WB08ProcessChecks;sourceExists=(Test-Path -LiteralPath $source);destinationSha256=(Get-RepairHash $destination);firstActualNativeError=$script:WB08NativeFirstError}
[IO.File]::WriteAllText(${quote(join(fixture,'result.json'))},($result|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
`;
 const run=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(body,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(run.error,undefined);assert.equal(run.status,0,run.stderr);
 const result=JSON.parse(readFileSync(join(fixture,'result.json'),'utf8'));return {result,old:hash(old),next:hash(next),fixture};
}
test('replace helper exists with bounded 1175 retry before exercising native writes',()=>{
 assert.match(readFileSync(script,'utf8'),/function Replace-RepairFile\(/,'bounded helper is missing');
});
test('1175 once then actual atomic replacement succeeds after all guards run again',()=>{
 const {result,next}=execute('once',`if($script:WB08RetryCalls-eq1){throw ${io1175}};[IO.File]::Replace($Source,$Destination,[NullString]::Value)`);
 assert.equal(result.outcome,'success');assert.equal(result.nativeCalls,2);assert.equal(result.processChecks,2);assert.equal(result.sourceExists,false);assert.equal(result.destinationSha256,next);
});
test('exhausted 1175 stops after four attempts without altering either file',()=>{
 const {result,old}=execute('exhausted',`throw ${io1175}`);
 assert.equal(result.outcome,'refused');assert.equal(result.hresult,-2147023721);assert.equal(result.nativeCalls,4);assert.equal(result.processChecks,4);assert.equal(result.sourceExists,true);assert.equal(result.destinationSha256,old);
});
test('non1175 IOException is refused on its first attempt',()=>{
 const {result,old}=execute('non1175',"throw [IO.IOException]::new('controlled32',[int]0x80070020)");
 assert.equal(result.outcome,'refused');assert.equal(result.nativeCalls,1);assert.equal(result.processChecks,1);assert.equal(result.sourceExists,true);assert.equal(result.destinationSha256,old);
});
test('same low word from another HRESULT facility is refused on its first attempt',()=>{
 const {result,old}=execute('other-facility',"throw [IO.IOException]::new('controlled other facility',[int]0x80130497)");
 assert.equal(result.outcome,'refused');assert.equal(result.hresult,-2146237289);assert.equal(result.nativeCalls,1);assert.equal(result.processChecks,1);assert.equal(result.sourceExists,true);assert.equal(result.destinationSha256,old);
});
for(const changed of ['source','destination'])test(changed+' mutation between attempts refuses before another native replace',()=>{
 const {result}=execute(changed,`[IO.File]::WriteAllText($${changed},'changed outside retry');throw ${io1175}`);
 assert.equal(result.outcome,'refused');assert.equal(result.error,'HASH_MISMATCH');assert.equal(result.nativeCalls,1);assert.equal(result.processChecks,2);
});
test('a newly active target process blocks the next attempt',()=>{
 const extra="function Get-CimInstance {param($ClassName,$Filter) $script:WB08ProcessChecks++;if($script:WB08RetryCalls-gt0){return [pscustomobject]@{ExecutablePath=$destination}};return @()}";
 const {result,old}=execute('process',`throw ${io1175}`,extra);
 assert.equal(result.outcome,'refused');assert.equal(result.error,'PROCESS_LIVE');assert.equal(result.nativeCalls,1);assert.equal(result.destinationSha256,old);
});
test('a junction introduced between attempts is refused before another native replace',()=>{
 const native=`$chunks=[IO.Path]::GetDirectoryName($Destination);$held=$chunks+'-held';if(-not$chunks.StartsWith($root+'\')-or-not$held.StartsWith($root+'\')){throw 'TEST_SCOPE'};[IO.Directory]::Move($chunks,$held);$null=New-Item -ItemType Junction -Path $chunks -Target $held;throw ${io1175}`;
 const after="$chunks=[IO.Path]::GetDirectoryName($destination);$held=$chunks+'-held';if(Test-Path -LiteralPath $held){Assert-RepairPlain $held;[IO.Directory]::Delete($chunks);[IO.Directory]::Move($held,$chunks)}";
 const {result,old}=execute('reparse',native,'',after);
 assert.equal(result.outcome,'refused');assert.equal(result.error,'PATH_REPARSE');assert.equal(result.nativeCalls,1);assert.equal(result.destinationSha256,old);
});
test('a real no-delete-share lock records its actual code and cannot weaken retry filtering',()=>{
 const extra=`Add-Type -TypeDefinition 'using System;using System.IO;using System.Threading;public static class WB08RetryLock {static FileStream s;static Timer t;public static void Hold(string p){s=File.Open(p,FileMode.Open,FileAccess.Read,FileShare.ReadWrite);t=new Timer(_=>Release(),null,Timeout.Infinite,Timeout.Infinite);}public static void Arm(){t.Change(150,Timeout.Infinite);}public static void Release(){var x=Interlocked.Exchange(ref s,null);if(x!=null)x.Dispose();var y=Interlocked.Exchange(ref t,null);if(y!=null)y.Dispose();}}'
[WB08RetryLock]::Hold($destination)`;
 const native="if($script:WB08RetryCalls-eq1){[WB08RetryLock]::Arm()};try{[IO.File]::Replace($Source,$Destination,[NullString]::Value)}catch{$io=$_.Exception;while($io-and$io-isnot[IO.IOException]){$io=$io.InnerException};if($null-eq$script:WB08NativeFirstError){$script:WB08NativeFirstError=if($io){$io.HResult}else{$_.Exception.HResult}};throw}";
 const {result,old,next,fixture}=execute('real-lock',native,extra,'[WB08RetryLock]::Release()');
 writeFileSync(join(here,'real-lock-verification.json'),JSON.stringify({schemaVersion:1,fixture:fixture.split(/[\\/]/).at(-1),...result},null,2)+'\n');
 assert.ok([-2147023721,-2147024864].includes(result.firstActualNativeError),'unexpected native lock error');
 if(result.firstActualNativeError===-2147023721){assert.equal(result.outcome,'success');assert.ok(result.nativeCalls>=2&&result.nativeCalls<=4);assert.equal(result.destinationSha256,next)}
 else{assert.equal(result.outcome,'refused');assert.equal(result.nativeCalls,1);assert.equal(result.destinationSha256,old)}
});
