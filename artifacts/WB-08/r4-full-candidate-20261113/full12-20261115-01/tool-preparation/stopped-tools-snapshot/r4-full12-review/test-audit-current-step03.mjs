import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {formatBytes,recordBytes,CASE_RESOURCE_KEYS} from '../paddle-build/paddle-20261115-05/source/desktop/shared/activation-contract.ts';
import {buildContainer,containerBytes,canonicalJson} from '../paddle-build/paddle-20261115-05/source/desktop/electron/case/commit-container.ts';
import {buildGenerationRow,settledGenerationRow,serializeGenerationRow} from '../paddle-build/paddle-20261115-05/source/desktop/electron/case/generation-ledger.ts';
import {sensitiveCategoryCatalog,SENSITIVE_FOLDING_VERSION} from '../paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
const hash=b=>createHash('sha256').update(b).digest('hex');
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ws=uuid(12),epoch=uuid(13),caseRoot=`C:\\Cases\\${ws}`,publishRoot='C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第12次\\正例\\02_Agent脱敏材料';
const run='full12-20261115-01',state=path.win32.join(caseRoot,'04_审计与恢复','state-v2');
const pack=value=>Buffer.from(JSON.stringify(value)+'\n');
function source(p,bytes,extra={}){return {path:p,bytes:bytes.length,sha256:hash(bytes),base64:bytes.toString('base64'),stable:true,readComplete:true,...extra};}
function fixture(){
 const anchor=Buffer.from(formatBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,rootRole:'case',resourceKeys:[...CASE_RESOURCE_KEYS]}));
 const proof={status:'PASS',workspace:{workspaceId:ws,caseRoot,publishRoot},materials:Array.from({length:6},(_,i)=>({materialId:uuid(100+i),name:`${i}.txt`,storedSha256:hash(`raw${i}`),sourceSha256:hash(`raw${i}`),storedBytes:4,sourceBytes:4,status:'PASS'}))};
 const proofBytes=pack(proof);
 const settled={run,workspaceId:ws,caseRoot,publishRoot,parseRoot:path.win32.join(caseRoot,'02_解析中间产物'),complete:true,errors:[],missing:[],unboundRoutes:[],materials:[],
   binding:source('C:\\R12\\step01-materials.json',proofBytes),sources:[]};
 for(const [i,material]of proof.materials.entries()){
   const routeJobId=uuid(200+i),jobId=uuid(300+i),text=`合成😀第${i}份\r\n`,bytes=Buffer.from(text);
   const route={schemaVersion:1,policyVersion:'pdf-route-v1',workspaceId:ws,materialId:material.materialId,routeJobId,
     completedAt:'2026-11-15T12:00:00.000Z',durationMs:10,mode:'force-markitdown',attempts:[{engine:'markitdown',engineVersion:'0.1.7',durationMs:9,status:'succeeded',jobId}],
     status:'succeeded',finalEngine:'markitdown',productionReady:false,sourceSha256:material.storedSha256,sample:null,
     artifact:{jobId,output:'document.md',sha256:hash(bytes),bytes:bytes.length}};
   settled.materials.push({materialId:material.materialId,sourceSha256:material.storedSha256,routes:[{routeJobId}]});
   settled.sources.push(source(path.win32.join(settled.parseRoot,routeJobId,'route.json'),pack(route),{kind:'route',materialId:material.materialId,jobId:routeJobId}));
   settled.sources.push(source(path.win32.join(settled.parseRoot,jobId,'document.md'),bytes,{kind:'document.md',materialId:material.materialId,jobId}));
 }
 const capture={run,workspaceId:ws,caseRoot,publishRoot,complete:true,errors:[],missing:[],sources:[source(path.win32.join(caseRoot,'storage-format.v2.json'),anchor),
   source(path.win32.join(state,'.idempotency.v2.jsonl'),Buffer.alloc(0)),source(path.win32.join(state,'.idempotency.append.v2.jsonl'),Buffer.alloc(0))],directories:[]};
 for(const resource of ['policy','scan','resolve'])for(const type of ['successors','objects'])capture.directories.push({path:path.win32.join(state,resource,type),present:true,entries:[],error:null});
 return {capture,settled,proofBytes};
}
function addScan(f,policyDigest){
 const documents=f.settled.sources.filter(s=>s.kind==='document.md').map(s=>{const text=Buffer.from(s.base64,'base64').toString('utf8');return{documentId:s.materialId,textSha256:hash(text),textLength:[...text].length,findings:[],stats:{findingCount:0,verifiedCount:0,unverifiedCount:0,supersededCount:0,supersededByCategory:{},vetoedCount:0,vetoedByCategory:{},nestedCount:0,nestedTruncated:false,overlapCount:0,nestedCandidates:[],byCategory:{}}};});
 const policy={policyVersion:sensitiveCategoryCatalog.policyVersion,enabled:sensitiveCategoryCatalog.categories.map(c=>c.id)};
 const receipt={ruleSetVersion:sensitiveCategoryCatalog.ruleSetVersion,policyVersion:policy.policyVersion,foldingVersion:SENSITIVE_FOLDING_VERSION,enabled:policy.enabled,disabled:[],documents};
 const payload={...receipt,policyDigest:policyDigest??hash(canonicalJson(policy))};
 const operationId=uuid(401),generationId=uuid(402),token=uuid(403),requestDigest='a'.repeat(64),inputDigest='b'.repeat(64);
 const container=buildContainer({action:'scan.run',operationId,requestDigest,inputDigest,preStateDigest:null,resultPayload:payload,payload:receipt,stableDigest:hash(canonicalJson(payload))});
 const bytes=containerBytes(container),anchor=Buffer.from(f.capture.sources[0].base64,'base64'),predecessorDigest=hash(`WB05-GENESIS\n${hash(anchor)}\nscan`);
 const record={schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,resourceKey:'scan',sequence:1,predecessorDigest,operationId,tokenDigest:hash(token),requestDigest,object:{kind:'container',generationId,bytes:bytes.length,sha256:hash(bytes),containerAction:'scan.run'}};
 const activation=Buffer.from(recordBytes(record));
 const objectPath=path.win32.join(state,'scan','objects',generationId,'container.json'),activationPath=path.win32.join(state,'scan','successors',`next-${predecessorDigest}.json`);
 f.capture.sources.push(source(objectPath,bytes),source(activationPath,activation));
 f.capture.directories.find(d=>d.path===path.win32.dirname(activationPath)).entries.push({name:path.win32.basename(activationPath),isDirectory:false});
 f.capture.directories.find(d=>d.path===path.win32.join(state,'scan','objects')).entries.push({name:generationId,isDirectory:true});
 const binding={workspaceId:ws,epochId:epoch,resourceKey:'scan',predecessorDigest,operationId,generationId,tokenDigest:record.tokenDigest,requestDigest,objectSha256:hash(bytes),objectBytes:bytes.length};
 const pending=buildGenerationRow({schemaVersion:3,protocol:'wb05-activation-v2',seq:1,token,workspaceId:ws,action:'scan.run',operationId,requestDigest,inputDigest,preStateDigest:null,preStateBytes:null,commitKind:'replace',intendedWriteBytes:bytes.length,intendedWriteDigest:hash(bytes),acceptedResult:{},state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:uuid(404),startedAt:'2026-11-15T12:00:00.000Z',settledAt:null,activationDigest:null,binding});
 const ledger=Buffer.from(serializeGenerationRow(pending)+serializeGenerationRow(settledGenerationRow(pending,2,{headDigest:hash(activation),bytes})));
 f.capture.sources[1]=source(path.win32.join(state,'.idempotency.v2.jsonl'),ledger);
 return f;
}
let api={};try{api=await import('./audit-current-step03.mjs');}catch(error){if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;}
function audit(f){assert.equal(typeof api.auditCurrentStep03,'function','new immutable host audit must exist');return api.auditCurrentStep03({captureBytes:pack(f.capture),settledBytes:pack(f.settled),proofBytes:f.proofBytes,paths:{capture:'capture.json',settled:'settled.json',proof:'step01.json'}});}
test('verified new case derives None from anchor and explicit empty directory coverage, never a supplied flag',()=>{const r=audit(fixture());assert.equal(r.status,'FACTS_ONLY');assert.equal(r.resources.scan.kind,'none');assert.equal(r.resources.resolve.kind,'none');assert.equal(r.sourceBindings.length,6);assert.equal(r.step3Pass,false);assert.equal(r.currentScanProof,null);});
test('active current scan derives freshness from default policy and independent parsed Unicode text',()=>{const r=audit(addScan(fixture()));assert.equal(r.currentScanProof.status,'CURRENT_SCAN_VALID');assert.equal(r.currentScanProof.valid,true);assert.equal(r.guardFacts.scanView.stale,false);assert.equal(r.currentScanProof.sourceBindings[0].textLength,8);assert.equal(r.resources.resolve.kind,'none');});
test('stale policy binding is a fact and cannot emit current-scan proof',()=>{const r=audit(addScan(fixture(),'f'.repeat(64)));assert.equal(r.guardFacts.scanView.stale,true);assert.equal(r.currentScanProof,null);});
test('missing directory coverage cannot become None',()=>{const f=fixture();f.capture.directories=[];assert.throws(()=>audit(f),/COVERAGE/);});
test('tampered or unstable captured bytes block',()=>{for(const change of [f=>f.capture.sources[0].sha256='0'.repeat(64),f=>f.settled.sources[0].stable=false]){const f=fixture();change(f);assert.throws(()=>audit(f),/SOURCE/);}});
test('orphan container, broken successor name and un-settled ledger never become None/current',()=>{
 const orphan=fixture();orphan.capture.sources.push(source(path.win32.join(state,'resolve','objects',uuid(999),'container.json'),pack({})));assert.throws(()=>audit(orphan),/ORPHAN|COVERAGE/);
 const broken=addScan(fixture());const s=broken.capture.sources.find(x=>x.path.includes('next-'));s.path=s.path.replace(/next-[a-f0-9]{64}/,'next-'+'0'.repeat(64));assert.throws(()=>audit(broken),/CHAIN|COVERAGE/);
 const pending=addScan(fixture());const bytes=Buffer.from(pending.capture.sources[1].base64,'base64');pending.capture.sources[1]=source(pending.capture.sources[1].path,Buffer.from(bytes.toString('utf8').split('\n')[0]+'\n'));assert.throws(()=>audit(pending),/PENDING/);
});
test('wrong case, source-material binding and later failed route block',()=>{
 const wrong=fixture();wrong.capture.workspaceId=uuid(99);assert.throws(()=>audit(wrong),/BINDING/);
 const binding=fixture();const route=binding.settled.sources.find(s=>s.kind==='route');const data=JSON.parse(Buffer.from(route.base64,'base64'));data.sourceSha256='d'.repeat(64);Object.assign(route,source(route.path,pack(data)));assert.throws(()=>audit(binding),/ROUTE/);
 const failed=fixture();const first=failed.settled.sources.find(s=>s.kind==='route');const data2=JSON.parse(Buffer.from(first.base64,'base64'));data2.completedAt='2026-11-15T13:00:00.000Z';data2.routeJobId=uuid(900);data2.status='failed';data2.finalEngine=null;data2.errorCode='TIMEOUT';data2.failureStage='attempt';delete data2.artifact;data2.attempts=[{...data2.attempts[0],status:'failed',errorCode:'TIMEOUT'}];failed.settled.sources.push(source(path.win32.join(failed.settled.parseRoot,data2.routeJobId,'route.json'),pack(data2),{kind:'route',materialId:data2.materialId,jobId:data2.routeJobId}));assert.throws(()=>audit(failed),/ROUTE/);
});
