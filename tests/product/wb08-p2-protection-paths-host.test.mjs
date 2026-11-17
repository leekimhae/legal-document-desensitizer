import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const source=path.resolve('tools/wb08/p2-fourth/protection-paths.mjs');
const frozen=path.resolve('artifacts/WB-08/p2-fourth-20261117/p2-readiness-diag-20261117-04/tools/config.json');
const sha=b=>createHash('sha256').update(b).digest('hex');
test('the real CLI rejects an invalid mode through the workspace path including a junction alias',()=>{
 const r=spawnSync(process.execPath,[source,'invalid-local-mode'],{encoding:'utf8',windowsHide:true,timeout:10000});
 assert.notEqual(r.status,0,'CLI silently ignored its mode because the workspace path differed from the resolved module URL');
 assert.match(r.stderr,/P2_PATH_MODE/u);
});
async function fixture(t,{badStage=false,badResultPin=false,realParser=false}={}){
 assert.ok(fs.existsSync(source),'P2_PROTECTION_PATH_HOST_NOT_IMPLEMENTED');
 const api=await import(pathToFileURL(source));const base=fs.realpathSync(os.tmpdir()),prefix='wb08-protection-test-'+randomUUID();
 const file=suffix=>path.join(base,prefix+'-'+suffix),collector=file('source-collector.ps1'),entry=file('source-entry.ps1');
 fs.writeFileSync(collector,'function Invoke-Fixture { param($Rows) $Rows }\n',{flag:'wx'});fs.writeFileSync(entry,'param([string]$Base,[string]$Prefix)\n$ErrorActionPreference="Stop"\n',{flag:'wx'});
 t.after(()=>{for(const name of fs.readdirSync(base).filter(n=>n.startsWith(prefix))){const target=path.resolve(base,name);assert.equal(path.dirname(target),base);assert.ok(fs.lstatSync(target).isFile());fs.unlinkSync(target);}});
 const calls=[],parses=[],guest=new Map();
 const guestFile=suffix=>api.guestBase+'\\'+api.id+'-'+suffix;
 function broker(action,payload,label){
  calls.push({action,payload,label});
  if(action==='stage-file')guest.set(payload.guestPath,fs.readFileSync(payload.hostPath));
  else if(action==='fetch-file'){assert.ok(guest.has(payload.guestPath),payload.guestPath);fs.writeFileSync(payload.hostPath,guest.get(payload.guestPath),{flag:'wx'});}
  else if(action==='run-guest'){
   const code=Buffer.from(payload.arguments.at(-1),'base64').toString('utf16le');assert.ok(payload.arguments.at(-1).length<7000,'remote encoded argument stays bounded');
   if(label==='stage-gate'){
    const nonce=code.match(/nonce='([^']+)'/u)?.[1];assert.ok(nonce);
    guest.set(guestFile('stage-meta.json'),Buffer.from(JSON.stringify({measurement:api.id,base:api.guestBase,nonce:badStage?'wrong':nonce,allTargetsAbsent:true,basePlain:true})));
   }else if(label==='run'){
    const input=JSON.parse(guest.get(guestFile('paths.json')));const rows=input.items.map(item=>({...item,exists:true,actualType:item.expectedType,actualClrType:item.expectedType==='Directory'?'System.IO.DirectoryInfo':'System.IO.FileInfo',error:null}));rows[0]={...rows[0],exists:false,actualType:'MISSING',actualClrType:null,error:{stage:'GET_ITEM',code:'ITEM_NOT_FOUND',errorType:'System.Management.Automation.ItemNotFoundException',hresult:-2146233087,nativeErrorCode:null}};
    guest.set(guestFile('result.json'),Buffer.from(JSON.stringify({schemaVersion:1,kind:'WB08_P2_PROTECTION_PATH_MEASUREMENT',measurement:api.id,sourceRun:api.sourceRun,sourceConfigSha256:api.sourceConfigSha256,status:'COMPLETED',context:null,measurements:1,productStarts:0,uiaSamples:0,directoryChanges:false,error:null,data:{complete:true,attempted:865,expectedRows:865,present:864,missing:1,unknown:0,typeMismatches:0,rows},startedUtc:'2026-11-17T00:00:00.0000000Z',completedUtc:'2026-11-17T00:00:01.0000000Z',nextP2Allowed:false,nextStageAllowed:false})));
   }else if(label==='result-meta'){
    const b=guest.get(guestFile('result.json'));guest.set(guestFile('result-meta.json'),Buffer.from(JSON.stringify({measurement:api.id,name:api.id+'-result.json',bytes:b.length,sha256:badResultPin?'0'.repeat(64):sha(b)})));
   }else if(label==='cleanup'){
    const xml=Buffer.from('<Task>fixture protection metadata task</Task>');guest.set(guestFile('task.xml'),xml);guest.set(guestFile('cleanup.json'),Buffer.from(JSON.stringify({measurement:api.id,task:api.task,remaining:[],forceUsed:false,xmlSha256:sha(xml),sourceRun:api.sourceRun,sourceConfigSha256:api.sourceConfigSha256})));
   }else assert.fail('unexpected remote label '+label);
  }else assert.fail('unexpected broker action '+action);
  return {ok:true,data:{exitCode:0,stdout:''}};
 }
 const options={hostBase:base,hostPrefix:prefix,outboxBase:base,inboxBase:base,sourceConfig:frozen,collectorSource:collector,entrySource:entry,invokeBroker:broker};
 if(!realParser)options.parsePowerShell=(code,label)=>{parses.push({code,label});return {version:'5.1.fixture',errors:0,ids:[]};};
 return {api,tool:api.createProtectionPathProbe(options),base,prefix,file,calls,parses,guest,guestFile,options};
}

