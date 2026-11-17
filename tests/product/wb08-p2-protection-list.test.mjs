import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {protectedRoots,taskCommand} from '../../tools/wb08/p2-fourth/prepare.mjs';

const frozen=JSON.parse(fs.readFileSync('artifacts/WB-08/p2-fourth-20261117/p2-readiness-diag-20261117-04/tools/config.json','utf8'));
const removed=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-01`;
const expected=frozen.protection.additionalRoots.filter(root=>root!==removed);
function corrected(){const config=structuredClone(frozen);config.protection.additionalRoots=[...expected];return config;}
const command=config=>taskCommand(config,'a'.repeat(64),'b'.repeat(64));
const mutations=[
 {name:'restore never-created output',roots:frozen.protection.additionalRoots},
 ...expected.map((root,index)=>({name:'remove remaining root '+index,roots:expected.filter((_,i)=>i!==index)})),
 ...expected.slice(1).map((root,index)=>{const roots=[...expected];[roots[index],roots[index+1]]=[roots[index+1],roots[index]];return {name:'reorder remaining root '+index,roots};}),
 {name:'replace a remaining root',roots:expected.map((root,index)=>index===0?removed:root)},
];

test('canonical protection list removes only the never-created P2-01 output and retains all other 864 rows',()=>{
 assert.equal(frozen.protection.additionalRoots.filter(root=>root===removed).length,1);
 assert.equal(frozen.protection.additionalRoots.indexOf(removed),9);
 assert.deepEqual([...protectedRoots],expected);
 const config=corrected();
 for(const key of ['directories','files'])assert.deepEqual(config.protection[key],frozen.protection[key]);
 assert.deepEqual(config.installPins,frozen.installPins);
 const rows=c=>[...c.protection.directories,...c.protection.files,...c.installPins,...c.protection.additionalRoots];
 const before=rows(frozen),after=rows(config);
 assert.equal(before.length,865);assert.equal(before[862],removed);
 assert.deepEqual(after,before.filter((_,index)=>index!==862));assert.equal(after.length,864);
 const paths=after.map(row=>typeof row==='string'?row:row.path);
 assert.equal(new Set(paths).size,859);assert.equal(paths.length-new Set(paths).size,5);
 assert.ok(expected.includes(String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-01`));
});

test('host preflight accepts the exact corrected list using only pure command generation',()=>{
 assert.doesNotThrow(()=>command(corrected()));
});

test('host preflight rejects restoring the excluded root or changing any remaining root or its order',()=>{
 for(const mutation of mutations){const config=corrected();config.protection.additionalRoots=[...mutation.roots];assert.throws(()=>command(config),/P2_SCOPE/u,mutation.name);}
});

function guest(){
 const configs=[{name:'corrected',config:corrected()},...mutations.map(m=>{const config=corrected();config.protection.additionalRoots=[...m.roots];return {name:m.name,config};})];
 const payload=Buffer.from(JSON.stringify(configs),'utf8').toString('base64');
 const source=path.resolve('tools/wb08/p2-fourth/diagnose.ps1').replaceAll("'","''");
 // Parse the full script but load only three guard functions. No guest script entry point or filesystem probe runs.
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText('${source}',[Text.UTF8Encoding]::new($false,$true)),[ref]$t,[ref]$e);if($e.Count){throw 'PARSE_FAILED'};foreach($d in @($a.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-in@('Get-P2FourthAdditionalRoots','Get-P2FourthRecorderConfig','Assert-P2Config')},$true))){. ([scriptblock]::Create($d.Extent.Text))};function Assert-P2Plain($p){$script:probeCalls++;[pscustomobject]@{PSIsContainer=$true}};function Test-Path{param($LiteralPath)$script:probeCalls++;$false};$configs=([Text.UTF8Encoding]::new($false,$true)).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))|ConvertFrom-Json;$results=@(foreach($row in $configs){$script:probeCalls=0;$errorCode=$null;try{Assert-P2Config $row.config $row.config.guestRoot}catch{$errorCode=$_.Exception.Message};[ordered]@{name=$row.name;error=$errorCode;fakeProbeCalls=$script:probeCalls}});[ordered]@{version=$PSVersionTable.PSVersion.ToString();roots=@(Get-P2FourthAdditionalRoots);cases=$results}|ConvertTo-Json -Depth 6`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{input:payload,encoding:'utf8',windowsHide:true,timeout:25000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 return JSON.parse(result.stdout.replace(/^\uFEFF/u,''));
}

test('PS5.1 guard accepts only the exact eleven-root list with filesystem dependencies replaced by fakes',()=>{
 const report=guest();assert.match(report.version,/^5\.1\./u);assert.deepEqual(report.roots,expected);
 assert.deepEqual(report.cases[0],{name:'corrected',error:null,fakeProbeCalls:2});
 for(const row of report.cases.slice(1)){assert.equal(row.error,'P2_PROTECTION_CONFIG_REQUIRED',row.name);assert.equal(row.fakeProbeCalls,0,row.name);}
});
