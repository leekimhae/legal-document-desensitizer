// Pure diagnostic evaluation. No filesystem, process launch, timers, or original-G receipt writer.
import {createHash} from 'node:crypto';
import {win32} from 'node:path';
const SOURCE='7b59e84c4de3c500e41376752c944cc3a1739638';
const SCOPE='WB08-BATCH-OBS-01';
const POLICY='all prepared jobs in captured event order; no duration-dependent selection';
const FIXED=[['synthetic-small-scan.pdf',46383,'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828'],['txt-utf8.txt',116,'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff'],['UI-标题首段同文.txt',49,'71216daf4460e3a7e987a23c6968ecefbbe9bfadd213cb8e5b3bc265b1943907'],['UI-真实标题与重复.txt',75,'f6cf44b2a4221d7453930acf6d40980eb68b79abe527138ae05c163db1284266']];
const arr=x=>Array.isArray(x)?x:[];
const ns=x=>typeof x==='string'&&/^\d+$/.test(x)?BigInt(x):null;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const unique=x=>new Set(x).size===x.length;
const pin=x=>x&&win32.isAbsolute(x.path??'')&&sha(x.rawSha256);
const key=e=>[e.role,e.transportId,e.pid,e.jobId??e.packet?.jobId].join('|');
const identity=(a,b)=>a?.role===b?.role&&a?.transportId===b?.transportId&&a?.pid===b?.pid;
function validDacl(p){
 if(typeof p?.daclBase64!=='string'||typeof p.daclSddl!=='string'||typeof p.daclPresent!=='boolean'||typeof p.daclNull!=='boolean'||!Array.isArray(p.aces))return false;
 const raw=Buffer.from(p.daclBase64,'base64');
 if(raw.toString('base64')!==p.daclBase64||createHash('sha256').update(raw).digest('hex')!==p.daclSha256)return false;
 if(!p.daclPresent||p.daclNull)return raw.length===0&&p.aces.length===0;
 if(raw.length<8||raw.readUInt16LE(2)!==raw.length||raw.readUInt16LE(4)!==p.aces.length)return false;
 let offset=8;
 for(let i=0;i<p.aces.length;i++){
  const a=p.aces[i],bytes=Buffer.from(a.rawBase64??'','base64');
  if(offset+4>raw.length)return false;const size=raw.readUInt16LE(offset+2);
  if(a.index!==i||size<4||offset+size>raw.length||!bytes.equals(raw.subarray(offset,offset+size))||a.aceType!==bytes[0]||a.aceFlags!==bytes[1])return false;
  if(a.aceType>=0&&a.aceType<=16){
   if(bytes.length<8||a.accessMask!==bytes.readInt32LE(4))return false;
   let start=a.aceType===4?12:8;
   if([5,6,7,8,11,12,15,16].includes(a.aceType)){if(bytes.length<12)return false;const flags=bytes.readUInt32LE(8);if(flags&~3)return false;start=12+((flags&1)?16:0)+((flags&2)?16:0);}
   if(start+8>bytes.length||bytes[start]!==1||bytes[start+1]>15||start+8+bytes[start+1]*4>bytes.length)return false;
   let sid='S-1-'+bytes.readUIntBE(start+2,6);for(let j=0;j<bytes[start+1];j++)sid+='-'+bytes.readUInt32LE(start+8+j*4);
   if(a.sid!==sid)return false;
  }else if(a.sid!==null||a.accessMask!==null)return false;
  offset+=size;
 }
 return offset===raw.length;
}
const hasSid=(p,sid)=>arr(p?.aces).some(a=>a.sid===sid);
const allows=(p,sid)=>arr(p?.aces).some(a=>a.sid===sid&&[0,5,9,11].includes(a.aceType)&&!(a.aceFlags&8)&&Number.isInteger(a.accessMask)&&a.accessMask!==0);

/** Input values are the unmodified JSON archives, assembled by Root after closure.
 * bindings={config,claim,admission,captureDiagnostics,result,registrations,postchecks,ipc,uiEvents,exit,nativePostflight}.
 * aclPackets is the ordered raw packet list from events' observer-frame entries.
 * Clock attestation is result.clock; only events.monotonicNs and Main parentNs are arithmetic inputs.
 */
