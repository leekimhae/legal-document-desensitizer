import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {evaluate} from './evaluate.mjs';
const SOURCE='7b59e84c4de3c500e41376752c944cc3a1739638';
const MATERIALS=[['synthetic-small-scan.pdf',46383,'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'],['txt-utf8.txt',116,'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff'],['UI-标题首段同文.txt',49,'71216daf4460e3a7e987a23c6968ecefbbe9bfadd213cb8e5b3bc265b1943907'],['UI-真实标题与重复.txt',75,'f6cf44b2a4221d7453930acf6d40980eb68b79abe527138ae05c163db1284266']];
const sid=n=>'S-1-15-2-'+n;
function dacl(sids=[]){const aces=sids.map((s,index)=>{const parts=s.split('-').slice(2).map(Number),sub=parts.slice(1),raw=Buffer.alloc(16+sub.length*4);raw[0]=0;raw.writeUInt16LE(raw.length,2);raw.writeInt32LE(1,4);raw[8]=1;raw[9]=sub.length;raw.writeUIntBE(parts[0],10,6);sub.forEach((v,i)=>raw.writeUInt32LE(v,16+i*4));return {index,aceType:0,aceFlags:0,sid:s,accessMask:1,rawBase64:raw.toString('base64')};});const raw=Buffer.concat([Buffer.alloc(8),...aces.map(a=>Buffer.from(a.rawBase64,'base64'))]);raw[0]=2;raw.writeUInt16LE(raw.length,2);raw.writeUInt16LE(aces.length,4);return {daclBase64:raw.toString('base64'),daclSha256:createHash('sha256').update(raw).digest('hex'),daclSddl:'D:',daclPresent:true,daclNull:false,aces};}
// Entirely synthetic protocol fixture: deliberately not a real run receipt.
function fixture(){
 let nativeIdentity={}; const events=[],roots={ordinary:'E:\\scene\\ordinary',mineru:'E:\\scene\\mineru'},seq={ordinary:0,mineru:0};
 const add=(ms,kind,role,packet={},extra={})=>{const e={monotonicNs:String(BigInt(ms)*1000000n),kind,role,transportId:role==='ordinary'?'native-o':'native-m',pid:role==='ordinary'?101:102,packet,...nativeIdentity,...extra};if(packet.jobId)e.jobId=packet.jobId;events.push(e);return e;};
 const obs=(ms,role,kind,sids=[])=>add(ms,'observer-frame',role,{schema:'acl-roots-v1',role,root:roots[role],kind,sequence:++seq[role],utc:'2026-10-31T00:00:00Z',observerTicks:String(ms*100),observerFrequency:'10000000',...(kind==='ready'?{baselineSequence:1}:{...dacl(sids)}),...(kind==='notification'?{notificationPath:roots[role],changeType:'Changed'}:{})},{transportId:'observer-'+role,pid:null});
 const cmd=(ms,role,type,jobId,rest={})=>{const call=add(ms,'stdin-write-call',role,{byteLength:100});const ret=add(ms+1,'stdin-write-return',role,{returnValue:true});const accepted=add(ms+2,'command-accepted',role,{protocolVersion:1,type,jobId,...rest});ret.ref=call;accepted.ref=call;return accepted;};
 for(const r of ['ordinary','mineru']){obs(1,r,'baseline');obs(2,r,'ready');}
 const docs=MATERIALS.map(([name,bytes,sha256],i)=>({materialId:'mat-'+i,name,bytes,sha256,extension:i?'.txt':'.pdf',importedAt:'2026-10-31T00:00:00Z'}));
 const jobs=[{role:'ordinary',id:'o0',mat:0,start:10,prepared:20,exit:100,cleanup:110,cleaned:40110},{role:'ordinary',id:'o1',mat:1,start:12,prepared:22,exit:50,cleanup:51,cleaned:60},{role:'ordinary',id:'o2',mat:2,start:14,prepared:24,exit:52,cleanup:53,cleaned:62},{role:'ordinary',id:'o3',mat:3,start:16,prepared:26,exit:54,cleanup:55,cleaned:64},{role:'mineru',id:'m0',mat:0,start:90,prepared:200,exit:300,cleanup:301,cleaned:400}];
 jobs.forEach((j,index)=>{const r=j.role;nativeIdentity={transportId:'native-'+j.id,pid:101+index};add(j.start-1,'spawn',r);cmd(j.start,r,'host.prepare',j.id);add(j.prepared,'stdout-frame',r,{type:'host',event:'prepared',jobId:j.id,sid:sid(index+1)});cmd(j.prepared+3,r,'request',j.id,{requestId:'req-'+j.id,caseId:'workspace',method:j.id==='o0'?'document.pdf-sample':j.role==='mineru'?'mineru.ocr':'document.convert',params:{inputPath:'E:\\case\\'+docs[j.mat].name,sourceSha256:docs[j.mat].sha256}});add(j.exit-2,'stdout-frame',r,{type:'result',jobId:j.id,requestId:'req-'+j.id,caseId:'workspace',result:{sourceSha256:docs[j.mat].sha256}});add(j.exit,'stdout-frame',r,{type:'host',event:'exited',jobId:j.id,treeReaped:true,exitCode:0});cmd(j.cleanup,r,'host.cleanup',j.id);add(j.cleaned,'stdout-frame',r,{type:'host',event:'cleaned',jobId:j.id,runtimeAclRemoved:true,profileDeleted:true});add(j.cleaned+1,'host-close',r,{exitCode:0,signal:null});});nativeIdentity={};
 obs(19,'ordinary','notification',[sid(1),sid(2),sid(3),sid(4)]);obs(95,'mineru','notification',[sid(5)]);
 obs(40200,'ordinary','stopped');obs(40200,'mineru','stopped');
 events.sort((a,b)=>BigInt(a.monotonicNs)<BigInt(b.monotonicNs)?-1:BigInt(a.monotonicNs)>BigInt(b.monotonicNs)?1:0);events.forEach((e,i)=>e.sequence=i+1);events.forEach(e=>{if(e.ref){e.writeCallSequence=e.ref.sequence;delete e.ref;}});
 const order=['mat-2','mat-0','mat-3','mat-1'];
 const terminalBatch={batchId:'batch',workspaceId:'workspace',state:'completed',items:order.map(id=>({materialId:id,state:'succeeded',route:{workspaceId:'workspace',materialId:id,mode:'auto',status:'succeeded',attempts:[{jobId:id==='mat-0'?'m0':'o'+id.slice(-1),engine:id==='mat-0'?'mineru':'markitdown',engineVersion:id==='mat-0'?'3.4.5':'0.1.7',status:'succeeded'}]}}))};
 const uiReceipt={schemaVersion:1,clickCount:1,readyBeforeClick:true,domMaterialIds:order,importDom:docs,recognitionDom:order.map(id=>docs.find(d=>d.materialId===id)),selectionPaths:docs.map(d=>'E:\\inputs\\'+d.name),requestCount:1,workspaceId:'workspace',batchId:'batch',mode:'auto',submittedMaterialIds:[...order],productTimeoutMs:840000,importedDocuments:docs,importMaterialIds:docs.map(d=>d.materialId),terminalBatch};
 const config={scope:'WB08-BATCH-OBS-01',sourceCommit:SOURCE,sourceRoot:'E:\\scene',aclRoots:roots,runtimeReceipt:{path:'E:\\runtime.json',rawSha256:'a'.repeat(64)},buildReceipt:{path:'E:\\build.json',rawSha256:'b'.repeat(64)}};
 const bindings={config,claim:{scope:config.scope,sourceCommit:SOURCE,configPath:'E:\\config.json',configSha:'c'.repeat(64),claimedAt:'2026-10-31T00:00:00Z',attempt:1},admission:{schemaVersion:1,status:'STATIC_ADMISSION_ONLY',sourceCommit:SOURCE,materials:MATERIALS.map(([name,bytes,rawSha256])=>({name,bytes,rawSha256,path:'E:\\original\\'+name})),runtimeReceipt:{status:'RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY',sourceCommit:SOURCE,targetRoot:config.sourceRoot,files:30144,bytes:6120074386,pins99:99},buildReceipt:{status:'SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY',sourceCommit:SOURCE,sourceRoot:config.sourceRoot,nativeExitCode:0,productionExitCode:0}},captureDiagnostics:{complete:true,faults:{},overhead:{calls:100,totalNs:'1000',maxNs:'20'}},result:{scope:config.scope,sourceCommit:SOURCE,configSha:'c'.repeat(64),clock:{source:'process.hrtime.bigint',process:'electron-main'},finished:true,unsafeClosure:false,faults:[],captureComplete:true,rawObserverComplete:true,postchecksComplete:true,GPassed:false,WB08:false,WB09:false},registrations:{policy:'all prepared jobs in captured event order; no duration-dependent selection',items:events.filter(e=>e.packet?.event==='prepared').map(e=>({role:e.role,jobId:e.jobId,sid:e.packet.sid,transportId:e.transportId,pid:e.pid,preparedSequence:e.sequence,parentPreparedNs:e.monotonicNs,registeredAtNs:'50000000000'}))},nativePostflight:{raw:'',error:null,complete:true},postchecks:{complete:true,leaseNames:[],sidecarRuntime:{names:[]},mineruRuntime:{names:[]},audit:{names:[]},routeRecords:terminalBatch.items.map(item=>{const record={...item.route,routeJobId:'route-'+item.materialId,sourceSha256:docs.find(d=>d.materialId===item.materialId).sha256};item.route.routeJobId=record.routeJobId;const raw=Buffer.from(JSON.stringify(record));return {path:'E:\\routes\\'+item.materialId+'\\route.json',bytes:raw.length,rawSha256:createHash('sha256').update(raw).digest('hex'),rawBase64:raw.toString('base64'),record};})},exit:{exitCode:0,signal:null,error:null},uiEvents:[{kind:'file-dialog-selection',title:'选择要安全导入的案件材料',paths:uiReceipt.selectionPaths,parentNs:'3000000'},{kind:'import-dom',rows:docs,parentNs:'3500000'},{kind:'ready-before-click',parentNs:'4000000',snapshot:{parseEnabled:true,recognitionBusy:false,recognitionRows:uiReceipt.recognitionDom}},{kind:'ui-click',action:'parse-pending',parentNs:'5000000'}],ipc:[{kind:'reply',action:'import-files',parentNs:'3200000',value:{ok:true,imports:{documents:docs}}},{kind:'request',parentNs:'5000000',value:{action:'route-batch',workspaceId:'workspace',requestId:'batch',mode:'auto',materialIds:order,timeoutMs:840000}},{kind:'reply',action:'route-batch-status',parentNs:'45000000000',value:{ok:true,parsingBatch:terminalBatch}}]};
 return {events,aclPackets:events.filter(e=>e.kind==='observer-frame').map(e=>e.packet),uiReceipt,bindings};
}
const denied=(f,code)=>{const r=evaluate(f);assert.equal(r.corePredicateObserved,false);if(code)assert.ok(r.missingEvidence.some(x=>x.includes(code)),JSON.stringify(r.missingEvidence));for(const k of ['GPassed','full','WB08','WB09'])assert.equal(r[k],false);return r;};
function changeTime(f,event,ms){event.monotonicNs=String(BigInt(ms)*1000000n);f.events.sort((a,b)=>BigInt(a.monotonicNs)<BigInt(b.monotonicNs)?-1:1);const refs=new Map(f.events.map(e=>[e.sequence,e]));for(const e of f.events)e.oldRef=e.writeCallSequence?refs.get(e.writeCallSequence):undefined;f.events.forEach((e,i)=>e.sequence=i+1);for(const e of f.events){if(e.oldRef)e.writeCallSequence=e.oldRef.sequence;delete e.oldRef;}for(const reg of f.bindings.registrations.items){const p=f.events.find(e=>e.kind==='stdout-frame'&&e.packet?.event==='prepared'&&e.jobId===reg.jobId);reg.preparedSequence=p.sequence;}f.aclPackets=f.events.filter(e=>e.kind==='observer-frame').map(e=>e.packet);}
test('complete synthetic evidence measures same job dual intervals but never promotes gates',()=>{const f=fixture(),before=JSON.stringify(f),r=evaluate(f);assert.equal(r.corePredicateObserved,true,JSON.stringify(r.missingEvidence));assert.deepEqual(r.missingEvidence,[]);assert.equal(r.coverage.registeredJobs,5);assert.equal(r.measurements.find(m=>m.ordinaryJobId==='o0').exitToCleanedMs,40010);assert.equal(r.measurements.find(m=>m.ordinaryJobId==='o0').cleanupSendToCleanedMs,40000);for(const k of ['GPassed','full','WB08','WB09'])assert.equal(r[k],false);assert.equal(JSON.stringify(f),before);});
test('missing receipt fails closed without throwing',()=>denied({}));
for(const [name,mutate,code] of [
 ['capacity overflow',f=>{f.bindings.captureDiagnostics.faults.capacity=1;},'CAPTURE'],
 ['incomplete final capture',f=>{f.bindings.result.captureComplete=false;},'CAPTURE'],
 ['Date.now source',f=>{f.bindings.result.clock.source='Date.now';},'CLOCK'],
 ['worker clock',f=>{f.bindings.result.clock.process='observer';},'CLOCK'],
 ['numeric timestamp',f=>{f.events[0].monotonicNs=123;},'CLOCK'],
 ['missing monotonic timestamp no UTC fallback',f=>{delete f.events[0].monotonicNs;f.events[0].utc='2026-10-31';},'CLOCK'],
 ['duplicate batch',f=>{f.uiReceipt.requestCount=2;},'UI'],
 ['replayed IPC request',f=>{f.bindings.ipc.push(f.bindings.ipc.find(x=>x.kind==='request'));},'UI'],
 ['second real click',f=>{f.bindings.uiEvents.push(f.bindings.uiEvents.find(x=>x.kind==='ui-click'));},'UI'],
 ['DOM reordered submission',f=>{f.uiReceipt.submittedMaterialIds.reverse();},'UI'],
 ['wrong imported source SHA',f=>{f.uiReceipt.importedDocuments[0].sha256='f'.repeat(64);},'MATERIAL'],
 ['unregistered prepared job',f=>{f.bindings.registrations.items.pop();},'REGISTRATION'],
 ['incorrect SID registration',f=>{f.bindings.registrations.items[0].sid=sid(999);},'REGISTRATION'],
 ['missing cleaned event',f=>{f.events=f.events.filter(e=>!(e.jobId==='o0'&&e.packet?.event==='cleaned'));},'CLEANUP'],
 ['cleanup borrowed from another job',f=>{const e=f.events.find(e=>e.jobId==='o0'&&e.packet?.event==='cleaned');e.jobId='different';e.packet.jobId='different';},'CLEANUP'],
 ['command accepted is not write invocation',f=>{delete f.events.find(e=>e.jobId==='o0'&&e.packet?.type==='host.cleanup').writeCallSequence;},'COMMAND'],
 ['Native ACK used as send',f=>{f.events.find(e=>e.jobId==='o0'&&e.packet?.type==='host.cleanup').kind='stdout-frame';},'COMMAND'],
 ['wrong Native result source',f=>{f.events.find(e=>e.jobId==='o0'&&e.packet?.type==='result').packet.result.sourceSha256='f'.repeat(64);},'SOURCE'],
 ['late ready',f=>{changeTime(f,f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='ready'),201);},'OBSERVER'],
 ['late first ACE',f=>{changeTime(f,f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='notification'),201);},undefined],
 ['wrong first ACE SID',f=>{const p=f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='notification').packet;Object.assign(p,dacl([sid(999)]));},'FIRST_ACE'],
 ['already present SID baseline',f=>{Object.assign(f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='baseline').packet,dacl([sid(5)]));},'FRESH_SID'],
 ['final ACL still granted',f=>{Object.assign(f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='stopped').packet,dacl([sid(5)]));},'FINAL_ACL'],
 ['missing observer stop',f=>{f.events=f.events.filter(e=>!(e.role==='mineru'&&e.packet?.kind==='stopped'));f.aclPackets=f.events.filter(e=>e.kind==='observer-frame').map(e=>e.packet);},'OBSERVER'],
 ['unsafe closure',f=>{f.bindings.result.unsafeClosure=true;},'CLOSURE'],
 ['reader relabeling scope',f=>{f.bindings.result.scope='original-G';},'BINDING'],
 ['second attempt',f=>{f.bindings.claim.attempt=2;},'ATTEMPT'],
 ['residual lease',f=>{f.bindings.postchecks.leaseNames=['.path-lease-one'];},'POSTCHECK'],
])test(name,()=>{const f=fixture();mutate(f);denied(f,code);});
for(const ms of [30110,120110])test('cleanup send boundary '+ms,()=>{const f=fixture();changeTime(f,f.events.find(e=>e.jobId==='o0'&&e.packet?.event==='cleaned'),ms);const r=denied(f);const measured=r.measurements.find(m=>m.ordinaryJobId==='o0');assert.ok(measured);assert.equal(measured.withinStrictBounds,false);});
test('30-second exit interval rejects even when cleanup interval differs',()=>{const f=fixture();changeTime(f,f.events.find(e=>e.jobId==='o0'&&e.packet?.event==='exited'),10110);denied(f);});
test('MinerU started cannot substitute for prepared',()=>{const f=fixture();f.events.find(e=>e.jobId==='m0'&&e.packet?.event==='prepared').packet.event='started';denied(f);});
test('snapshot after cleanup cannot invent earlier ACE time',()=>{const f=fixture();const e=f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='notification');e.packet.observerTicks='1';changeTime(f,e,201);denied(f);});

