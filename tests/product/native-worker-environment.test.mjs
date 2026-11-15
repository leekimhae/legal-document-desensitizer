import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import test,{before,after} from 'node:test';

let scratch;
const windows='C:\\Windows',profile='C:\\FixtureProfile',temp=profile+'\\Temp';
const poisonedPath='C:\\Users\\attacker\\tools;.;C:\\dev\\bin';
before(()=>{
 if(process.platform!=='win32')return;
 scratch=mkdtempSync(join(tmpdir(),'native-worker-env-'));
 writeFileSync(join(scratch,'Probe.cs'),String.raw`
using System;using System.Reflection;using System.Text;using System.Web.Script.Serialization;
class WorkerEnvironmentProbe{
 static int Main(string[]args){
  Console.OutputEncoding=new UTF8Encoding(false);
  Environment.SetEnvironmentVariable("PATH",args[0]=="absent"?null:args[1]);
  var flags=BindingFlags.NonPublic|BindingFlags.Static;
  var method=typeof(CaseRedactor.SidecarHost).GetMethod("BuildWorkerEnvironment",flags);
  if(method==null){Console.Error.Write("BuildWorkerEnvironment method missing");return 3;}
  var block=(string)method.Invoke(null,new object[]{@"C:\Windows",@"C:\FixtureProfile\Temp",@"C:\FixtureProfile",41L,57L});
  Console.Write(new JavaScriptSerializer().Serialize(new{block=block,parentPath=Environment.GetEnvironmentVariable("PATH")}));
  return 0;
 }
}`);
 const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe');
 for(const engine of ['mineru','markitdown']){
  const integrity=join(scratch,engine+'.cs');
  writeFileSync(integrity,'namespace CaseRedactor{static class SidecarIntegrity{internal const string Engine="'+engine+'";internal const string ModelRevision="'+'a'.repeat(64)+'";internal static readonly System.Collections.Generic.Dictionary<string,string> Hashes=new System.Collections.Generic.Dictionary<string,string>();}}');
  const built=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001','/platform:x64','/target:exe',
   '/reference:System.Web.Extensions.dll','/main:WorkerEnvironmentProbe',`/out:${join(scratch,engine+'.exe')}`,
   resolve('desktop/native/SidecarHost.cs'),integrity,join(scratch,'Probe.cs')],{encoding:'utf8',windowsHide:true});
  assert.equal(built.status,0,built.stdout+built.stderr);
 }
});
after(()=>{
 if(scratch){assert.equal(dirname(resolve(scratch)),resolve(tmpdir()));assert.match(scratch,/native-worker-env-[^\\/]+$/u);rmSync(scratch,{recursive:true,force:true});}
});

function environment(engine,parent){
 const run=spawnSync(join(scratch,engine+'.exe'),[parent,poisonedPath],{encoding:'utf8',windowsHide:true});
 assert.equal(run.status,0,run.stderr);
 const result=JSON.parse(run.stdout),block=result.block;
 assert.equal(result.parentPath,parent==='absent'?null:poisonedPath,'probe must exercise the specified real parent environment');
 assert.ok(block.endsWith('\0\0'),'Windows requires a double-NUL environment terminator');
 assert.equal(block.slice(0,-2).includes('\0\0'),false,'no early environment terminator');
 const pairs=block.slice(0,-2).split('\0').map(item=>{const at=item.indexOf('=');assert.ok(at>0);return[item.slice(0,at),item.slice(at+1)];});
 const keys=pairs.map(([key])=>key.toUpperCase());
 assert.deepEqual(keys,[...keys].sort(),'environment entries must retain ordinal case-insensitive ordering');
 assert.equal(new Set(keys).size,keys.length,'case-insensitive duplicate variables are forbidden');
 return Object.fromEntries(pairs);
}

for(const parent of ['absent','poisoned']){
 test(`OCR worker gets only the fixed System32 PATH when parent PATH is ${parent}`,{skip:process.platform!=='win32'},()=>{
  const vars=environment('mineru',parent);
  assert.equal(vars.PATH,windows+'\\System32');
  assert.equal(vars.PATH.includes(poisonedPath),false);
  assert.deepEqual(vars,{APPDATA:profile,CASE_REDACTOR_STDERR_HANDLE:'57',CASE_REDACTOR_STDOUT_HANDLE:'41',
   LOCALAPPDATA:profile,PATH:windows+'\\System32',SystemRoot:windows,TEMP:temp,TMP:temp,USERPROFILE:profile,WINDIR:windows});
 });
 test(`ordinary sidecar retains its previous environment with parent PATH ${parent}`,{skip:process.platform!=='win32'},()=>{
  const vars=environment('markitdown',parent);
  assert.deepEqual(vars,{APPDATA:profile,CASE_REDACTOR_STDERR_HANDLE:'57',CASE_REDACTOR_STDOUT_HANDLE:'41',
   LOCALAPPDATA:profile,SystemRoot:windows,TEMP:temp,TMP:temp,USERPROFILE:profile,WINDIR:windows});
  assert.equal(Object.keys(vars).some(key=>key.toUpperCase()==='PATH'),false);
 });
}