test('prepare extracts all865 frozen paths in original group order preserving repeated paths with no broker call',async t=>{
 const f=await fixture(t);const r=f.tool.prepare();assert.equal(r.files,4);assert.equal(r.rows,865);assert.equal(f.calls.length,0);
 const input=JSON.parse(fs.readFileSync(f.file('paths.json'),'utf8')),config=JSON.parse(fs.readFileSync(frozen,'utf8'));
 assert.equal(input.measurement,f.api.id);assert.equal(input.sourceConfigSha256,'fd94257e9f8479dd083c904986532b7facc2e82917ab37d05ecd06f55a555ee2');assert.deepEqual(input.counts,{directory:197,file:651,installPin:5,additionalRoot:12});
 const expected=[...config.protection.directories.map(x=>x.path),...config.protection.files.map(x=>x.path),...config.installPins.map(x=>x.path),...config.protection.additionalRoots];assert.deepEqual(input.items.map(x=>x.path),expected);assert.deepEqual(input.items.map(x=>x.index),Array.from({length:865},(_,i)=>i+1));assert.equal(input.items[197].group,'file');assert.equal(input.items[848].group,'installPin');assert.equal(input.items[853].group,'additionalRoot');
 const m=JSON.parse(fs.readFileSync(f.file('manifest.json'),'utf8'));assert.equal(m.kind,'WB08_P2_PATH_METADATA_MANIFEST');assert.equal(m.files.length,3);for(const row of m.files){const suffix=row.name.slice(f.api.id.length+1),b=fs.readFileSync(f.file(suffix));assert.equal(row.bytes,b.length);assert.equal(row.sha256,sha(b));}
});

test('imports and preparation create no directory and refuse flatfile collisions without overwriting',async t=>{
 const f=await fixture(t);f.tool.prepare();const before=fs.readFileSync(f.file('paths.json'));assert.throws(()=>f.tool.prepare(),/COLLISION|EEXIST/u);assert.deepEqual(fs.readFileSync(f.file('paths.json')),before);assert.equal(f.calls.length,0);
 const text=fs.readFileSync(source,'utf8');assert.doesNotMatch(text,/mkdir|rmdir|rmSync|unlinkSync|Remove-Item|New-Item|CreateDirectory|Directory\]::Delete/iu);
});

test('an altered frozen config SHA is rejected before any output or broker call',async t=>{
 const f=await fixture(t);const bad=f.file('bad-config.json');fs.writeFileSync(bad,Buffer.concat([fs.readFileSync(frozen),Buffer.from('\n')]),{flag:'wx'});const tool=f.api.createProtectionPathProbe({...f.options,sourceConfig:bad});assert.throws(()=>tool.prepare(),/SOURCE_CONFIG_SHA/u);assert.equal(f.calls.length,0);assert.equal(fs.existsSync(f.file('paths.json')),false);
});

