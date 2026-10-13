import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const directory=fileURLToPath(new URL('.',import.meta.url));
function run(body){
 const source=`$ErrorActionPreference='Stop'; . ([scriptblock]::Create([IO.File]::ReadAllText('${join(directory,'runner.ps1').replaceAll("'","''")}',[Text.Encoding]::UTF8))) -DefinitionsOnly; ${body}`;
 const result=spawnSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,'partial projection must execute');
 assert.doesNotMatch(result.stdout,/PRIVATE_MESSAGE|PRIVATE_STDERR|PRIVATE_TARGET/);
 return JSON.parse(result.stdout.trim());
}
const sample=`$r=[pscustomobject]@{OperationStage=8;CleanupStage=4;SelfCheckAttempted=$true;SelfCheckReturned=$true;DenyProbeAttempted=$true;DenyProbeReturned=$true;SelfCheckExitCode=0;DenyProbeExitCode=13;SelfCheckStderr='PRIVATE_STDERR';DenyProbeStderr='';DenyProbeDenied=$true;CapabilitiesGranted=0;AclRestored=$false;ProfileDeleted=$true}`;
test('failed cleanup preserves returned probe exits and fixed cleanup booleans without raw stderr',()=>{
 const result=run(`${sample}; Convert-Wb08Partial $r | ConvertTo-Json -Depth 6 -Compress`);
 assert.equal(result.selfCheckExitCode,0);assert.equal(result.denyProbeExitCode,13);
 assert.equal(result.selfCheckStderrCharacters,14);assert.equal(result.aclRestored,false);assert.equal(result.profileDeleted,true);
 assert.equal(result.cleanupStage,4);assert.equal(result.capabilitiesGranted,0);
 assert.equal(Object.keys(result).length,14);
});
test('not-returned children retain nullable exits and reject impossible or out-of-range metadata',()=>{
 const result=run(`${sample}; $r.SelfCheckReturned=$false;$r.DenyProbeReturned=$false;$r.DenyProbeAttempted=$false;$r.DenyProbeDenied=$false;$p=Convert-Wb08Partial $r;$codes=@();foreach($mode in @('stage','returned')){if($mode-eq'stage'){$r.OperationStage=99}else{$r.OperationStage=0;$r.SelfCheckAttempted=$false;$r.SelfCheckReturned=$true};try{$null=Convert-Wb08Partial $r;$codes+='accepted'}catch{$codes+=$_.Exception.Message}};[ordered]@{p=$p;codes=$codes}|ConvertTo-Json -Depth 6 -Compress`);
 for(const key of ['selfCheckExitCode','selfCheckStderrCharacters','denyProbeExitCode','denyProbeStderrCharacters'])assert.equal(result.p[key],null);
 assert.deepEqual(result.codes,['PARTIAL_METADATA_INVALID','PARTIAL_METADATA_INVALID']);
});
test('catch extracts typed bounded partial Data and separately projects a masked Win32 failure',()=>{
 const result=run(`Add-Type -TypeDefinition 'namespace T011 { [System.Serializable] public class SmokeResult { public string ProfileName; public int OperationStage; public int CleanupStage; public bool SelfCheckAttempted,SelfCheckReturned,DenyProbeAttempted,DenyProbeReturned; public int SelfCheckExitCode,DenyProbeExitCode,CapabilitiesGranted; public string SelfCheckJson,SelfCheckStderr,DenyProbeStderr; public bool DenyProbeDenied,AclRestored,ProfileDeleted; } }';
 $r=[T011.SmokeResult]::new();$r.ProfileName='T011-known';$r.OperationStage=8;$r.CleanupStage=4;$r.SelfCheckAttempted=$true;$r.SelfCheckReturned=$true;$r.DenyProbeAttempted=$true;$r.DenyProbeReturned=$true;$r.DenyProbeExitCode=13;$r.DenyProbeDenied=$true;$r.ProfileDeleted=$true;$r.SelfCheckStderr='';$r.DenyProbeStderr='';$r.SelfCheckJson='{"schemaVersion":1,"purpose":"WB08Bootstrap","ok":true,"phase":14,"error":"none","errno":null,"winerror":null}';
 $native=[ComponentModel.Win32Exception]::new(5,'PRIVATE_MESSAGE');$final=[InvalidOperationException]::new('PRIVATE_MESSAGE');$final.Data['WB08BootstrapResult']=$r;$final.Data['WB08BootstrapOperationFailure']=$native;$record=[Management.Automation.ErrorRecord]::new($final,'other',[Management.Automation.ErrorCategory]::InvalidOperation,'PRIVATE_TARGET');
 $found=Get-Wb08Partial $record 'T011-known';$wrong=Get-Wb08Partial $record 'T011-other';$r.SelfCheckJson='PRIVATE_MESSAGE';$badPhase=Get-Wb08Partial $record 'T011-known';[ordered]@{found=$found;wrong=$wrong;badPhase=$badPhase}|ConvertTo-Json -Depth 10 -Compress`);
 assert.equal(result.found.phase.phase,14);assert.equal(result.found.partialHarness.aclRestored,false);
 assert.equal(result.found.operationFailureMetadata.exceptions[0].nativeErrorCode,5);
 assert.equal(result.found.metadataFailureCode,null);assert.equal(result.found.phaseFailureCode,null);
 assert.equal(result.wrong.metadataFailureCode,'PARTIAL_METADATA_INVALID');assert.equal(result.wrong.partialHarness,null);
 assert.equal(result.badPhase.phase,null);assert.equal(result.badPhase.phaseFailureCode,'PHASE_METADATA_INVALID');assert.equal(result.badPhase.partialHarness.aclRestored,false);
});