export function evaluate(input={}){
 const missing=new Set(),coverage={capturedEvents:0,preparedJobs:0,registeredJobs:0,ordinaryJobs:0,mineruJobs:0,materialCount:0,observerRoles:0,complete:false};
 const measurements=[];
 const fail=code=>missing.add(code),need=(condition,code)=>{if(!condition)fail(code);return !!condition;};
 try{
  const events=arr(input.events),b=input.bindings??{},ui=input.uiReceipt??{},result=b.result??{},config=b.config??{},admission=b.admission??{};
  coverage.capturedEvents=events.length;
  need(events.length>0,'CAPTURE_EMPTY');
  need(b.captureDiagnostics?.complete===true&&b.captureDiagnostics.faults&&Object.keys(b.captureDiagnostics.faults).length===0&&result.captureComplete===true,'CAPTURE_INCOMPLETE_OR_FAULT');
  need(result.clock?.source==='process.hrtime.bigint'&&result.clock?.process==='electron-main','CLOCK_SOURCE');
  let previous=-1n,sequence=0;const bySequence=new Map();
  for(const e of events){const time=ns(e.monotonicNs);need(time!==null&&time>=previous,'CLOCK_MONOTONIC');if(time!==null)previous=time;need(Number.isSafeInteger(e.sequence)&&e.sequence===sequence+1,'CAPTURE_SEQUENCE');sequence=e.sequence;bySequence.set(e.sequence,e);need(['ordinary','mineru'].includes(e.role),'CAPTURE_ROLE');if(e.kind!=='observer-frame')need(typeof e.transportId==='string'&&Number.isSafeInteger(e.pid)&&e.pid>0,'CAPTURE_NATIVE_IDENTITY');if(e.kind==='stdout-frame')need(e.packet?.type!=='error'&&e.packet?.event!=='failed','NATIVE_ERROR');if(e.packet?.jobId!==undefined)need(e.jobId===e.packet.jobId,'CAPTURE_JOB_IDENTITY');}
  need(config.scope===SCOPE&&result.scope===SCOPE&&config.sourceCommit===SOURCE&&result.sourceCommit===SOURCE&&admission.sourceCommit===SOURCE&&admission.status==='STATIC_ADMISSION_ONLY','BINDING_SOURCE_SCOPE');
  need(pin(config.runtimeReceipt)&&pin(config.buildReceipt),'BINDING_STATIC_REFERENCES');
  const runtime=admission.runtimeReceipt??{},build=admission.buildReceipt??{};
  need(runtime.status==='RUNTIME_INPUTS_FULL_RAW_VERIFIED_FOR_DIAGNOSTIC_ONLY'&&runtime.sourceCommit===SOURCE&&runtime.targetRoot===config.sourceRoot&&runtime.files===30144&&runtime.bytes===6120074386&&runtime.pins99===99,'BINDING_RUNTIME');
  need(build.status==='SOURCE_NATIVE_AND_PRODUCTION_BUILT_FOR_DIAGNOSTIC_ONLY'&&build.sourceCommit===SOURCE&&build.sourceRoot===config.sourceRoot&&build.nativeExitCode===0&&build.productionExitCode===0,'BINDING_BUILD');
  const claim=b.claim??{};
  need(claim.attempt===1&&claim.scope===SCOPE&&claim.sourceCommit===SOURCE&&sha(claim.configSha)&&claim.configSha===result.configSha&&win32.isAbsolute(claim.configPath??'')&&typeof claim.claimedAt==='string'&&Number.isFinite(Date.parse(claim.claimedAt)),'ATTEMPT_BINDING');
  need(result.finished===true&&result.unsafeClosure===false&&Array.isArray(result.faults)&&result.faults.length===0&&b.exit?.exitCode===0&&b.exit.signal===null&&b.exit.error===null,'CLOSURE_INCOMPLETE_OR_FAULT');
  need(result.rawObserverComplete===true,'OBSERVER_RAW_INCOMPLETE');
  need(b.nativePostflight?.complete===true&&b.nativePostflight.error===null&&['','[]'].includes(b.nativePostflight.raw),'POSTFLIGHT_INCOMPLETE_OR_RESIDUAL');
  const post=b.postchecks??{};
  need(result.postchecksComplete===true&&post.complete===true&&Array.isArray(post.leaseNames)&&post.leaseNames.length===0&&Array.isArray(post.audit?.names)&&!post.audit.names.some(x=>/\.path-lease/.test(x))&&Array.isArray(post.sidecarRuntime?.names)&&post.sidecarRuntime.names.length===0&&Array.isArray(post.mineruRuntime?.names)&&post.mineruRuntime.names.length===0,'POSTCHECK_INCOMPLETE_OR_RESIDUAL');
  const docs=arr(ui.importedDocuments),materials=arr(admission.materials);coverage.materialCount=docs.length;
  need(materials.length===4&&docs.length===4&&unique(docs.map(d=>d.materialId)),'MATERIAL_COUNT');
  for(const [name,bytes,hash] of FIXED){need(materials.filter(m=>m.name===name&&m.bytes===bytes&&m.rawSha256===hash&&win32.basename(m.path??'')===name).length===1&&docs.filter(d=>d.name===name&&d.bytes===bytes&&d.sha256===hash).length===1,'MATERIAL_FIXED_SOURCE:'+name);}
  const ids=docs.map(d=>d.materialId),dom=arr(ui.domMaterialIds),submitted=arr(ui.submittedMaterialIds);
  need(ui.schemaVersion===1&&ui.clickCount===1&&ui.requestCount===1&&ui.mode==='auto'&&ui.readyBeforeClick===true&&ui.workspaceId&&ui.batchId&&ui.productTimeoutMs===840000&&dom.length===4&&unique(dom)&&same(dom,submitted)&&same(arr(ui.importMaterialIds),ids)&&ids.every(id=>dom.includes(id)),'UI_ORDER_OR_SINGLE_BATCH');
  need(arr(ui.selectionPaths).length===4&&unique(arr(ui.selectionPaths))&&FIXED.every(([name])=>arr(ui.selectionPaths).filter(p=>win32.basename(p)===name).length===1),'UI_SELECTION_MEMBERSHIP');
  for(const [label,rows] of [['importDom',ui.importDom],['recognitionDom',ui.recognitionDom]])need(arr(rows).length===4&&unique(arr(rows).map(x=>x.materialId))&&arr(rows).every(row=>docs.some(d=>d.materialId===row.materialId&&d.name===row.name&&d.sha256===row.sha256))&&(label!=='recognitionDom'||same(rows.map(x=>x.materialId),dom)),'UI_DOM_BINDING:'+label);
  const ipc=arr(b.ipc),requests=ipc.filter(x=>x.kind==='request'&&x.value?.action==='route-batch'),clicks=arr(b.uiEvents).filter(x=>x.kind==='ui-click'&&x.action==='parse-pending'),readies=arr(b.uiEvents).filter(x=>x.kind==='ready-before-click');
  need(requests.length===1&&clicks.length===1&&readies.length===1,'UI_RAW_SINGLE_BATCH');
  const request=requests[0],click=clicks[0],ready=readies[0];
  const imports=ipc.filter(x=>x.kind==='reply'&&x.action==='import-files'&&x.value?.ok);
  need(imports.length===1&&same(imports[0].value?.imports?.documents,docs),'UI_IMPORT_IPC');
  const selections=arr(b.uiEvents).filter(x=>x.kind==='file-dialog-selection'&&x.title==='选择要安全导入的案件材料'),importDoms=arr(b.uiEvents).filter(x=>x.kind==='import-dom');
  need(selections.length===1&&same(selections[0].paths,ui.selectionPaths),'UI_RAW_SELECTION');
  need(importDoms.length===1&&same(importDoms[0].rows,ui.importDom)&&same(ready?.snapshot?.recognitionRows,ui.recognitionDom),'UI_RAW_DOM');
  need(request?.value?.requestId===ui.batchId&&request?.value?.workspaceId===ui.workspaceId&&request?.value?.mode==='auto'&&request?.value?.timeoutMs===840000&&same(request?.value?.materialIds,submitted),'UI_IPC_BINDING');
  need(ns(click?.parentNs)!==null&&ns(ready?.parentNs)!==null&&ns(request?.parentNs)!==null&&ns(ready?.parentNs)<=ns(click?.parentNs)&&ns(ready?.parentNs)<=ns(request?.parentNs)&&ready?.snapshot?.parseEnabled===true&&ready?.snapshot?.recognitionBusy===false,'UI_READY_CLOCK');
  const terminal=ui.terminalBatch??{},items=arr(terminal.items),replies=ipc.filter(x=>x.kind==='reply'&&['route-batch','route-batch-status'].includes(x.action)&&x.value?.ok&&x.value.parsingBatch);
  need(terminal.batchId===ui.batchId&&terminal.workspaceId===ui.workspaceId&&['completed','failed','cancelled'].includes(terminal.state)&&same(items.map(i=>i.materialId),submitted)&&same(replies.at(-1)?.value?.parsingBatch,terminal),'UI_TERMINAL_BINDING');
  for(const item of items)need(['succeeded','failed','cancelled'].includes(item.state)&&item.route?.materialId===item.materialId&&item.route?.workspaceId===ui.workspaceId&&item.route?.mode==='auto'&&item.route?.status===item.state,'UI_ROUTE_RESULT:'+item.materialId);
  const rawRoutes=arr(post.routeRecords);
  need(rawRoutes.length===items.length,'SOURCE_ROUTE_RAW_COUNT');
  for(const item of items){
   const rows=rawRoutes.filter(r=>r.record?.materialId===item.materialId),row=rows[0],raw=Buffer.from(row?.rawBase64??'','base64');
   let decoded;try{decoded=JSON.parse(raw.toString('utf8'));}catch{}
   need(rows.length===1&&raw.toString('base64')===row?.rawBase64&&raw.length===row?.bytes&&createHash('sha256').update(raw).digest('hex')===row?.rawSha256&&same(decoded,row?.record),'SOURCE_ROUTE_RAW:'+item.materialId);
   const record=row?.record,doc=docs.find(d=>d.materialId===item.materialId);
   need(record&&doc&&record.sourceSha256===doc.sha256&&['workspaceId','materialId','routeJobId','mode','status','attempts'].every(k=>same(record[k],item.route?.[k]))&&(!record.sample||record.sample.sourceSha256===doc.sha256),'SOURCE_ROUTE_BINDING:'+item.materialId);
  }
  const observerEvents=events.filter(e=>e.kind==='observer-frame');
  need(Array.isArray(input.aclPackets)&&same(input.aclPackets,observerEvents.map(e=>e.packet)),'OBSERVER_PACKET_ARCHIVE');
  const observers=new Map();
  for(const role of ['ordinary','mineru']){
   const list=observerEvents.filter(e=>e.role===role),baseline=list.filter(e=>e.packet?.kind==='baseline'),ready=list.filter(e=>e.packet?.kind==='ready'),stopped=list.filter(e=>e.packet?.kind==='stopped');
   need(baseline.length===1&&ready.length===1&&stopped.length===1&&list[0]===baseline[0]&&list.at(-1)===stopped[0]&&baseline[0]?.sequence<ready[0]?.sequence&&ready[0]?.packet?.baselineSequence===baseline[0]?.packet?.sequence,'OBSERVER_LIFECYCLE:'+role);
   let packetSeq=0;
   for(const e of list){const p=e.packet??{};need(p.schema==='acl-roots-v1'&&p.role===role&&p.root===config.aclRoots?.[role]&&p.sequence===++packetSeq,'OBSERVER_IDENTITY_SEQUENCE:'+role);need(['baseline','ready','notification','checkpoint','stopped'].includes(p.kind),'OBSERVER_PACKET_ERROR:'+role);if(p.kind!=='ready')need(validDacl(p),'OBSERVER_DACL:'+role);}
   if(baseline.length===1&&ready.length===1&&stopped.length===1)coverage.observerRoles++;
   observers.set(role,{list,baseline:baseline[0],ready:ready[0],stopped:stopped[0]});
  }
  // Freeze the complete candidate set BEFORE any duration computation: all prepared jobs,
  // ordered by capture sequence. Pair every ordinary job with every MinerU job in that order.
  const prepared=events.filter(e=>e.kind==='stdout-frame'&&e.packet?.event==='prepared'),registered=arr(b.registrations?.items);
  need(unique(prepared.map(e=>[e.role,e.transportId,e.pid].join('|'))),'NATIVE_TRANSPORT_REUSED');
  coverage.preparedJobs=prepared.length;coverage.registeredJobs=registered.length;
  need(b.registrations?.policy===POLICY&&registered.length===prepared.length&&prepared.length>0&&unique(prepared.map(key))&&unique(prepared.map(e=>e.packet.sid)),'REGISTRATION_COMPLETE');
  const jobs=prepared.map((p,index)=>{
   const reg=registered[index],time=ns(p.monotonicNs);
   need(reg&&reg.role===p.role&&reg.jobId===p.jobId&&reg.sid===p.packet.sid&&/^S-1-15-2-\d+(?:-\d+)*$/.test(reg.sid)&&reg.transportId===p.transportId&&reg.pid===p.pid&&reg.preparedSequence===p.sequence&&reg.parentPreparedNs===p.monotonicNs&&ns(reg.registeredAtNs)!==null&&time!==null&&ns(reg.registeredAtNs)>=time,'REGISTRATION_IDENTITY:'+p.jobId);
   return {p,reg,id:p.jobId,role:p.role,events:events.filter(e=>identity(e,p)&&(e.jobId===p.jobId||e.packet?.jobId===p.jobId))};
  });
  const command=(job,type)=>{
   const entries=job.events.filter(e=>e.kind==='command-accepted'&&e.packet?.type===type);if(!need(entries.length===1,'COMMAND_COUNT:'+job.id+':'+type))return null;
   const accepted=entries[0],call=bySequence.get(accepted.writeCallSequence),returns=events.filter(e=>e.kind==='stdin-write-return'&&e.writeCallSequence===accepted.writeCallSequence&&identity(e,accepted));
   if(!need(call?.kind==='stdin-write-call'&&identity(call,accepted)&&call.sequence<accepted.sequence&&returns.length===1&&returns[0].sequence>call.sequence&&returns[0].sequence<accepted.sequence&&typeof returns[0].packet?.returnValue==='boolean'&&!returns[0].packet?.threw,'COMMAND_WRITE_REFERENCE:'+job.id+':'+type))return null;
   return {call,accepted};
  };
  for(const job of jobs){
   job.prepare=command(job,'host.prepare');job.cleanup=command(job,'host.cleanup');job.request=command(job,'request');
   const one=type=>{const rows=job.events.filter(e=>e.kind==='stdout-frame'&&e.packet?.event===type);need(rows.length===1,'CLEANUP_EVENT:'+job.id+':'+type);return rows[0];};
   job.exited=one('exited');job.cleaned=one('cleaned');
   need(job.exited?.packet?.treeReaped===true&&job.exited.packet.exitCode===0&&job.cleaned?.packet?.runtimeAclRemoved===true&&job.cleaned.packet.profileDeleted===true,'CLEANUP_FLAGS:'+job.id);
   need(job.prepare?.call.sequence<job.p.sequence&&job.exited?.sequence<job.cleanup?.call.sequence&&job.cleanup?.call.sequence<job.cleaned?.sequence,'CLEANUP_LIFECYCLE:'+job.id);
   const spawn=events.filter(e=>e.kind==='spawn'&&identity(e,job.p)),close=events.filter(e=>e.kind==='host-close'&&identity(e,job.p));
   need(spawn.length===1&&spawn[0].sequence<job.prepare?.call.sequence&&close.length===1&&close[0].sequence>job.cleaned?.sequence&&close[0].packet?.exitCode===0&&close[0].packet?.signal===null,'CLOSURE_NATIVE:'+job.id);
   const r=job.request?.accepted?.packet,results=job.events.filter(e=>e.kind==='stdout-frame'&&e.packet?.type==='result'),doc=docs.find(d=>d.sha256===r?.params?.sourceSha256);job.materialId=doc?.materialId;
   need(doc&&r.caseId===ui.workspaceId&&typeof r.params?.inputPath==='string'&&results.length===1&&results[0].packet.result?.sourceSha256===doc.sha256&&results[0].packet.requestId===r.requestId&&results[0].packet.caseId===r.caseId,'SOURCE_NATIVE_REQUEST_RESULT:'+job.id);
   need(job.p.sequence<job.request?.call.sequence&&job.request?.accepted.sequence<results[0]?.sequence&&results[0]?.sequence<job.exited?.sequence,'SOURCE_NATIVE_ORDER:'+job.id);
   need(job.role==='mineru'?r?.method==='mineru.ocr':['document.convert','document.pdf-sample'].includes(r?.method),'SOURCE_NATIVE_METHOD:'+job.id);
   const routes=items.filter(i=>arr(i.route?.attempts).some(a=>a.jobId===job.id));
   const attempts=routes.flatMap(i=>arr(i.route?.attempts).filter(a=>a.jobId===job.id));
   const expectedEngine=job.role==='mineru'?'mineru':'markitdown',expectedVersion=job.role==='mineru'?'3.4.5':'0.1.7';
   need(attempts.length===0||attempts.length===1&&attempts[0].engine===expectedEngine&&attempts[0].engineVersion===expectedVersion,'SOURCE_ROUTE_ENGINE:'+job.id);
   need(doc&&(routes.length===1&&routes[0].materialId===doc.materialId&&r?.method!=='document.pdf-sample'||routes.length===0&&job.role==='ordinary'&&r?.method==='document.pdf-sample'&&doc.extension==='.pdf'),'SOURCE_ROUTE_JOB:'+job.id);
   const o=observers.get(job.role),prepareTime=ns(job.prepare?.call.monotonicNs);
   need(o?.baseline&&o?.ready&&prepareTime!==null&&ns(o.baseline.monotonicNs)!==null&&ns(o.ready.monotonicNs)!==null&&ns(o.ready.monotonicNs)<prepareTime&&ns(o.ready.monotonicNs)<ns(click?.parentNs),'OBSERVER_READY_BEFORE_PREPARE:'+job.id);
   need(o?.baseline&&!hasSid(o.baseline.packet,job.p.packet.sid),'FRESH_SID_BASELINE:'+job.id);
   job.firstAce=o?.list.find(e=>['notification','checkpoint'].includes(e.packet?.kind)&&allows(e.packet,job.p.packet.sid));
   need(job.firstAce&&prepareTime!==null&&ns(job.firstAce.monotonicNs)!==null&&ns(job.firstAce.monotonicNs)>=prepareTime,'FIRST_ACE:'+job.id);
   need(o?.stopped&&job.cleaned&&o.stopped.sequence>job.cleaned.sequence&&!hasSid(o.stopped.packet,job.p.packet.sid),'FINAL_ACL:'+job.id);
  }
  const commands=events.filter(e=>e.kind==='command-accepted'&&e.packet?.type==='host.prepare');need(commands.length===jobs.length&&commands.every(e=>jobs.some(j=>key(j.p)===key(e))),'REGISTRATION_ALL_PREPARES');
  for(const item of items)for(const attempt of arr(item.route?.attempts))if(attempt.jobId!==null)need(jobs.some(j=>j.id===attempt.jobId&&j.materialId===item.materialId),'SOURCE_ROUTE_ATTEMPT:'+attempt.jobId);
  for(const doc of docs)need(jobs.some(j=>j.materialId===doc.materialId),'SOURCE_MATERIAL_COVERAGE:'+doc.materialId);
  const ordinary=jobs.filter(j=>j.role==='ordinary'),mineru=jobs.filter(j=>j.role==='mineru');coverage.ordinaryJobs=ordinary.length;coverage.mineruJobs=mineru.length;need(ordinary.length>0&&mineru.length>0,'PAIR_ROLE_COVERAGE');
  for(const o of ordinary)for(const m of mineru){
   const values=[o.exited,o.cleanup?.call,o.cleaned,m.prepare?.call,m.p,o.firstAce,m.firstAce].map(e=>ns(e?.monotonicNs));
   if(values.some(t=>t===null))continue;
   const [exit,cleanup,cleaned,prepare,prepared,oAce,mAce]=values,d1=cleaned-exit,d2=cleaned-cleanup;
   const withinStrictBounds=d1>30000000000n&&d1<120000000000n&&d2>30000000000n&&d2<120000000000n;
   const conjunction=prepare<=cleanup&&cleanup<prepared&&prepared<=cleaned,firstAceBeforeCleanup=oAce<cleanup&&mAce<cleanup;
   measurements.push({ordinaryJobId:o.id,mineruJobId:m.id,ordinarySid:o.p.packet.sid,mineruSid:m.p.packet.sid,ordinaryTransportId:o.p.transportId,mineruTransportId:m.p.transportId,exitToCleanedNs:String(d1),cleanupSendToCleanedNs:String(d2),exitToCleanedMs:Number(d1)/1e6,cleanupSendToCleanedMs:Number(d2)/1e6,withinStrictBounds,conjunction,firstAceBeforeCleanup,predicateObserved:withinStrictBounds&&conjunction&&firstAceBeforeCleanup,sequence:{ordinaryExited:o.exited.sequence,ordinaryCleanupWrite:o.cleanup.call.sequence,ordinaryCleanupAccepted:o.cleanup.accepted.sequence,ordinaryCleaned:o.cleaned.sequence,mineruPrepareWrite:m.prepare.call.sequence,mineruPrepareAccepted:m.prepare.accepted.sequence,mineruPrepared:m.p.sequence,ordinaryFirstAce:o.firstAce.sequence,mineruFirstAce:m.firstAce.sequence}});
  }
 }catch{fail('INVALID_INPUT_SHAPE');}
 coverage.complete=missing.size===0;
 return {schema:'wb08-batch-observation-evaluation-v1',diagnosticOnly:true,coverage,measurements,missingEvidence:[...missing],corePredicateObserved:coverage.complete&&measurements.some(m=>m.predicateObserved),GPassed:false,full:false,WB08:false,WB09:false};
}




