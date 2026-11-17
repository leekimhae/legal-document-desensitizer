import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {taskCommand,verifyClosure} from '../../tools/wb08/p2-readiness/prepare.mjs';

const oldRun='p2-readiness-diag-20261117-01',run='p2-readiness-diag-20261117-02';
const evidence=path.resolve('artifacts/WB-08/p2-readiness-20261117');
const oldTools=path.join(evidence,oldRun,'tools'),tools=path.join(evidence,run,'tools');
const oldGuestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-01`;
const guestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261117-02`;
const oldOutput=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-01`;
const output=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-02`;
const oldRoots=[String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01`,String.raw`C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次`];
const required=['config.json','diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs'];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical={
 'diagnose.ps1':path.resolve('tools/wb08/p2-readiness/diagnose.ps1'),
 'readiness.ps1':path.resolve('tools/wb08/r4-round17/initial-readiness.ps1'),
 'driver.mjs':path.resolve('tools/wb08/p2-readiness/driver.mjs'),
 'prepare.mjs':path.resolve('tools/wb08/p2-readiness/prepare.mjs'),
 'transport.mjs':path.resolve('tools/wb08/r4-host/transport.mjs'),
};
const readOld=name=>fs.readFileSync(path.join(oldTools,name));
function readNew(name){
 const file=path.join(tools,name);
 assert.ok(fs.existsSync(file),'P2_RETRY_SNAPSHOT_NOT_PREPARED: '+file);
 const stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'plain snapshot file required: '+name);
 return fs.readFileSync(file);
}
const config=()=>JSON.parse(readNew('config.json').toString('utf8'));
const previousConfig=()=>JSON.parse(readOld('config.json').toString('utf8'));
const occurrences=(text,literal)=>text.split(literal).length-1;
const q=value=>"'"+value.replaceAll("'","''")+"'";

test('the historical retry keeps its frozen manifest bytes and the unchanged P1 source',()=>{
 const manifest=JSON.parse(fs.readFileSync(path.join(oldTools,'manifest.json'),'utf8'));
 for(const row of manifest.files){const bytes=readOld(row.name);assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);}
 assert.deepEqual(fs.readFileSync(canonical['readiness.ps1']),readOld('readiness.ps1'));
 assert.equal(sha(readOld('readiness.ps1')),'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
});

test('the derived diagnostic has exactly the nine approved literal substitutions and reverses byte for byte',()=>{
 const original=readOld('diagnose.ps1');
 const replacements=[[oldRun,run,6],[oldOutput,output,1],[oldRoots.join('|'),[...oldRoots,oldGuestRoot].join('|'),1],['additionalRoots=2','additionalRoots=3',1]];
 let expected=original.toString('utf8');
 for(const [before,after,count] of replacements){assert.equal(occurrences(expected,before),count,'source literal count: '+before);expected=expected.replaceAll(before,after);}
 const actual=readNew('diagnose.ps1');assert.deepEqual(actual,Buffer.from(expected,'utf8'),'no other script byte or behavior may change');
 let restored=actual.toString('utf8');
 for(const [before,after,count] of [...replacements].reverse()){assert.equal(occurrences(restored,after),count,'retry literal count: '+after);restored=restored.replaceAll(after,before);}
 assert.deepEqual(Buffer.from(restored,'utf8'),original);
});

test('the new config uses fresh run and output identities with the original one-start one-sample budget',()=>{
 const actual=config(),previous=previousConfig();
 assert.equal(actual.run,run);assert.equal(actual.guestRoot,guestRoot);assert.equal(actual.outputRoot,output);
 assert.notEqual(actual.run,previous.run);assert.notEqual(actual.guestRoot,previous.guestRoot);assert.notEqual(actual.outputRoot,previous.outputRoot);
 assert.deepEqual(actual.budget,{maxStarts:1,maxSamples:1});assert.equal(actual.maxWaitSeconds,30);
 const expected=structuredClone(previous);expected.run=run;expected.guestRoot=guestRoot;expected.outputRoot=output;expected.protection.additionalRoots=[...oldRoots,oldGuestRoot];
 assert.deepEqual(actual,expected,'only retry identity and the old-P2 protection reference may change');
});

test('all 197 old directory pins, 651 file pins and five installation pins remain bound with three protected roots',()=>{
 const actual=config(),previous=previousConfig();
 assert.equal(actual.protection.directories.length,197);assert.equal(actual.protection.files.length,651);assert.equal(actual.installPins.length,5);
 assert.deepEqual(actual.protection.directories,previous.protection.directories);assert.deepEqual(actual.protection.files,previous.protection.files);assert.deepEqual(actual.installPins,previous.installPins);
 assert.deepEqual(previous.protection.additionalRoots,oldRoots);assert.deepEqual(actual.protection.additionalRoots,[...oldRoots,oldGuestRoot]);
 assert.equal(new Set(actual.protection.additionalRoots).size,3);assert.ok(!actual.protection.additionalRoots.includes(guestRoot));
});

test('the retry copies P1 readiness and all unchanged host helpers byte for byte',()=>{
 for(const name of ['readiness.ps1','driver.mjs','prepare.mjs','transport.mjs'])assert.deepEqual(readNew(name),readOld(name),name+' bytes must not change');
});

test('the fresh manifest pins exactly the six new snapshot files and cannot reuse the old manifest',()=>{
 const manifestBytes=readNew('manifest.json'),manifest=JSON.parse(manifestBytes.toString('utf8'));
 assert.equal(manifest.schemaVersion,1);assert.equal(manifest.kind,'WB08_P2_TOOL_MANIFEST');assert.equal(manifest.run,run);
 assert.deepEqual(fs.readdirSync(tools).sort(),[...required,'manifest.json'].sort());
 assert.equal(manifest.files.length,6);assert.deepEqual(manifest.files.map(row=>row.name).sort(),[...required].sort());
 for(const row of manifest.files){const bytes=readNew(row.name);assert.equal(row.bytes,bytes.length);assert.equal(row.sha256,sha(bytes));}
 assert.notEqual(sha(manifestBytes),sha(readOld('manifest.json')));
 const report=verifyClosure(tools);assert.equal(report.run,run);assert.equal(report.vmActions,0);assert.equal(report.files,6);
});

test('the ordinary task bootstrap binds the new guest root and pins instead of reusing the old task identity',()=>{
 const actual=config(),manifestBytes=readNew('manifest.json'),manifest=JSON.parse(manifestBytes.toString('utf8'));
 const task=taskCommand(actual,sha(manifestBytes),manifest.files.find(row=>row.name==='diagnose.ps1').sha256);
 assert.equal(task.taskName,'WB08-'+run.toUpperCase());assert.ok(task.bootstrap.includes(q(guestRoot)));assert.ok(!task.bootstrap.includes(q(oldGuestRoot)));
 assert.ok(task.bootstrap.includes(q(sha(manifestBytes))));assert.ok(task.script.includes(q(task.taskName)));assert.ok(!task.script.includes(q('WB08-'+oldRun.toUpperCase())));
 assert.match(task.script,/-LogonType Interactive -RunLevel Limited/u);assert.doesNotMatch(task.script+' '+task.bootstrap,/Bypass|Stop-Process|\.Kill\(/iu);
});

test('PS5.1 parses the full retry diagnostic and P1 text without executing either script',()=>{
 for(const name of ['diagnose.ps1','readiness.ps1'])readNew(name);
 const files=['diagnose.ps1','readiness.ps1'].map(name=>q(path.join(tools,name))).join(',');
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=@(foreach($file in @(${files})){$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText($file,[Text.Encoding]::UTF8),[ref]$tokens,[ref]$errors);[ordered]@{name=[IO.Path]::GetFileName($file);errors=@($errors).Count;errorIds=@($errors|ForEach-Object{$_.ErrorId})}});[ordered]@{version=$PSVersionTable.PSVersion.ToString();rows=$rows}|ConvertTo-Json -Depth 5`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 const report=JSON.parse(result.stdout.replace(/^\uFEFF/u,''));assert.match(report.version,/^5\.1\./u);
 assert.deepEqual(report.rows.map(row=>({name:row.name,errors:row.errors,errorIds:row.errorIds})),[{name:'diagnose.ps1',errors:0,errorIds:[]},{name:'readiness.ps1',errors:0,errorIds:[]}]);
});