test('deleted nonterminal capture frame cannot leave apparently complete evidence',()=>{const f=fixture();f.events=f.events.filter(e=>e.sequence!==f.events.find(x=>x.kind==='stdin-write-return').sequence);denied(f,'CAPTURE_SEQUENCE');});
test('Native error cannot be hidden among successful lifecycle frames',()=>{const f=fixture();const last=f.events.at(-1),native=f.events.find(e=>e.jobId==='o0');f.events.push({...native,monotonicNs:last.monotonicNs,sequence:last.sequence+1,kind:'stdout-frame',packet:{type:'error',jobId:'o0',error:{code:'HOST_CLEANUP'}},jobId:'o0'});denied(f,'NATIVE_ERROR');});
test('second job cannot borrow a transport and process identity',()=>{const f=fixture();const from=f.events.find(e=>e.jobId==='o1'),toId=f.events.find(e=>e.jobId==='o2').transportId;for(const e of f.events)if(e.transportId===toId){e.transportId=from.transportId;e.pid=from.pid;}for(const r of f.bindings.registrations.items)if(r.jobId==='o2'){r.transportId=from.transportId;r.pid=from.pid;}denied(f,'NATIVE_TRANSPORT');});
test('result preceding the actual request is missing evidence',()=>{const f=fixture();changeTime(f,f.events.find(e=>e.jobId==='o0'&&e.packet?.type==='result'),21);denied(f,'SOURCE_NATIVE_ORDER');});
test('write false remains valid accepted transport evidence',()=>{const f=fixture();for(const e of f.events)if(e.kind==='stdin-write-return')e.packet.returnValue=false;assert.equal(evaluate(f).corePredicateObserved,true);});
test('first ACE payload SID cannot differ from raw DACL bytes',()=>{const f=fixture();f.events.find(e=>e.role==='mineru'&&e.packet?.kind==='notification').packet.aces[0].sid=sid(100);denied(f,'OBSERVER_DACL');});
test('registered order cannot be changed after seeing durations',()=>{const f=fixture();f.bindings.registrations.items.reverse();denied(f,'REGISTRATION');});
test('Ocleanup equals Mprepared does not satisfy strict conjunction',()=>{const f=fixture();changeTime(f,f.events.find(e=>e.jobId==='m0'&&e.packet?.event==='prepared'),110);for(const r of f.bindings.registrations.items)if(r.jobId==='m0')r.parentPreparedNs='110000000';const r=denied(f);assert.equal(r.measurements.find(m=>m.ordinaryJobId==='o0').conjunction,false);});
test('ordinary first ACE exactly at Ocleanup is insufficient',()=>{const f=fixture();changeTime(f,f.events.find(e=>e.role==='ordinary'&&e.packet?.kind==='notification'),110);const r=denied(f);assert.equal(r.measurements.find(m=>m.ordinaryJobId==='o0').firstAceBeforeCleanup,false);});