test('full two-source and bootstrap PS5.1 audit is local and pins every source member',async t=>{
 const f=await fixture(t,{realParser:true});f.tool.prepare();const r=f.tool.audit();assert.equal(r.fullPs51Parses,3);assert.equal(f.calls.length,0);assert.match(f.tool.bootstrap(),/Get-FileHash/u);assert.ok(Buffer.from(f.tool.bootstrap(),'utf16le').toString('base64').length<7000);
 fs.appendFileSync(f.file('collector.ps1'),'# drift');assert.throws(()=>f.tool.audit(),/HOST_PIN/u);assert.throws(()=>f.tool.stage(),/HOST_PIN/u);assert.equal(f.calls.length,0);
});

test('stage verifies existing plain base and ten absent flat names using nonce before exactly four transfers',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();assert.equal(f.calls.filter(x=>x.action==='stage-file').length,4);const gate=f.calls.find(x=>x.label==='stage-gate'),script=Buffer.from(gate.payload.arguments.at(-1),'base64').toString('utf16le');assert.match(script,/ReparsePoint/u);assert.match(script,/allTargetsAbsent/u);assert.match(script,/measurement.claim.json/u);assert.match(script,/result-meta.json/u);assert.doesNotMatch(script,/New-Item|CreateDirectory|Remove-Item/u);
 const before=f.calls.length;assert.throws(()=>f.tool.stage(),/EEXIST|COLLISION/u);assert.equal(f.calls.length,before);
});

test('a mismatched stage receipt blocks all transfers',async t=>{
 const f=await fixture(t,{badStage:true});f.tool.prepare();assert.throws(()=>f.tool.stage(),/STAGE_PROOF/u);assert.equal(f.calls.filter(x=>x.action==='stage-file').length,0);
});

test('run requires stage, computes task encoding in guest and spends one independent dispatch claim',async t=>{
 const f=await fixture(t);f.tool.prepare();assert.throws(()=>f.tool.run(),/STAGE_REQUIRED/u);f.tool.stage();f.tool.run();const call=f.calls.find(x=>x.label==='run'),script=Buffer.from(call.payload.arguments.at(-1),'base64').toString('utf16le');assert.match(script,/-RunLevel Limited/u);assert.match(script,/-LogonType Interactive/u);assert.match(script,/DESKTOP-NTBK127\\小李/u);assert.match(script,/ToBase64String/u);assert.match(script,/-STA -WindowStyle Hidden/u);assert.doesNotMatch(script,/Bypass|Start-Process|UIAutomation/u);
 const before=f.calls.length;assert.throws(()=>f.tool.run(),/EEXIST|COLLISION/u);assert.equal(f.calls.length,before);
});

test('immutable pinned fetch preserves missing evidence and never promotes it to allpresent or nextP2',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();f.tool.run();const r=f.tool.fetch();assert.equal(r.measurementStatus,'COMPLETED');assert.equal(r.present,864);assert.equal(r.missing,1);assert.equal(r.unknown,0);assert.equal(r.nextP2Allowed,false);const raw=JSON.parse(fs.readFileSync(f.file('result.json'),'utf8'));assert.equal(raw.data.rows[0].exists,false);
});

test('a wrong ownresult SHA fails immutable fetch without accepting its contents',async t=>{
 const f=await fixture(t,{badResultPin:true});f.tool.prepare();f.tool.stage();f.tool.run();assert.throws(()=>f.tool.fetch(),/RESULT_PIN/u);
});

test('unknown existence remains unknown and a reparse directory remains a type mismatch',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();f.tool.run();const target=f.guestFile('result.json'),raw=JSON.parse(f.guest.get(target));raw.data.rows[0]={...raw.data.rows[0],exists:null,actualType:'UNKNOWN',actualClrType:null,error:{stage:'READ_ITEM',code:'ITEM_UNAVAILABLE',errorType:'System.UnauthorizedAccessException',hresult:-2147024891,nativeErrorCode:null}};raw.data.rows[1]={...raw.data.rows[1],actualType:'ReparseDirectory'};raw.data.present=864;raw.data.missing=0;raw.data.unknown=1;raw.data.typeMismatches=1;f.guest.set(target,Buffer.from(JSON.stringify(raw)));const r=f.tool.fetch();assert.equal(r.present,864);assert.equal(r.missing,0);assert.equal(r.unknown,1);assert.equal(r.typeMismatches,1);assert.equal(r.nextP2Allowed,false);
});

