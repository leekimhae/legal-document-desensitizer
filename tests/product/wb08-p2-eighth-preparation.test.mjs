import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const directory=path.resolve('artifacts/WB-08/p2-eighth-20261118/local-tools');
const previous=path.resolve('artifacts/WB-08/p2-seventh-20261118/p2-readiness-diag-20261118-07/tools');
const run='p2-readiness-diag-20261118-08';
const archivedTools=path.resolve(directory,'..',run,'tools');
const guestRoot=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks\p2-readiness-diag-20261118-08`;
const outputRoot=String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261118-08`;
const newRoots=["C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\p2-readiness-diag-20261118-07","C:\\Users\\小李\\Desktop\\WB08只读诊断-P2-20261118-07","C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\p2-refresh-measurement-20261118-01","C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\p2-eighth-network-precheck-20261118-08"];
const defaults={pollMs:20,maxGapMs:100,maxCallMs:100,maxCaptureMs:1500,maxFrames:50,maxPins:32,maxRecords:200};
const sha=b=>createHash('sha256').update(b).digest('hex');
const q=s=>"'"+s.replaceAll("'","''")+"'";
async function api(){assert.ok(fs.existsSync(path.join(directory,'prepare.mjs')),'P2_EIGHTH_PREPARE_NOT_IMPLEMENTED');return import(pathToFileURL(path.join(directory,'prepare.mjs')));}
function fixture(t,m){
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-p2-eighth-preparation-'));
 t.after(()=>{const resolved=fs.realpathSync(temporary);assert.equal(path.dirname(resolved),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('wb08-p2-eighth-preparation-'));fs.rmSync(resolved,{recursive:true,force:true});});
 const config=JSON.parse(fs.readFileSync(path.join(previous,'config.json'),'utf8'));
 Object.assign(config,{run,guestRoot,outputRoot,recorder:{...defaults}});config.protection.additionalRoots=[...m.protectedRoots];
 const sources=m.required.filter(name=>name!=='config.json').map(name=>({name,source:['diagnose.ps1','prepare.mjs','driver.mjs','transport.mjs'].includes(name)?path.join(directory,name):path.join(archivedTools,name)}));
 return {temporary,root:path.join(temporary,'fixture-tools'),config,sources};
}
function ps(body,payload=null){
 const source=path.join(directory,'diagnose.ps1');assert.ok(fs.existsSync(source),'P2_EIGHTH_GUEST_NOT_IMPLEMENTED');
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false,$true);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$text=[IO.File]::ReadAllText(${q(source)},[Text.UTF8Encoding]::new($false,$true));$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput($text,[ref]$tokens,[ref]$errors);if($errors.Count){throw 'EIGHTH_PARSE_FAILED'};foreach($definition in @($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]},$true))){. ([scriptblock]::Create($definition.Extent.Text))};$inputText=[Console]::In.ReadToEnd();$payload=$(if($inputText){$inputText|ConvertFrom-Json}else{$null});${body}`;
 // Only AST parsing and explicitly invoked pure/Fake helpers run; the owning guest entry never runs.
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:payload===null?'':JSON.stringify(payload),encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.status,0,String(r.error??'')+r.stderr+r.stdout);return JSON.parse(r.stdout.replace(/^\uFEFF/u,''));
}

test('eighth binds fresh identities while retaining previous873 occurrences and ten separate flat pins',async()=>{
 const m=await api(),old=await import(pathToFileURL(path.resolve('artifacts/WB-08/p2-seventh-20261118/local-tools/prepare.mjs'))),network=await import(pathToFileURL(path.join(directory,'network.mjs')));
 assert.equal(m.run,run);assert.equal(m.guestRoot,guestRoot);assert.equal(m.outputRoot,outputRoot);assert.deepEqual(m.required,old.required);assert.equal(m.required.length,14);assert.deepEqual(m.recorderDefaults,defaults);
 assert.deepEqual(m.protectedRoots,[...old.protectedRoots,...newRoots]);assert.equal(m.protectedRoots.length,24);assert.equal(197+651+5+m.protectedRoots.length,877);assert.deepEqual(m.flatEvidencePaths,old.flatEvidencePaths);assert.equal(m.flatEvidencePaths.length,10);
 for(const excluded of ['01','04'])assert.equal(m.protectedRoots.includes(String.raw`C:\Users\小李\Desktop\WB08只读诊断-P2-20261117-`+excluded),false);
 assert.equal(network.run,run);assert.equal(network.task,'WB08-P2-EIGHTH-NETWORK-20261118-08');assert.equal(network.guestRoot,newRoots[3]);assert.match(network.hostRoot,/p2-eighth-20261118[\\/]network-prerequisite$/u);
});

test('eighth rejects old identity changed budgets missing roots and reordered roots before writing a closure',async t=>{
 const m=await api();
 for(const mutation of ['old-run','old-root','old-output','starts','samples',...Object.keys(defaults),'missing-root','root-order','flat-order','flat-extra-field','flat-bool-bytes','flat-bad-sha']){
  const f=fixture(t,m);
  if(mutation==='old-run')f.config.run='p2-readiness-diag-20261118-07';else if(mutation==='old-root')f.config.guestRoot=f.config.protection.additionalRoots[13];else if(mutation==='old-output')f.config.outputRoot=newRoots[1];else if(mutation==='starts')f.config.budget.maxStarts=2;else if(mutation==='samples')f.config.budget.maxSamples=2;else if(Object.hasOwn(defaults,mutation))f.config.recorder[mutation]++;else if(mutation==='missing-root')f.config.protection.additionalRoots.pop();else if(mutation==='root-order')[f.config.protection.additionalRoots[14],f.config.protection.additionalRoots[15]]=[f.config.protection.additionalRoots[15],f.config.protection.additionalRoots[14]];else if(mutation==='flat-order')f.config.protection.flatEvidenceFiles.reverse();else if(mutation==='flat-extra-field')f.config.protection.flatEvidenceFiles[0].private={value:'PRIVATE'};else if(mutation==='flat-bool-bytes')f.config.protection.flatEvidenceFiles[0].bytes=true;else f.config.protection.flatEvidenceFiles[0].sha256='INVALID';
  assert.throws(()=>m.writeDiagnostic(f),/P2_SCOPE|P2_FLAT_EVIDENCE/u,mutation);assert.equal(fs.existsSync(f.root),false,mutation);
 }
});

test('the fourteen-member fixture reproduces the archived eighth tools and retains original P1 bytes',async t=>{
 const m=await api(),f=fixture(t,m),report=m.writeDiagnostic(f);assert.equal(report.run,run);assert.equal(report.files,14);assert.equal(report.vmActions,0);
 const manifest=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));assert.equal(manifest.run,run);assert.equal(manifest.files.length,14);
 const archivedBytes=fs.readFileSync(path.join(archivedTools,'manifest.json'));
 assert.equal(sha(archivedBytes),'16bef82a9dae62b8f6d56bdda19e5ba999eeaa7c77a0ea55102cfeeac4f71c03');
 const archivedManifest=JSON.parse(archivedBytes);
 assert.deepEqual(manifest.files.filter(row=>row.name!=='config.json'),archivedManifest.files.filter(row=>row.name!=='config.json'));
 const old=JSON.parse(fs.readFileSync(path.join(previous,'manifest.json'),'utf8'));
 for(const name of ['provider.ps1','runner.ps1'])assert.equal(manifest.files.find(p=>p.name===name).sha256,old.files.find(p=>p.name===name).sha256,name);
 assert.equal(sha(fs.readFileSync(path.join(f.root,'readiness.ps1'))),'6f4bae0eac034a58f786144d6554eca23f121880f6855500ffba0ce2e4938850');
 const before=fs.readFileSync(path.join(f.root,'manifest.json'));assert.throws(()=>m.writeDiagnostic(f),/P2_ROOT_COLLISION/u);assert.deepEqual(fs.readFileSync(path.join(f.root,'manifest.json')),before);
});

test('eighth dispatch and cleanup text bind only the new task and parse without executing any entry',async t=>{
 const m=await api(),f=fixture(t,m),report=m.writeDiagnostic(f),manifest=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));
 const task=m.taskCommand(f.config,report.manifestSha256,manifest.files.find(x=>x.name==='diagnose.ps1').sha256);assert.equal(task.taskName,'WB08-'+run.toUpperCase());assert.ok(task.bootstrap.includes(q(guestRoot)));assert.ok(!task.bootstrap.includes(q(newRoots[0])));assert.match(task.argument,/^-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand /u);assert.doesNotMatch(task.script+' '+task.bootstrap,/Bypass|Stop-Process|\.Kill\(/iu);
 const rows=[{name:'guest',text:fs.readFileSync(path.join(directory,'diagnose.ps1'),'utf8')},{name:'bootstrap',text:task.bootstrap},{name:'register',text:task.script},{name:'cleanup',text:m.cleanupCommand(f.config,task)}];
 const r=ps(`$rows=@(foreach($row in $payload){$t=$null;$e=$null;$null=[Management.Automation.Language.Parser]::ParseInput($row.text,[ref]$t,[ref]$e);@{name=$row.name;errors=$e.Count}});@{version=$PSVersionTable.PSVersion.ToString();rows=$rows}|ConvertTo-Json -Depth 5`,rows);assert.match(r.version,/^5\.1\./u);assert.equal(r.rows.length,4);assert.ok(r.rows.every(row=>row.errors===0));
});

test('guest pure helpers match twenty-four roots fixed budgets and spend one original-entry attempt before Fake startup',async()=>{
 const m=await api();const r=ps(`$config=@{install='C:\\fixture';account='fixture\\user';session=1;recorder=@{pollMs=20;maxGapMs=100;maxCallMs=100;maxCaptureMs=1500;maxFrames=50;maxPins=32;maxRecords=200}};$budget=@{starts=[int]0;launchAttempted=$false};$script:seen=0;$start={param($i,$r)$script:seen=$budget.starts;throw 'FAKE_START_FAILURE'};$first=$false;$second=$false;try{$null=Start-P2EighthOriginalEntry 'C:\\fixture' $budget $start 'C:\\fixture-root'}catch{$first=$true};try{$null=Start-P2EighthOriginalEntry 'C:\\fixture' $budget $start 'C:\\fixture-root'}catch{$second=$true};$commands=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.CommandAst]},$true)|ForEach-Object{$_.GetCommandName()});$members=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.InvokeMemberExpressionAst]},$true)|ForEach-Object{$_.Member.Value});@{roots=@(Get-P2EighthAdditionalRoots);recorder=(Get-P2EighthRecorderConfig $config);starts=$budget.starts;attempted=$budget.launchAttempted;seen=$script:seen;first=$first;second=$second;original=($text-match"-ArgumentList '/d /c start-portable.cmd' -WindowStyle Hidden");startCommands=@($commands|Where-Object{$_-ceq'Start-Process'}).Count;samples=@($commands|Where-Object{$_-ceq'Read-R17InitialSample'}).Count;closes=@($members|Where-Object{$_-ceq'CloseMainWindow'}).Count;forbidden=@($commands|Where-Object{$_-match'^(Stop-Process|Wait-R17InitialReadiness|Register-CimIndicationEvent|Set-ExecutionPolicy)$'})}|ConvertTo-Json -Depth 8`);
 assert.deepEqual(r.roots,m.protectedRoots);for(const [key,value] of Object.entries(defaults))assert.equal(r.recorder[key],value);assert.equal(r.starts,1);assert.equal(r.seen,1);assert.equal(r.attempted,true);assert.equal(r.first,true);assert.equal(r.second,true);assert.equal(r.original,true);assert.equal(r.startCommands,1);assert.equal(r.samples,1);assert.equal(r.closes,1);assert.deepEqual(r.forbidden,[]);
});

test('caller metadata diagnostics are copied into the eighth owning result without messages or raw payload',()=>{
 const r=ps(`$failure=[pscustomobject]@{metadataSubstage='SOURCE_SCHEMA';reasonCode='FIELD_TYPE';fieldCode='SESSION';observedClrType='System.String';cachedSnapshotPid=[int]90;cachedSnapshotParentPid=[int]80;cachedSnapshotName='cmd.exe';cachedPinStartedUtc='2026-11-18T00:00:00.0000000Z';privatePayload='PRIVATE_PAYLOAD'};$script:messageReads=0;$failure|Add-Member ScriptProperty Message {$script:messageReads++;throw 'PRIVATE_MESSAGE'};$copied=Copy-P2EighthEntryMetadataFailure $failure;$hash=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.HashtableAst]-and@($n.KeyValuePairs|Where-Object{$_.Item1.Value-ceq'entryFailure'}).Count-eq1},$true)|Where-Object{@($_.KeyValuePairs|Where-Object{$_.Item1.Value-ceq'kind'-and$_.Item2.Extent.Text-match'WB08_P2_READINESS_DIAGNOSTIC_RESULT'}).Count-eq1});@{copy=$copied;messageReads=$script:messageReads;finalResultHasEntryFailure=($hash.Count-eq1);copiedBeforeGenericFailure=($text.IndexOf('$entryFailure=Copy-P2EighthEntryMetadataFailure $entry.failure')-lt$text.IndexOf('if($entry.failure-or$null-eq$script:P2Anchor)'))}|ConvertTo-Json -Depth 8`);
 assert.equal(r.copy.metadataSubstage,'SOURCE_SCHEMA');assert.equal(r.copy.reasonCode,'FIELD_TYPE');assert.equal(r.copy.fieldCode,'SESSION');assert.equal(r.copy.observedClrType,'System.String');assert.equal(r.copy.cachedSnapshotPid,90);assert.equal(r.messageReads,0);assert.equal(r.finalResultHasEntryFailure,true,JSON.stringify(r));assert.equal(r.copiedBeforeGenericFailure,true,JSON.stringify(r));assert.doesNotMatch(JSON.stringify(r),/PRIVATE|"Message"\s*:|commandLine|"Value"\s*:/iu);
});

test('eighth retains frozen seventh evidence and every unchanged module with the approved warmup sources unchanged and no observation module',async t=>{
 const m=await api(),f=fixture(t,m);m.writeDiagnostic(f);
 const old=JSON.parse(fs.readFileSync(path.join(previous,'manifest.json'),'utf8')),current=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));
 assert.equal(sha(fs.readFileSync(path.join(previous,'manifest.json'))),'bea999ac6488523ebf3e25befec4a8d8d2e831aa3f001b7ea80e9eb25d5bc652');
 const pins={'provider.ps1':'c926f90f71ae9549e1bf4396a3de455943109ae2caf29d041ab20e20445418f7','runner.ps1':'0bb5493c20660c88f5e9f40529d94e8ad571e6b888d894e708aa156b9bfc0573'};
 for(const [name,pin] of Object.entries(pins))assert.equal(current.files.find(row=>row.name===name).sha256,pin,name);
 for(const name of ['recorder.ps1','entry.ps1','native-entry.ps1','query-pin.cs','process-snapshot.cs','window-metadata.cs','readiness.ps1'])assert.equal(current.files.find(row=>row.name===name).sha256,old.files.find(row=>row.name===name).sha256,name);
 const config=JSON.parse(fs.readFileSync(path.join(f.root,'config.json'),'utf8')),before=JSON.parse(fs.readFileSync(path.join(previous,'config.json'),'utf8'));
 for(const key of ['directories','files','flatEvidenceFiles'])assert.deepEqual(config.protection[key],before.protection[key],key);
 assert.deepEqual(config.installPins,before.installPins);assert.deepEqual(config.protection.additionalRoots.slice(0,20),before.protection.additionalRoots);assert.equal(config.protection.flatEvidenceFiles.length,10);assert.equal(current.files.length,14);assert.equal(fs.readdirSync(f.root).length,15);assert.equal(m.required.includes('observation.ps1'),false);
 assert.equal(m.protectedRoots.includes(guestRoot),false);assert.equal(m.protectedRoots.includes(outputRoot),false);
});

test('eighth creation rejects missing native dependencies and duplicate reserved labels without creating a root',async t=>{
 const m=await api();
 for(const name of ['provider.ps1','runner.ps1','native-entry.ps1','window-metadata.cs']){
  const f=fixture(t,m);f.sources=f.sources.filter(row=>row.name!==name);assert.throws(()=>m.writeDiagnostic(f),/P2_CLOSURE_INCOMPLETE/u,name);assert.equal(fs.existsSync(f.root),false);
 }
 for(const name of ['DIAGNOSE.PS1','manifest.json']){
  const f=fixture(t,m);f.sources.push({...f.sources[0],name});assert.throws(()=>m.writeDiagnostic(f),/P2_LABEL_COLLISION/u,name);assert.equal(fs.existsSync(f.root),false);
 }
});

test('eighth audit rejects tampering stale manifests duplicate pins and extra files',async t=>{
 const m=await api();
 for(const kind of ['tamper','old-run','duplicate','invalid-pin','extra']){
  const f=fixture(t,m);m.writeDiagnostic(f);const manifest=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));
  if(kind==='tamper')fs.appendFileSync(path.join(f.root,'provider.ps1'),'\n# fixture changed\n');else if(kind==='extra')fs.writeFileSync(path.join(f.root,'extra.ps1'),'# fixture',{flag:'wx'});else {if(kind==='old-run')manifest.run='p2-readiness-diag-20261118-07';else if(kind==='duplicate')manifest.files[1]={...manifest.files[0]};else manifest.files[0].sha256='INVALID';fs.writeFileSync(path.join(f.root,'manifest.json'),JSON.stringify(manifest));}
  assert.throws(()=>m.verifyClosure(f.root),/TOOL_SHA_DIFFERS|P2_MANIFEST|P2_LABEL_COLLISION|P2_UNLISTED_TOOL/u,kind);
 }
});
