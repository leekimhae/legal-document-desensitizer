import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root=path.resolve('artifacts/WB-08/p2-source-availability-20261117-01');
const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8').replace(/^\uFEFF/u,''));
const result=read('received/source-result.json');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

test('source availability evidence preserves the same approved ordinary context and no-work boundaries',()=>{
 assert.equal(result.kind,'WB08_P2_SOURCE_AVAILABILITY_RESULT');assert.equal(result.probeId,'P2-SOURCE-AVAILABILITY-20261117-01');assert.equal(result.status,'SOURCE_CHECKS_COMPLETED');assert.equal(result.error,null);
 assert.deepEqual(result.contextAfter,result.contextBefore);
 const c=result.contextBefore;
 assert.equal(c.identity,'DESKTOP-NTBK127\\小李');assert.equal(c.session,1);assert.equal(c.elevated,false);assert.match(c.psVersion,/^5\.1\./u);assert.equal(c.apartment,'STA');assert.equal(c.effectivePolicy,'Restricted');assert.equal(c.processPolicy,null);assert.equal(c.requiredCommandFlags,true);assert.equal(c.bypassPresent,false);
 assert.deepEqual(c.scopes.map(s=>s.scope).sort(),['CurrentUser','LocalMachine','MachinePolicy','Process','UserPolicy']);assert.ok(c.scopes.every(s=>s.policy==='Undefined'));
 for(const key of ['productStarts','uiaSamples','servicesInstalled'])assert.equal(result[key],0,key);
 for(const key of ['auditEnableAttempted','permissionsChanged','networkConfigurationChanged','processTriggerStarted','recorderDesigned','newReadinessRunCreated','nextStageAllowed'])assert.equal(result[key],false,key);
 assert.equal(result.fullBirthProof,'UNKNOWN');
});

test('the three source outcomes retain session limits and UNKNOWN process-birth proof',()=>{
 assert.equal(result.sources.length,3);
 const [security,sysmon,cim]=result.sources;
 assert.equal(security.source,'Security/4688');assert.equal(security.status,'UNAVAILABLE');assert.equal(security.reason,'CURRENT_SESSION_ACCESS_DENIED');assert.equal(security.failureStage,'LIST_LOG');assert.equal(security.channelPresent,null);assert.equal(security.existingRecordFound,null);assert.equal(security.record,null);assert.equal(security.error.type,'System.UnauthorizedAccessException');assert.equal(security.error.category,'ACCESS_DENIED');assert.deepEqual(security.cleanupErrors,[]);
 assert.equal(sysmon.source,'Microsoft-Windows-Sysmon/Operational/1');assert.equal(sysmon.status,'UNKNOWN');assert.equal(sysmon.reason,'LOG_PRESENCE_UNCONFIRMED');assert.equal(sysmon.channelPresent,null);assert.equal(sysmon.channelReadable,null);assert.equal(sysmon.existingRecordFound,null);assert.equal(sysmon.record,null);assert.deepEqual(sysmon.cleanupErrors,[]);
 assert.equal(cim.source,'root/cimv2:Win32_ProcessStartTrace');assert.equal(cim.status,'UNKNOWN');assert.equal(cim.reason,'QUERY_FAILED');assert.equal(cim.failureStage,'SUBSCRIBE');assert.equal(cim.error.type,'Microsoft.Management.Infrastructure.CimException');assert.equal(cim.error.nativeErrorCode,1);assert.equal(cim.registrationAttempted,true);assert.equal(cim.registrationAccepted,false);assert.equal(cim.subscriptionConfirmed,false);assert.equal(cim.deliveryValidated,false);assert.deepEqual(cim.cleanup,{verified:true,remainingSubscribers:0,remainingQueuedEvents:0,errors:[]});
 for(const s of result.sources){assert.equal(s.parentBirthProof,'UNKNOWN');assert.equal(s.payloadInspected,false);assert.deepEqual(Object.keys(s.error).sort(),['category','hresult','nativeErrorCode','type']);}
});

test('result bytes and task XML match their pins and the task was removed after successful completion',()=>{
 const bytes=fs.readFileSync(path.join(root,'received/source-result.json'));
 const pin={bytes:7899,sha256:'af014b5ce14d3d081028c9e96c6e080145f682e305602b5ed40dfb1ad5c7d3a2'};
 assert.equal(bytes.length,pin.bytes);assert.equal(sha256(bytes),pin.sha256);
 const status=read('received/source-status.json');const collection=read('host-collection.json');const cleanup=read('received/cleanup.json');const hostCleanup=read('host-cleanup.json');
 assert.deepEqual(status.resultPin,pin);assert.deepEqual(collection.resultPin,pin);assert.equal(status.lastResult,0);assert.equal(status.resultExists,true);
 const xmlPin='ade9bf0d1fdf48dc9e6f9dde25be0acecba84de7497fb8dea957005848a2df71';
 assert.equal(sha256(fs.readFileSync(path.join(root,'received/task.xml'))),xmlPin);assert.equal(cleanup.taskXmlSha256,xmlPin);assert.equal(hostCleanup.xmlSha256,xmlPin);
 assert.equal(cleanup.kind,'P2_SOURCE_TASK_REMOVED');assert.equal(cleanup.remaining,false);assert.equal(cleanup.forceUsed,false);assert.equal(cleanup.originalLastResult,0);assert.equal(hostCleanup.remaining,false);assert.equal(hostCleanup.originalLastResult,0);
});

test('all evidence JSON recursively excludes raw event and process payload keys',()=>{
 const forbidden=/^(?:message|properties|value|commandline|rawcommandline|sourceeventargs|eventdata|newevent|toxml)$/iu;
 let jsonFiles=0;
 function inspect(value,location){
  if(value===null||typeof value!=='object')return;
  if(Array.isArray(value)){value.forEach((item,index)=>inspect(item,`${location}[${index}]`));return;}
  for(const [key,item] of Object.entries(value)){assert.doesNotMatch(key.replaceAll(/[_\s-]/gu,''),forbidden,`${location}.${key}`);inspect(item,`${location}.${key}`);}
 }
 function visit(directory){
  for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
   const file=path.join(directory,entry.name);
   if(entry.isDirectory())visit(file);
   else if(entry.isFile()&&entry.name.endsWith('.json')){jsonFiles++;inspect(JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,'')),path.relative(root,file));}
  }
 }
 visit(root);assert.ok(jsonFiles>=10);
});