test('a blocked context with zero measurement is fetched and task-cleaned without inventing865 observations',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();f.tool.run();const target=f.guestFile('result.json'),raw=JSON.parse(f.guest.get(target));raw.status='BLOCKED';raw.measurements=0;raw.data=null;raw.error={stage:'CONTEXT',code:'P2_CONTEXT_UNAVAILABLE',errorType:'System.InvalidOperationException',hresult:-2146233079,nativeErrorCode:null};f.guest.set(target,Buffer.from(JSON.stringify(raw)));const result=f.tool.fetch();assert.equal(result.measurementStatus,'BLOCKED');assert.equal(result.measurements,0);assert.equal(result.present,null);assert.equal(result.missing,null);assert.equal(result.nextP2Allowed,false);assert.deepEqual(f.tool.cleanup().remaining,[]);
});

test('normal cleanup verifies exact task binds hashes XML before unregister and requires a successful exact-none query',async t=>{
 const f=await fixture(t);f.tool.prepare();f.tool.stage();f.tool.run();f.tool.fetch();const r=f.tool.cleanup();assert.deepEqual(r.remaining,[]);const c=f.calls.find(x=>x.label==='cleanup'),script=Buffer.from(c.payload.arguments.at(-1),'base64').toString('utf16le');assert.ok(script.indexOf('Export-ScheduledTask')<script.indexOf('Unregister-ScheduledTask'));assert.ok(script.indexOf('Get-FileHash')<script.indexOf('Unregister-ScheduledTask'));assert.match(script,/Get-ScheduledTask -TaskPath '\\' -ErrorAction Stop/u);assert.match(script,/LastTaskResult/u);assert.match(script,/CreateNew/u);assert.doesNotMatch(script,/SilentlyContinue|Stop-ScheduledTask|Stop-Process|-Force\b|Remove-Item/u);assert.equal(sha(fs.readFileSync(f.file('task.xml'))),r.xmlSha256);
});

test('default factory keeps broker disabled until explicitly enabled',async t=>{
 const f=await fixture(t);const options={...f.options};delete options.invokeBroker;const tool=f.api.createProtectionPathProbe(options);tool.prepare();tool.audit();assert.throws(()=>tool.stage(),/BROKER_DISABLED/u);assert.equal(f.calls.length,0);
});

test('every generated guest dispatch text parses fully on PS5.1 while the fake broker returns no stdout',async t=>{
 const f=await fixture(t,{realParser:true});f.tool.prepare();f.tool.audit();f.tool.stage();f.tool.run();f.tool.fetch();const cleaned=f.tool.cleanup();assert.deepEqual(cleaned.remaining,[]);assert.equal(f.calls.filter(c=>c.action==='run-guest').length,4);for(const c of f.calls.filter(c=>c.action==='run-guest'))assert.ok(c.payload.arguments.at(-1).length<7000);
});

test('the actual collector and owning entry sources pass local parse audit without their entries executing',async t=>{
 const f=await fixture(t,{realParser:true});const collector=path.resolve('tools/wb08/p2-fourth/protection-paths.ps1'),entry=path.resolve('tools/wb08/p2-fourth/protection-paths-entry.ps1');assert.ok(fs.existsSync(collector));assert.ok(fs.existsSync(entry));const tool=f.api.createProtectionPathProbe({...f.options,collectorSource:collector,entrySource:entry});tool.prepare();const r=tool.audit();assert.equal(r.fullPs51Parses,3);assert.equal(f.calls.length,0);assert.deepEqual(fs.readFileSync(f.file('collector.ps1')),fs.readFileSync(collector));assert.deepEqual(fs.readFileSync(f.file('probe.ps1')),fs.readFileSync(entry));
});