test('network readback predicates accept Disconnected and identify Up without parameter binding errors',()=>{
 const file=path.join(evidence,'p2-retry-network-precheck-20261117-02','readback-02','probe.ps1');
 assert.ok(fs.existsSync(file),'P2_NETWORK_READBACK_NOT_PREPARED');
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$t=$null;$e=$null;$a=[Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText(${q(file)},[Text.Encoding]::UTF8),[ref]$t,[ref]$e);if($e.Count){throw 'NETWORK_PARSE'};$where=@($a.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]-and$n.GetCommandName()-eq'Where-Object'},$true));if($where.Count-ne2){throw 'NETWORK_FILTER_COUNT'};$counts=@(foreach($status in @('Disconnected','Up')){$r=@{network=@([pscustomobject]@{name='Ethernet0';status=$status})};[ordered]@{status=$status;ethernet=@(& ([scriptblock]::Create($where[0].Parent.Extent.Text))).Count;notDisconnected=@(& ([scriptblock]::Create($where[1].Parent.Extent.Text))).Count}});$counts|ConvertTo-Json -Depth 4`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,result.stderr+result.stdout);
 assert.deepEqual(JSON.parse(result.stdout.replace(/^\uFEFF/u,'')),[{status:'Disconnected',ethernet:1,notDisconnected:0},{status:'Up',ethernet:1,notDisconnected:1}]);
});
