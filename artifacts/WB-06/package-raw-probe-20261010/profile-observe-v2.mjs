import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url)),label=process.argv[2];assert.ok(['before-v2','after-v2'].includes(label));
const paths=JSON.parse(await readFile(join(here,'path-length-inventory.json'),'utf8')).longFiles.map(e=>e.path);
const jobs=['eea8c1e7-8b01-467d-b67f-770002419f25','c91ea2b7-aceb-43f2-b29c-03c66aa613ab'];
const input=join(here,'profile-'+label+'-input.json');await writeFile(input,JSON.stringify({paths,jobs}),{flag:'wx'});
const code=`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Security.Principal;
public static class WB06ProfileObserve {
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
 [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int GetAppContainerFolderPath(string sid,out IntPtr folder);
 [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
 public static string[] Query(string name) { IntPtr p=IntPtr.Zero; string sid;
  try { if(DeriveAppContainerSidFromAppContainerName(name,out p)<0)throw new Exception("derive failed"); sid=new SecurityIdentifier(p).Value; } finally {if(p!=IntPtr.Zero)FreeSid(p);}
  IntPtr folder=IntPtr.Zero; try {int hr=GetAppContainerFolderPath(sid,out folder);return new[]{name,sid,hr<0?"":Marshal.PtrToStringUni(folder),hr.ToString()};} finally {if(folder!=IntPtr.Zero)Marshal.FreeCoTaskMem(folder);}
 }
}
'@
$data=[IO.File]::ReadAllText($env:WB06_PROFILE_INPUT,[Text.Encoding]::UTF8)|ConvertFrom-Json
$profiles=@($data.jobs|ForEach-Object { $p=[WB06ProfileObserve]::Query('CaseRedactor.Mineru.Job.'+$_); [pscustomobject]@{jobId=$_;name=$p[0];sid=$p[1];folder=$p[2];folderErrorCode=[int]$p[3];folderExists=[IO.Directory]::Exists($p[2])} })
$files=@($data.paths|ForEach-Object { $p=$_; $s=[IO.File]::GetAccessControl($p,[Security.AccessControl.AccessControlSections]::Access); $rules=@($s.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])|ForEach-Object {$_.IdentityReference.Value}); [pscustomobject]@{path=$p;dacl=$s.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access);sids=$rules} })
[pscustomobject]@{profiles=$profiles;files=$files}|ConvertTo-Json -Depth 6`;
const child=spawnSync('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',env:{...process.env,WB06_PROFILE_INPUT:input}});
await writeFile(join(here,'profile-'+label+'.log'),(child.stdout??'')+(child.stderr??''),{flag:'wx'});assert.equal(child.status,0);
const result=JSON.parse(child.stdout);assert.deepEqual(result.files.map(f=>f.path),paths);assert.deepEqual(result.profiles.map(p=>p.jobId),jobs);
for(const file of result.files)for(const profile of result.profiles)assert.ok(!file.sids.includes(profile.sid),'owned job ACE remains on long-path file');
if(label==='after-v2')for(const profile of result.profiles){assert.equal(profile.folderExists,false,'owned profile folder remains');assert.ok([0,-2147024894,-2147024893].includes(profile.folderErrorCode),'unexplained folder query error');}
await writeFile(join(here,'profile-'+label+'.json'),JSON.stringify({scope:'read-only-owned-profile-and-two-long-file-ACL-observation',...result},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({phase:label,profiles:result.profiles.map(p=>({jobId:p.jobId,folderExists:p.folderExists})),ownedAceCount:0}));