test('final route raw bytes cannot disagree with saved record',()=>{const f=fixture();f.bindings.postchecks.routeRecords[0].record.sourceSha256='f'.repeat(64);denied(f,'SOURCE_ROUTE_RAW');});
test('actual imported IPC cannot be replaced by matching receipt copy',()=>{const f=fixture();f.bindings.ipc.find(x=>x.action==='import-files').value.imports={documents:[]};denied(f,'UI_IMPORT_IPC');});
test('actual click-ready DOM must agree with receipt DOM',()=>{const f=fixture();f.bindings.uiEvents.find(x=>x.kind==='ready-before-click').snapshot.recognitionRows=[];denied(f,'UI_RAW_DOM');});
test('actual file selection must agree with receipt paths',()=>{const f=fixture();f.bindings.uiEvents.find(x=>x.kind==='file-dialog-selection').paths=[];denied(f,'UI_RAW_SELECTION');});
test('postflight missing cannot be interpreted as no process',()=>{const f=fixture();delete f.bindings.nativePostflight;denied(f,'POSTFLIGHT');});
test('postflight residual process prevents complete diagnostic evidence',()=>{const f=fixture();f.bindings.nativePostflight.raw='{"Name":"SidecarHost.exe","ProcessId":17}';denied(f,'POSTFLIGHT');});
test('exit-to-cleaned 120s boundary fails even with cleanup-send interval below 120s',()=>{const f=fixture();changeTime(f,f.events.find(e=>e.jobId==='o0'&&e.packet?.event==='cleaned'),120100);const r=denied(f);const m=r.measurements.find(x=>x.ordinaryJobId==='o0');assert.equal(m.exitToCleanedMs,120000);assert.equal(m.cleanupSendToCleanedMs,119990);assert.equal(m.withinStrictBounds,false);});


