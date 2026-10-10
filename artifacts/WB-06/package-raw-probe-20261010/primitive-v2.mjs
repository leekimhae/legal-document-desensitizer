import assert from 'node:assert/strict';
import {readFile, writeFile, copyFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const source=join(here,'PathPrimitive-v2.cs');
const executable=join(here,'PathPrimitive-v2.exe');
const compiler=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const compile=spawnSync(compiler,['/nologo','/optimize+','/codepage:65001','/target:exe','/platform:x64','/reference:System.Web.Extensions.dll',`/out:${executable}`,source],{windowsHide:true,encoding:'utf8'});
await writeFile(join(here,'primitive-v2-build.log'),(compile.stdout??'')+(compile.stderr??''),{flag:'wx'});
assert.equal(compile.status,0);
const input=join(here,'../package-path-diagnostic-66967bc4-8d15-4f41-b006-1437654ad738/probe-input.json');
for(const mode of ['default','modern-path']) {
  const exe=mode==='default'?executable:join(here,'PathPrimitive-v2-modern.exe');
  if(mode!=='default') {await copyFile(executable,exe);await writeFile(exe+'.config','<configuration><runtime><AppContextSwitchOverrides value="Switch.System.IO.UseLegacyPathHandling=false;Switch.System.IO.BlockLongPaths=false" /></runtime></configuration>',{flag:'wx'});}
  const child=spawnSync(exe,[input],{env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR??process.env.SystemRoot},windowsHide:true,encoding:'utf8'});
  await writeFile(join(here,'primitive-v2-'+mode+'.log'),(child.stdout??'')+(child.stderr??''),{flag:'wx'});
  assert.equal(child.status,0);const report=JSON.parse(child.stdout);
  await writeFile(join(here,'primitive-v2-'+mode+'.json'),JSON.stringify({scope:'same-compiler-read-only-path-primitives-no-host-no-ACL-writes',exitCode:child.status,...report},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({mode,...report}));
}
