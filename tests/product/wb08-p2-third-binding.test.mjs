import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {cleanupCommand,taskCommand,verifyClosure} from '../../tools/wb08/p2-readiness/prepare.mjs';

const originalRun='p2-readiness-diag-20261117-01',previousRun='p2-readiness-diag-20261117-02',run='p2-readiness-diag-20261117-03';
const sourceCommit='aeddddbacb7fb0e4a8ff8f6e5bc19cf2d9de46ec';
const evidence=path.resolve('artifacts/WB-08/p2-readiness-20261117');
const previousTools=path.join(evidence,previousRun,'tools'),tools=path.join(evidence,run,'tools');
const frozenDiagnostic=path.join(evidence,'p2-third-network-precheck-20261117-03','context-source.ps1');
const guestBase=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
const originalGuestRoot=guestBase+'\\'+originalRun,previousGuestRoot=guestBase+'\\'+previousRun,guestRoot=guestBase+'\\'+run;
const originalOutput=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-01`;
const output=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-03`;
const originalRoots=[String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full17-20261116-01`,String.raw`C:\Users\小李\Desktop\WB08虚拟机输出-R4-20261113-第17次`];
const previousNetworkRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-retry-network-precheck-20261117-02`;
const protectedRoots=[...originalRoots,originalGuestRoot,previousGuestRoot,previousNetworkRoot];
const required=['config.json','diagnose.ps1','readiness.ps1','driver.mjs','prepare.mjs','transport.mjs'];
const canonical={
 'readiness.ps1':path.resolve('tools/wb08/r4-round17/initial-readiness.ps1'),
 'driver.mjs':'tools/wb08/p2-readiness/driver.mjs',
 'prepare.mjs':'tools/wb08/p2-readiness/prepare.mjs',
 'transport.mjs':'tools/wb08/r4-host/transport.mjs',
};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const q=value=>"'"+value.replaceAll("'","''")+"'";
const occurrences=(text,literal)=>text.split(literal).length-1;
const readPrevious=name=>fs.readFileSync(path.join(previousTools,name));
function readNew(name){
 const file=path.join(tools,name);
 assert.ok(fs.existsSync(file),'P2_THIRD_SNAPSHOT_NOT_PREPARED: '+file);
 assert.ok(fs.lstatSync(tools).isDirectory()&&!fs.lstatSync(tools).isSymbolicLink(),'plain tool root required');
 const stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'plain snapshot file required: '+name);
 return fs.readFileSync(file);
}
const config=()=>JSON.parse(readNew('config.json').toString('utf8'));
const previousConfig=()=>JSON.parse(readPrevious('config.json').toString('utf8'));