// Rebuild raw bytes too: these probes must not fail just on an inconsistent raw archive.
function changeRouteAttempt(f,materialId,change){
 const item=f.uiReceipt.terminalBatch.items.find(i=>i.materialId===materialId),row=f.bindings.postchecks.routeRecords.find(r=>r.record.materialId===materialId);
 Object.assign(item.route.attempts[0],change);Object.assign(row.record.attempts[0],change);
 const raw=Buffer.from(JSON.stringify(row.record));Object.assign(row,{bytes:raw.length,rawBase64:raw.toString('base64'),rawSha256:createHash('sha256').update(raw).digest('hex')});
}
for(const [materialId,engine,engineVersion] of [['mat-0','markitdown','0.1.7'],['mat-1','mineru','3.4.5']])test('actual Native role cannot masquerade as route engine '+materialId,()=>{const f=fixture();changeRouteAttempt(f,materialId,{engine,engineVersion});denied(f,'SOURCE_ROUTE_ENGINE');});
for(const materialId of ['mat-0','mat-1'])test('route engine version must bind actual Native engine '+materialId,()=>{const f=fixture();changeRouteAttempt(f,materialId,{engineVersion:'0.0.0'});denied(f,'SOURCE_ROUTE_ENGINE');});
for(const [jobId,method] of [['m0','document.convert'],['o1','mineru.ocr'],['o0','mineru.ocr']])test('Native role requires correct production method '+jobId,()=>{const f=fixture();f.events.find(e=>e.jobId===jobId&&e.packet?.type==='request').packet.method=method;denied(f,'SOURCE_NATIVE_METHOD');});
for(const [role,jobSid] of [['ordinary',sid(1)],['mineru',sid(5)]])for(const kind of ['baseline','stopped'])test('deny ACE still violates SID absence '+role+' '+kind,()=>{
 const f=fixture(),packet=f.events.find(e=>e.role===role&&e.packet?.kind===kind).packet,acl=dacl([jobSid]);
 const raw=Buffer.from(acl.daclBase64,'base64'),ace=Buffer.from(acl.aces[0].rawBase64,'base64');raw[8]=1;ace[0]=1;
 Object.assign(acl,{daclBase64:raw.toString('base64'),daclSha256:createHash('sha256').update(raw).digest('hex')});Object.assign(acl.aces[0],{aceType:1,rawBase64:ace.toString('base64')});Object.assign(packet,acl);
 denied(f,kind==='baseline'?'FRESH_SID':'FINAL_ACL');
});
