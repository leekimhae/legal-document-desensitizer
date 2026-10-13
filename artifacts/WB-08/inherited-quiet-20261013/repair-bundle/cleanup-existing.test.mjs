import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const directory=fileURLToPath(new URL('.',import.meta.url));
const script=join(directory,'cleanup-existing.ps1');
function run(body){
 const source=`$ErrorActionPreference='Stop'\n. ([scriptblock]::Create([IO.File]::ReadAllText('${script.replaceAll("'","''")}',[Text.Encoding]::UTF8))) -DefinitionsOnly\n${body}`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout.trim());
}
test('repair cleanup accepts only its fixed run and refuses old run, wrong path and profile',()=>{
 const result=run(`$id='879b3adfee0a4c91803d0611dadc869a';$root='C:\\Users\\T\\Desktop\\测试v5\\owned-run-'+$id;$profile='T011-'+$id;$codes=@()\nforeach($mode in @('valid','old','id','path','profile')){$i=@{schemaVersion=1;purpose='WB08Bootstrap';runId=$id;ownedRoot=$root;profileName=$profile};if($mode-eq'old'){$i.runId='75ed585c6b154765af207a4c275f8a97'};if($mode-eq'id'){$i.runId='wrong'};if($mode-eq'path'){$i.ownedRoot='C:\\Other\\owned-run-'+$id};if($mode-eq'profile'){$i.profileName='CaseRedactor-other'};try{Assert-LegacyTuple $i $root $profile;$codes+='accepted'}catch{$codes+=$_.Exception.Message}}\nConvertTo-Json -InputObject $codes -Compress`);
 assert.deepEqual(result,['accepted','INTENT_IDENTITY','INTENT_IDENTITY','INTENT_IDENTITY','INTENT_IDENTITY']);
});
test('unknown Python paths block cleanup and exact live copied Python is detected',()=>{
 const result=run(`$target='C:\\Known\\owned-run\\runtime\\python\\python.exe';$codes=@()\ntry{$null=Get-LegacyProcessCount @([pscustomobject]@{ExecutablePath=$null}) $target;$codes+='accepted'}catch{$codes+=$_.Exception.Message}\n$count=Get-LegacyProcessCount @([pscustomobject]@{ExecutablePath=$target},[pscustomobject]@{ExecutablePath='C:\\Other\\python.exe'}) $target\n[ordered]@{codes=$codes;count=$count}|ConvertTo-Json -Compress`);
 assert.deepEqual(result.codes,['PROCESS_UNVERIFIED']);assert.equal(result.count,1);
});
test('Windows normalized Moniker accepts only the same profile ignoring case',()=>{
 const result=run(`$profile='T011-879b3adfee0a4c91803d0611dadc869a';$codes=@()\nforeach($m in @($profile.ToLowerInvariant(),$profile.ToUpperInvariant(),'T011-00000000000000000000000000000000','CaseRedactor-other')){try{Assert-LegacyMoniker $m $profile;$codes+='accepted'}catch{$codes+=$_.Exception.Message}}\nConvertTo-Json -InputObject $codes -Compress`);
 assert.deepEqual(result,['accepted','accepted','PROFILE_IDENTITY','PROFILE_IDENTITY']);
});
test('account profile and both LocalAppData sources must match the intended user',()=>{
 const result=run(`$root='C:\\Users\\T';$local='C:\\Users\\T\\AppData\\Local';$codes=@()\nforeach($mode in @('valid','account','environment','system','relative')){ $registry=$root;$envLocal=$local;$systemLocal=$local;if($mode-eq'account'){$registry='C:\\Users\\Admin'};if($mode-eq'environment'){$envLocal='C:\\Users\\Admin\\AppData\\Local'};if($mode-eq'system'){$systemLocal=$null};if($mode-eq'relative'){$registry='Users\\T'};try{Assert-LegacyAccountScope $registry $envLocal $systemLocal $root;$codes+='accepted'}catch{$codes+=$_.Exception.Message}}\nConvertTo-Json -InputObject $codes -Compress`);
 assert.deepEqual(result,['accepted','ACCOUNT_SCOPE_MISMATCH','ACCOUNT_SCOPE_MISMATCH','ACCOUNT_SCOPE_MISMATCH','ACCOUNT_SCOPE_MISMATCH']);
});
test('test owned root is bound to the actual current account profile boundary',()=>{
 const result=run(`$codes=@();foreach($root in @('C:\\Users\\T\\owned-run','C:\\Users\\Admin\\owned-run','C:\\Users\\T-other\\owned-run')){try{Assert-LegacyOwnedAccountRoot $root 'C:\\Users\\T';$codes+='accepted'}catch{$codes+=$_.Exception.Message}}\nConvertTo-Json -InputObject $codes -Compress`);
 assert.deepEqual(result,['accepted','ACCOUNT_SCOPE_MISMATCH','ACCOUNT_SCOPE_MISMATCH']);
});
test('copied file hash mismatch and reparse ancestors are refused',()=>{
 const fixture=mkdtempSync(join(directory,'unit-cleanup-'));
 try{
  writeFileSync(join(fixture,'fixed.bin'),Buffer.from([1,2,3]));
  mkdirSync(join(fixture,'target'));symlinkSync(join(fixture,'target'),join(fixture,'link'),'junction');
  const quote=p=>p.replaceAll("'","''");
  const result=run(`$codes=@();try{Assert-LegacyFile '${quote(join(fixture,'fixed.bin'))}' 3 ('0'*64);$codes+='accepted'}catch{$codes+=$_.Exception.Message}\ntry{Assert-LegacyPlain '${quote(join(fixture,'link','child'))}';$codes+='accepted'}catch{$codes+=$_.Exception.Message}\nConvertTo-Json -InputObject $codes -Compress`);
  assert.deepEqual(result,['HASH_MISMATCH','PATH_REPARSE']);
 }finally{rmSync(join(fixture,'link'),{force:true});rmSync(fixture,{recursive:true,force:true});}
});
test('cleanup wrapper uses UTF8 and never kills, creates profiles, or changes runtime ACL',()=>{
 const ps=readFileSync(script,'utf8'),cmd=readFileSync(join(directory,'cleanup-existing.cmd'),'utf8');
 assert.match(cmd,/-Raw -Encoding UTF8/);
 assert.doesNotMatch(ps+cmd,/Stop-Process|taskkill|TerminateProcess|CreateAppContainerProfile|Set-Acl|SetAccessControl|AclRestored\s*=\s*\$true/i);
 assert.match(ps,/DeleteAppContainerProfile/);assert.match(ps,/GetAppContainerFolderPath/);
});
