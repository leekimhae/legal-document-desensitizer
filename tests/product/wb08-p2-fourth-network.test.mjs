import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const source=path.resolve('tools/wb08/p2-fourth/network.mjs');
const canonical=path.resolve('tools/wb08/p2-readiness/diagnose.ps1');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{badProof=false,realParser=false}={}){
 assert.ok(fs.existsSync(source),'P2_FOURTH_NETWORK_NOT_IMPLEMENTED');
 const api=await import(pathToFileURL(source));const base=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-fourth-network-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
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
    guestFiles.set(api.guestRoot+'\\network-result.json',Buffer.from(JSON.stringify({run:api.run,status:'P2_FOURTH_OFFLINE_CONTEXT_PASS',productStarts:0,uiaSamples:0,networkChanged:false,context:{identity:'DESKTOP-NTBK127\\小李',session:1,elevated:false,psVersion:'5.1.fixture',apartment:'STA',effectivePolicy:'Restricted',processPolicy:null,scopes:['MachinePolicy','UserPolicy','Process','CurrentUser','LocalMachine'].map(scope=>({scope,policy:'Undefined'}))},network:[{name:'Ethernet0',status:'Disconnected'}],candidateProcesses:[],diagnosticGuestRootExists:false,outputRootExists:false,error:null})));
   }else if(label==='cleanup'){
    const xml=Buffer.from('<Task>fixture exact fourth network task</Task>');guestFiles.set(api.guestRoot+'\\task.xml',xml);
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
test('prepare is inert toward broker, copies frozen context and generates only new04 offline checks',async t=>{
 const f=await fixture(t);const result=f.tool.prepare();assert.equal(result.status,'HOST_PREPARED_ONLY');assert.equal(f.calls.length,0);
 assert.equal(f.api.run,'p2-readiness-diag-20261117-04');assert.equal(f.api.task,'WB08-P2-FOURTH-NETWORK-20261117-04');assert.match(f.api.hostRoot,/p2-fourth-20261117[\\/]network-prerequisite$/u);
 assert.deepEqual(fs.readFileSync(path.join(f.root,'context-source.ps1')),fs.readFileSync(canonical));
 const probe=fs.readFileSync(path.join(f.root,'probe.ps1'),'utf8');
 assert.match(probe,/Get-P2Context;Assert-P2OrdinaryContext/u);assert.match(probe,/Get-NetAdapter -ErrorAction Stop/u);assert.match(probe,/Ethernet0/u);assert.match(probe,/Disconnected/u);assert.match(probe,/p2-readiness-diag-20261117-04/u);assert.match(probe,/WB08只读诊断-P2-20261117-04/u);
 assert.doesNotMatch(probe,/Start-Process|Start-P2|Set-NetAdapter|Enable-NetAdapter|Disable-NetAdapter|Bypass|20261117-03/u);
 const m=JSON.parse(fs.readFileSync(path.join(f.root,'manifest.json'),'utf8'));assert.equal(m.files.length,2);assert.equal(m.run,f.api.run);
 for(const pin of m.files){const b=fs.readFileSync(path.join(f.root,pin.name));assert.equal(pin.sha256,sha(b));assert.equal(pin.bytes,b.length);}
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
test('run and exact XML cleanup keep ordinary account, limited task, immutable claims and no force',async t=>{
 const f=await fixture(t,{realParser:true});f.tool.prepare();assert.throws(()=>f.tool.run(),/P2_NETWORK_STAGE_REQUIRED/u);f.tool.audit();f.tool.stage();f.tool.run();
 const before=f.calls.length;assert.throws(()=>f.tool.run(),/EEXIST|P2_NETWORK_DISPATCH_CLAIM/u);assert.equal(f.calls.length,before);
 const start=f.calls.find(c=>c.label==='start'),code=Buffer.from(start.payload.arguments.at(-1),'base64').toString('utf16le');
 assert.match(code,/WB08-P2-FOURTH-NETWORK-20261117-04/u);assert.match(code,/-RunLevel Limited/u);assert.match(code,/-LogonType Interactive/u);assert.match(code,/DESKTOP-NTBK127\\小李/u);assert.match(code,/-STA -WindowStyle Hidden/u);assert.doesNotMatch(code,/Bypass|Start-Process/u);
 const result=f.tool.fetch();assert.equal(result.status,'P2_FOURTH_OFFLINE_CONTEXT_PASS');assert.deepEqual(result.network,[{name:'Ethernet0',status:'Disconnected'}]);assert.deepEqual(result.candidateProcesses,[]);
 const cleaned=f.tool.cleanup();assert.equal(cleaned.status,'NETWORK_TASK_REMOVED');assert.equal(cleaned.remaining,false);
 const cleanup=fs.readFileSync(path.join(f.root,'cleanup.ps1'),'utf8');assert.match(cleanup,/Export-ScheduledTask/u);assert.match(cleanup,/Unregister-ScheduledTask -TaskName \$n -Confirm:\$false/u);assert.match(cleanup,/CreateNew/u);assert.match(cleanup,/LastTaskResult-ne0/u);assert.match(cleanup,/argument|Arguments/u);assert.doesNotMatch(cleanup,/-Force\b|Stop-Process|Stop-ScheduledTask|Bypass/u);
});
test('default module API cannot contact a broker during local preparation or audit',async t=>{
 assert.ok(fs.existsSync(source),'P2_FOURTH_NETWORK_NOT_IMPLEMENTED');const api=await import(pathToFileURL(source));const base=fs.mkdtempSync(path.join(os.tmpdir(),'wb08-fourth-offline-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const local=api.createNetworkPrecheck({hostRoot:path.join(base,'network'),canonicalSource:canonical,parsePowerShell:()=>({version:'5.1.fixture',errors:0,ids:[]})});local.prepare();local.audit();assert.throws(()=>local.stage(),/P2_NETWORK_BROKER_DISABLED/u);
});
