import {createHash} from 'node:crypto';
import path from 'node:path';
import {formatBytes,recordBytes,CASE_RESOURCE_KEYS} from '../../../.task-work/paddle-build/paddle-20261115-05/source/desktop/shared/activation-contract.ts';
import {buildContainer,containerBytes,canonicalJson} from '../../../.task-work/paddle-build/paddle-20261115-05/source/desktop/electron/case/commit-container.ts';
import {buildGenerationRow,settledGenerationRow,serializeGenerationRow} from '../../../.task-work/paddle-build/paddle-20261115-05/source/desktop/electron/case/generation-ledger.ts';
import {sensitiveCategoryCatalog,SENSITIVE_FOLDING_VERSION} from '../../../.task-work/paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
const hash=b=>createHash('sha256').update(b).digest('hex');
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ws=uuid(12),epoch=uuid(13),caseRoot=`C:\\Cases\\${ws}`,publishRoot='C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第17次\\正例\\02_Agent脱敏材料';
const run='full17-20261116-01',state=path.win32.join(caseRoot,'04_审计与恢复','state-v2');
const pack=value=>Buffer.from(JSON.stringify(value)+'\n');
function source(p,bytes,extra={}){return {path:p,bytes:bytes.length,sha256:hash(bytes),base64:bytes.toString('base64'),stable:true,readComplete:true,...extra};}
function fixture(){
 const anchor=Buffer.from(formatBytes({schemaVersion:2,protocol:'wb05-activation-v2',workspaceId:ws,epochId:epoch,rootRole:'case',resourceKeys:[...CASE_RESOURCE_KEYS]}));
 const proof={status:'PASS',workspace:{workspaceId:ws,caseRoot,publishRoot},materials:Array.from({length:6},(_,i)=>({materialId:uuid(100+i),name:`${i}.txt`,storedSha256:hash(`raw${i}`),sourceSha256:hash(`raw${i}`),storedBytes:4,sourceBytes:4,status:'PASS'}))};
 const proofBytes=pack(proof);
 const settled={run,workspaceId:ws,caseRoot,publishRoot,parseRoot:path.win32.join(caseRoot,'02_解析中间产物'),complete:true,errors:[],missing:[],unboundRoutes:[],materials:[],
   binding:source('C:\\R16\\step01-materials.json',proofBytes),sources:[]};
 for(const [i,material]of proof.materials.entries()){
   const routeJobId=uuid(200+i),jobId=uuid(300+i),text=i===0?'被告人张三😀\r\n':`合成😀第${i}份\r\n`,bytes=Buffer.from(text);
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
 for(const resource of ['policy','scan','resolve'])for(const type of ['successors','objects'])capture.directories.push({path:path.win32.join(state,resource,type),present:true,entries:[],enumerationComplete:true,error:null});
 const product={mainPid:7100,startedUtc:'2026-11-16T14:00:00.000Z',exe:'C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\runtime\\electron\\electron.exe',entry:'C:\\PaddleCandidate-05\\CaseRedactor-Paddle\\start-portable.cmd',identity:'DESKTOP-NTBK127\\小李',session:1};
 proof.product=product;proof.workspace.createdAt='2026-11-16T14:01:00.000Z';
 const reboundProof=pack(proof);settled.binding=source('C:\\R17\\step01-materials.json',reboundProof);
 capture.live={pid:product.mainPid,uiPid:product.mainPid,startedUtc:product.startedUtc,exe:product.exe,identity:product.identity,session:1,elevated:false};
 for(const p of [path.win32.join(caseRoot,'04_审计与恢复'),path.win32.join(caseRoot,'00_任务配置')])capture.directories.push({path:p,present:true,entries:[],enumerationComplete:true,error:null});
 return {capture,settled,proofBytes:reboundProof};
}
function addScan(f,policyDigest){
 const documents=f.settled.sources.filter(s=>s.kind==='document.md').map(s=>{const text=Buffer.from(s.base64,'base64').toString('utf8');return{documentId:s.materialId,textSha256:hash(text),textLength:[...text].length,findings:[],stats:{findingCount:0,verifiedCount:0,unverifiedCount:0,supersededCount:0,supersededByCategory:{},vetoedCount:0,vetoedByCategory:{},nestedCount:0,nestedTruncated:false,overlapCount:0,nestedCandidates:[],byCategory:{}}};});
 if(f.oneFinding){documents[0].findings=[{categoryId:'name',confidencePermille:880,contextAfter:'😀\r\n',contextBefore:'被告人',end:5,evidence:{checksum:'not-applicable',context:'confirmed',date:'not-applicable',fold:'none',lexicon:'valid',plan:'not-applicable',structure:'valid'},length:2,ruleId:'name:name-role',start:3,suggestedToken:'【姓名1】',text:'张三',variant:'name-role',verified:true}];Object.assign(documents[0].stats,{findingCount:1,verifiedCount:1,byCategory:{name:1}});}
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
 f.capture.directories.find(d=>d.path===path.win32.dirname(activationPath)).entries.push({name:path.win32.basename(activationPath),isDirectory:false,reparse:false});
 f.capture.directories.find(d=>d.path===path.win32.join(state,'scan','objects')).entries.push({name:generationId,isDirectory:true,reparse:false});
 const binding={workspaceId:ws,epochId:epoch,resourceKey:'scan',predecessorDigest,operationId,generationId,tokenDigest:record.tokenDigest,requestDigest,objectSha256:hash(bytes),objectBytes:bytes.length};
 const pending=buildGenerationRow({schemaVersion:3,protocol:'wb05-activation-v2',seq:1,token,workspaceId:ws,action:'scan.run',operationId,requestDigest,inputDigest,preStateDigest:null,preStateBytes:null,commitKind:'replace',intendedWriteBytes:bytes.length,intendedWriteDigest:hash(bytes),acceptedResult:{},state:'pending',artifactBytes:null,artifactDigest:null,resultPayload:{},stableDigest:null,requestId:uuid(404),startedAt:'2026-11-15T12:00:00.000Z',settledAt:null,activationDigest:null,binding});
 const ledger=Buffer.from(serializeGenerationRow(pending)+serializeGenerationRow(settledGenerationRow(pending,2,{headDigest:hash(activation),bytes})));
 f.capture.sources[1]=source(path.win32.join(state,'.idempotency.v2.jsonl'),ledger);
 return f;
}

export {fixture,addScan,source,hash,pack,uuid,ws,epoch,caseRoot,publishRoot,state,run};