test('P1 still matches its frozen bytes and known source hash before the third diagnostic',()=>{
 const current=fs.readFileSync(canonical['readiness.ps1']);
 assert.deepEqual(current,readPrevious('readiness.ps1'));
 assert.equal(sha(current),'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
});

test('the historical third diagnostic derives from its frozen AED source with exactly nine reversible identity substitutions',()=>{
 const original=fs.readFileSync(frozenDiagnostic);
 assert.equal(sha(original),'715b04b04f2b713a4b0096d3a27d42698e761e51f36eaffad274f9502702ef1d');
 const replacements=[[originalRun,run,6],[originalOutput,output,1],[originalRoots.join('|'),protectedRoots.join('|'),1],['additionalRoots=2','additionalRoots=5',1]];
 let expected=original.toString('utf8');
 for(const [before,after,count] of replacements){assert.equal(occurrences(expected,before),count,'frozen source literal count: '+before);expected=expected.replaceAll(before,after);}
 const actual=readNew('diagnose.ps1');assert.deepEqual(actual,Buffer.from(expected,'utf8'),'no tool logic change may be hidden in the run binding');
 let restored=actual.toString('utf8');
 for(const [before,after,count] of [...replacements].reverse()){assert.equal(occurrences(restored,after),count,'third binding literal count: '+after);restored=restored.replaceAll(after,before);}
 assert.deepEqual(Buffer.from(restored,'utf8'),original);
});

test('the third config changes only fresh identities, source lineage and the additional protection reference',()=>{
 const actual=config(),previous=previousConfig();
 assert.equal(actual.run,run);assert.equal(actual.guestRoot,guestRoot);assert.equal(actual.outputRoot,output);assert.equal(actual.sourceCommit,sourceCommit);
 for(const other of [previousRun,originalRun]){assert.notEqual(actual.run,other);assert.notEqual(actual.guestRoot,guestBase+'\\'+other);}
 assert.deepEqual(actual.budget,{maxStarts:1,maxSamples:1});assert.equal(actual.maxWaitSeconds,30);
 const expected=structuredClone(previous);expected.run=run;expected.guestRoot=guestRoot;expected.outputRoot=output;expected.sourceCommit=sourceCommit;expected.protection.additionalRoots=protectedRoots;
 assert.deepEqual(actual,expected,'candidate identity and all unrelated diagnostic constraints stay fixed');
});

test('the third config retains 197 directory pins, 651 file pins and five installation pins with all five old roots protected',()=>{
 const actual=config(),previous=previousConfig();
 assert.equal(actual.protection.directories.length,197);assert.equal(actual.protection.files.length,651);assert.equal(actual.installPins.length,5);
 for(const key of ['directories','files'])assert.deepEqual(actual.protection[key],previous.protection[key]);
 assert.deepEqual(actual.installPins,previous.installPins);assert.deepEqual(actual.protection.additionalRoots,protectedRoots);
 assert.equal(new Set(actual.protection.additionalRoots).size,5);assert.ok(!actual.protection.additionalRoots.includes(guestRoot));
});

test('the third snapshot copies the unchanged P1 and the repaired host closure byte for byte',()=>{
 assert.deepEqual(readNew('readiness.ps1'),fs.readFileSync(canonical['readiness.ps1']));
 for(const name of ['driver.mjs','prepare.mjs','transport.mjs']){
  const approved=execFileSync('git',['show','54ece4bf:'+canonical[name]],{windowsHide:true});
  assert.deepEqual(readNew(name),approved,name+' must match its approved canonical bytes');
 }
});

test('the third manifest pins exactly its six files and cannot reuse either earlier manifest',()=>{
 const bytes=readNew('manifest.json'),manifest=JSON.parse(bytes.toString('utf8'));
 assert.equal(manifest.schemaVersion,1);assert.equal(manifest.kind,'WB08_P2_TOOL_MANIFEST');assert.equal(manifest.run,run);
 assert.deepEqual(fs.readdirSync(tools).sort(),[...required,'manifest.json'].sort());
 assert.equal(manifest.files.length,6);assert.deepEqual(manifest.files.map(row=>row.name).sort(),[...required].sort());
 for(const pin of manifest.files){const file=readNew(pin.name);assert.equal(pin.bytes,file.length);assert.equal(pin.sha256,sha(file));}
 for(const earlier of [originalRun,previousRun])assert.notEqual(sha(bytes),sha(fs.readFileSync(path.join(evidence,earlier,'tools/manifest.json'))));
 const report=verifyClosure(tools);assert.equal(report.run,run);assert.equal(report.files,6);assert.equal(report.vmActions,0);
});

test('the ordinary task and encoded bootstrap bind only the fresh third root and its manifest pins',()=>{
 const actual=config(),manifestBytes=readNew('manifest.json'),manifest=JSON.parse(manifestBytes.toString('utf8'));
 const task=taskCommand(actual,sha(manifestBytes),manifest.files.find(pin=>pin.name==='diagnose.ps1').sha256);
 assert.equal(task.taskName,'WB08-'+run.toUpperCase());assert.ok(task.bootstrap.includes(q(guestRoot)));
 for(const old of [originalGuestRoot,previousGuestRoot])assert.ok(!task.bootstrap.includes(q(old)));
 for(const pin of [sha(manifestBytes),manifest.files.find(row=>row.name==='diagnose.ps1').sha256])assert.ok(task.bootstrap.includes(q(pin)));
 assert.match(task.argument,/^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);
 assert.equal(Buffer.from(task.argument.split(' -EncodedCommand ')[1],'base64').toString('utf16le'),task.bootstrap);
 assert.match(task.script,/-UserId 'DESKTOP-NTBK127\\小李' -LogonType Interactive -RunLevel Limited/u);
 assert.ok(task.script.includes(q(task.taskName)));
 for(const old of [originalRun,previousRun])assert.ok(!task.script.includes(q('WB08-'+old.toUpperCase())));
 assert.doesNotMatch(task.script+' '+task.bootstrap,/Bypass|Stop-Process|\.Kill\(/iu);
});

test('PS5.1 strictly parses both full sources and the three dispatch texts without executing their entries',()=>{
 const actual=config(),manifestBytes=readNew('manifest.json'),manifest=JSON.parse(manifestBytes.toString('utf8'));
 const task=taskCommand(actual,sha(manifestBytes),manifest.files.find(row=>row.name==='diagnose.ps1').sha256);
 const sourceTexts=['diagnose.ps1','readiness.ps1'].map(name=>({name,text:new TextDecoder('utf-8',{fatal:true}).decode(readNew(name))}));
 const rows=[...sourceTexts,{name:'bootstrap-only',text:task.bootstrap},{name:'register-only',text:task.script},{name:'cleanup-only',text:cleanupCommand(actual,task)}];
 const script=`$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$rows=([Text.UTF8Encoding]::new($false,$true)).GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))|ConvertFrom-Json;$out=@(foreach($row in $rows){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$tokens,[ref]$errors);[ordered]@{name=$row.name;errors=@($errors).Count;errorIds=@($errors|ForEach-Object{$_.ErrorId})}});[ordered]@{version=$PSVersionTable.PSVersion.ToString();rows=$out}|ConvertTo-Json -Depth 5`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{input:Buffer.from(JSON.stringify(rows),'utf8').toString('base64'),encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(result.status,0,String(result.error??'')+result.stderr+result.stdout);
 const report=JSON.parse(result.stdout.replace(/^\uFEFF/u,''));assert.match(report.version,/^5\.1\./u);
 assert.deepEqual(report.rows,rows.map(({name})=>({name,errors:0,errorIds:[]})));
});
