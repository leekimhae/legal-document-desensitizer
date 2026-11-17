import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-fifth/network.mjs');
const canonical=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{badProof=false,realParser=false}={}){
 assert.ok(fs.existsSync(source),'P2_FIFTH_NETWORK_NOT_IMPLEMENTED');
 const api=await import(pathToFileURL(source));const base=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-fifth-network-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const root=path.join(base,'own-network-root'),session=path.join(base,'mock-session');fs.mkdirSync(path.join(session,'outbox'),{recursive:true});fs.mkdirSync(path.join(session,'inbox'));
 const calls=[],parses=[],guestFiles=new Map();
 function broker(action,payload,label){
  calls.push({action,payload,label});
  if(action==='run-guest'){
   const code=Buffer.from(payload.arguments.at(-1),'base64').toString('utf16le');
   if(label==='create-root'){
    const nonce=code.match(/nonce='([^']+)'/u)?.[1];assert.ok(nonce,'root proof nonce embedded');
    guestFiles.set(api.guestRoot+'\\remote-root-proof.json',Buffer.from(JSON.stringify({run:api.run,root:api.guestRoot,nonce:badProof?'wrong':nonce,productStarts:0,uiaSamples:0})));
   }else if(label==='start'){
    guestFiles.set(api.guestRoot+'\\network-result.json',Buffer.from(JSON.stringify({run:api.run,status:'P2_FIFTH_OFFLINE_CONTEXT_PASS',productStarts:0,uiaSamples:0,networkChanged:false,context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.fixture',apartment:'STA',effectivePolicy:'Restricted',processPolicy:null,scopes:['MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'].map(scope=>({scope,policy:'Undefined'}))},network:[{name:'Ethernet0',status:'Disconnected'}],candidateProcesses:[],diagnosticGuestRootExists:false,outputRootExists:false,flatEvidenceFiles:api.flatEvidencePaths?.map(path=>({path,bytes:1,sha256:'a'.repeat(64)})),error:null})));
   }else if(label==='cleanup'){
    const xml=Buffer.from('<Task>fixture exact fifth network task</Task>');guestFiles.set(api.guestRoot+'\\task.xml',xml);
    guestFiles.set(api.guestRoot+'\\cleanup.json',Buffer.from(JSON.stringify({task:api.task,remaining:false,forceUsed:false,productStarts:0,uiaSamples:0,xmlSha256:sha(xml)})));
   }
  }else if(action==='stage-file')guestFiles.set(payload.guestPath,fs.readFileSync(payload.hostPath));
  else if(action==='fetch-file'){assert.ok(guestFiles.has(payload.guestPath),payload.guestPath);fs.writeFileSync(payload.hostPath,guestFiles.get(payload.guestPath),{flag:'wx'});}
  else assert.fail('unexpected broker action '+action);
  return {ok:true,data:{exitCode:0}};
 }
 const options={hostRoot:root,sessionRoot:session,canonicalSource:canonical,invokeBroker:broker};
 if(!realParser)options.parsePowerShell=(code,label)=>{parses.push({code,label});return {version:'5.1.fixture',errors:0,ids:[]};};
 return {api,tool:api.createNetworkPrecheck(options),root,session,calls,parses,guestFiles};
}
test('prepare is inert toward broker, copies frozen context and generates only new05 offline checks',async t=>{
 const f=await fixture(t);const result=f.tool.prepare();assert.equal(result.status,'HOST_PREPARED_ONLY');assert.equal(f.calls.length,0);
 assert.equal(f.api.run,'p2-readiness-diag-20261117-05');assert.equal(f.api.task,'WB08-P2-FIFTH-NETWORK-20261117-05');assert.match(f.api.hostRoot,/p2-fifth-20261117[\\/]network-prerequisite$/u);
 assert.deepEqual(fs.readFileSync(path.join(f.root,'context-source.ps1')),fs.readFileSync(canonical));
 const probe=fs.readFileSync(path.join(f.root,'probe.ps1'),'utf8');
 assert.match(probe,/Get-P2Context;Assert-P2OrdinaryContext/u);assert.match(probe,/Get-NetAdapter -ErrorAction Stop/u);assert.match(probe,/Ethernet0/u);assert.match(probe,/Disconnected/u);assert.match(probe,/p2-readiness-diag-20261117-05/u);assert.match(probe,/WB08只读诊断-P2-20261117-05/u);
 assert.doesNotMatch(probe,/Start-Process|Start-P2|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter|Bypass|20261117-03/u);
 const m=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));assert.equal(m.files.length,2);assert.equal(m.run,f.api.run);
 for(const pin of m.files){const b=fs.readFileSync(path.join(f.root,pin.name));assert.equal(pin.sha256,sha(b));assert.equal(pin.bytes,b.length);}
});
test('network first-read pins exactly ten owned flat files and stops on a missing third file',async t=>{
 const f=await fixture(t);f.tool.prepare();const probe=fs.readFileSync(path.join(f.root,'probe.ps1'),'utf8');assert.equal(f.api.flatEvidencePaths?.length,10);assert.match(probe,/'Get-P2FilePin'/u);assert.match(probe,/'Get-P2Sha'/u);assert.ok(probe.indexOf('$r.flatEvidenceFiles=@(')<probe.indexOf("$r.status='P2_FIFTH_OFFLINE_CONTEXT_PASS'"));
 const code=`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseInput([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())),[ref]$tokens,[ref]$errors);$function=@($ast.FindAll({param($n)$n-is[Management.Automation.Language.FunctionDefinitionAst]-and$n.Name-ceq'Get-P2FifthFlatEvidencePins'},$true));if($function.Count-ne1){throw 'FLAT_NETWORK_HELPER_MISSING'};. ([scriptblock]::Create($function[0].Extent.Text));$script:reads=0;function Get-P2FilePin($Path){$script:reads++;if($script:reads-eq3){throw [IO.FileNotFoundException]::new('fixture')};[pscustomobject]@{path=$Path;bytes=1;sha256=('a'*64)}};$failed=$false;try{$null=Get-P2FifthFlatEvidencePins}catch{$failed=$true};@{failed=$failed;reads=$script:reads}|ConvertTo-Json`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{input:Buffer.from(probe).toString('base64'),encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(result.status,0,result.stderr+result.stdout);assert.deepEqual(JSON.parse(result.stdout.replace(/^\uFEFF/u,'')),{failed:true,reads:3});assert.equal(f.calls.length,0);
});
test('prepare refuses an existing root and never overwrites prepared files',async t=>{
 const f=await fixture(t);f.tool.prepare();const before=fs.readFileSync(path.join(f.root,'probe.ps1'));assert.throws(()=>f.tool.prepare(),/P2_NETWORK_ROOT_COLLISION/u);assert.deepEqual(fs.readFileSync(path.join(f.root,'probe.ps1')),before);assert.equal(f.calls.length,0);
});
test('audit validates two source pins and full bootstrap using local PS5.1 without VM calls',async t=>{
 const f=await fixture(t,{realParser:true});f.tool.prepare();const r=f.tool.audit();assert.equal(r.status,'NETWORK_HOST_AUDIT_PASS');assert.equal(r.fullPs51Parses,3);assert.equal(f.calls.length,0);
 const parserFiles=fs.readdirSync(f.root).filter(n=>n.startsWith('parser-'));assert.equal(parserFiles.length,3);
 for(const name of parserFiles){const p=JSON.parse(fs.readFileSync(path.join(f.root,name),'utf8'));assert.match(p.version,/^5\.1\./u);assert.equal(p.errors,0);}
});
test('source pin mutation blocks audit and stage before any remote action',async t=>{
 const f=await fixture(t);f.tool.prepare();fs.appendFileSync(path.join(f.root,'probe.ps1'),'# drift');assert.throws(()=>f.tool.audit(),/P2_NETWORK_HOST_PIN/u);assert.throws(()=>f.tool.stage(),/P2_NETWORK_HOST_PIN/u);assert.equal(f.calls.length,0);
});
test('stage binds create-new nonce proof then stages exactly three pinned files and cannot repeat',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.audit();const r=f.tool.stage();assert.equal(r.files,3);assert.equal(f.calls.filter(c=>c.action==='stage-file').length,3);
 const proof=JSON.parse(fs.readFileSync(path.join(f.root,'remote-root-proof.json'),'utf8')),claim=JSON.parse(fs.readFileSync(path.join(f.root,'stage.claim.json'),'utf8'));assert.equal(proof.nonce,claim.nonce);assert.equal(proof.root,f.api.guestRoot);
 const before=f.calls.length;assert.throws(()=>f.tool.stage(),/EEXIST|P2_NETWORK_STAGE_CLAIM/u);assert.equal(f.calls.length,before);
 for(const call of f.calls.filter(c=>c.action==='run-guest'))assert.deepEqual(call.payload.arguments.slice(0,3),['-NoProfile','-NonInteractive','-EncodedCommand']);
});
test('mismatched guest nonce fails before any tools are staged',async t=>{
 const f=await fixture(t,{badProof:true});f.tool.prepare();assert.throws(()=>f.tool.stage(),/P2_NETWORK_ROOT_PROOF/u);assert.equal(f.calls.filter(c=>c.action==='stage-file').length,0);
});
test('a reported network PASS without all ten fixed flat pins cannot supply05 config',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();f.tool.run();const key=f.api.guestRoot+'\\network-result.json';const result=JSON.parse(f.guestFiles.get(key).toString('utf8'));result.flatEvidenceFiles.pop();f.guestFiles.set(key,Buffer.from(JSON.stringify(result)));assert.throws(()=>f.tool.fetch(),/P2_FLAT_EVIDENCE_SCHEMA/u);
});
test('run and exact XML cleanup keep ordinary account, limited task, immutable claims and no force',async t=>{
 const f=await fixture(t,{realParser:true});f.tool.prepare();assert.throws(()=>f.tool.run(),/P2_NETWORK_STAGE_REQUIRED/u);f.tool.audit();f.tool.stage();f.tool.run();
 const before=f.calls.length;assert.throws(()=>f.tool.run(),/EEXIST|P2_NETWORK_DISPATCH_CLAIM/u);assert.equal(f.calls.length,before);
 const start=f.calls.find(c=>c.label==='start'),code=Buffer.from(start.payload.arguments.at(-1),'base64').toString('utf16le');
 assert.match(code,/WB08-P2-FIFTH-NETWORK-20261117-05/u);assert.match(code,/-RunLevel Limited/u);assert.match(code,/-LogonType Interactive/u);assert.match(code,/DESKTOP-NTBK127\\小李/u);assert.match(code,/-STA -WindowStyle Hidden/u);assert.doesNotMatch(code,/Bypass|Start-Process/u);
 const result=f.tool.fetch();assert.equal(result.status,'P2_FIFTH_OFFLINE_CONTEXT_PASS');assert.deepEqual(result.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.deepEqual(result.candidateProcesses,[]);
 const cleaned=f.tool.cleanup();assert.equal(cleaned.status,'NETWORK_TASK_REMOVED');assert.equal(cleaned.remaining,false);
 const cleanup=fs.readFileSync(path.join(f.root,'cleanup.ps1'),'utf8');assert.match(cleanup,/Export-ScheduledTask/u);assert.match(cleanup,/Unregister-ScheduledTask -TaskName \$n -TaskPath '\\' -Confirm:\$false -ErrorAction Stop/u);assert.match(cleanup,/CreateNew/u);assert.match(cleanup,/LastTaskResult-ne0/u);assert.match(cleanup,/argument|Arguments/u);assert.doesNotMatch(cleanup,/-Force\b|Stop-Process|Stop-ScheduledTask|Bypass/u);
});
test('default module API cannot contact a broker during local preparation or audit',async t=>{
 assert.ok(fs.existsSync(source),'P2_FIFTH_NETWORK_NOT_IMPLEMENTED');const api=await import(pathToFileURL(source));const base=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-fifth-offline-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const local=api.createNetworkPrecheck({hostRoot:path.join(base,'network'),canonicalSource:canonical,parsePowerShell:()=>({version:'5.1.fixture',errors:0,ids:[]})});local.prepare();local.audit();assert.throws(()=>local.stage(),/P2_NETWORK_BROKER_DISABLED/u);
});
