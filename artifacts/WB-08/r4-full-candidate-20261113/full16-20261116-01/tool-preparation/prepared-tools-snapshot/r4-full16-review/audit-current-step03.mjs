// Immutable host audit only: no product/native broker/controller/IPC is invoked.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {parseFormat,parseActivation,ACTIVATION_MAX_CHAIN} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/activation-contract.ts';
import {verifyContainer,canonicalJson} from '../../paddle-build/paddle-20261115-05/source/desktop/electron/case/commit-container.ts';
import {parseGenerationLedger} from '../../paddle-build/paddle-20261115-05/source/desktop/electron/case/generation-ledger.ts';
import {strictJson} from '../../paddle-build/paddle-20261115-05/source/desktop/electron/ipc/strict-json.ts';
import {sensitiveCategoryCatalog,sensitivePolicySchema,caseScanReceiptSchema,sensitiveResolutionReceiptSchema} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
import {casePolicyWriteSchema,caseScanRunResultSchema} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/case-contract.ts';
import {routeRecordSchema,compareRouteSummaries} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/routing-contract.ts';
import {ocrDocumentSchema,ocrResultSchema} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/ocr-contract.ts';
import {uuidSchema} from '../../paddle-build/paddle-20261115-05/source/desktop/shared/ipc-contract.ts';
import {validateCurrentScan} from './step03-guard.mjs';
const run='full16-20261116-01',hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const norm=value=>path.win32.resolve(value).toLowerCase();
const json=bytes=>strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).replace(/^\uFEFF/,''));
const requireFact=(value,code)=>{if(!value)throw new Error(code);};
// Exact owning RouteRecordStore receipt schema, whose declaration is local to
// that module rather than exported. No routing/native service is instantiated.
const ocrCompletionSchema=z.strictObject({schemaVersion:z.literal(1),workspaceId:uuidSchema,materialId:uuidSchema,jobId:uuidSchema,result:ocrResultSchema});
function readSource(source,requireComplete=false){
 requireFact(source&&source.stable===true&&(!requireComplete||source.readComplete===true),'SOURCE_NOT_STABLE_OR_COMPLETE');
 requireFact(typeof source.base64==='string','SOURCE_BASE64_MISSING');
 const bytes=Buffer.from(source.base64,'base64');
 requireFact(bytes.toString('base64')===source.base64&&bytes.length===source.bytes&&hash(bytes)===source.sha256,'SOURCE_BYTE_BINDING_INVALID');
 return bytes;
}
function sourceMap(sources,root,requireComplete=false){
 requireFact(Array.isArray(sources),'SOURCE_LIST_MISSING');const map=new Map();
 for(const source of sources){const key=norm(source.path);requireFact(key.startsWith(norm(root)+'\\')&&!map.has(key),'SOURCE_PATH_OR_DUPLICATE');
   map.set(key,{...source,data:readSource(source,requireComplete)});}
 return map;
}
const required=(map,p,code='SOURCE_REQUIRED')=>{const value=map.get(norm(p));requireFact(value,code+':'+p);return value;};
function equalBindings(actual,wanted){return actual.length===6&&new Set(actual.map(d=>d.documentId)).size===6&&actual.every(a=>wanted.some(b=>a.documentId===b.documentId&&a.textLength===b.textLength&&a.textSha256===b.textSha256));}
// Python categories.resolve_policy returns category-catalog order while a stored
// policy schema permits another order. Compare the complete normalized sets.
const normalizedEnabled=enabled=>sensitiveCategoryCatalog.categories.map(c=>c.id).filter(id=>enabled.includes(id));

export function auditCurrentStep03({captureBytes,settledBytes,proofBytes,paths={capture:'capture.json',settled:'settled.json',proof:'step01.json'},compatibility=null,snapshotManifestBytes=null}){
 const legacy=compatibility!==null;
 if(legacy)requireFact(/^full(?:0?[1-9]|1[0-2])-\d{8}-\d{2}$/.test(compatibility.run)&&['legacy-capture','closed-snapshot'].includes(compatibility.kind),'COMPATIBILITY_MODE_INVALID');
 const auditedRun=legacy?compatibility.run:run,round=Number(/^full(\d+)-/.exec(auditedRun)[1]);
 const capture=json(captureBytes),settled=json(settledBytes),proof=json(proofBytes);
 const workspaceId=proof.workspace?.workspaceId,caseRoot=proof.workspace?.caseRoot,publishRoot=proof.workspace?.publishRoot;
 requireFact(proof.status==='PASS'&&proof.materials?.length===6&&new Set(proof.materials.map(m=>m.materialId)).size===6&&proof.materials.every(m=>m.status==='PASS'&&m.storedSha256===m.sourceSha256&&m.storedBytes===m.sourceBytes),'STEP01_PROOF_INVALID');
 requireFact(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(workspaceId),'WORKSPACE_BINDING_INVALID');
 requireFact(typeof caseRoot==='string'&&path.win32.basename(caseRoot)===workspaceId&&
   typeof publishRoot==='string'&&publishRoot.endsWith(`WB08虚拟机输出-R4-20261113-第${round}次\\正例\\02_Agent脱敏材料`),'ROUND13_OR_COMPAT_PATH_BINDING_INVALID');
 for(const report of [capture,settled])requireFact(report.workspaceId===workspaceId&&norm(report.caseRoot)===norm(caseRoot)&&
   norm(report.publishRoot)===norm(publishRoot)&&(!report.run||report.run===auditedRun),'CASE_BINDING_INVALID');
 requireFact(capture.complete===true&&Array.isArray(capture.errors)&&capture.errors.length===0,'CAPTURE_INCOMPLETE');
 requireFact(settled.run===auditedRun&&norm(settled.parseRoot)===norm(path.win32.join(caseRoot,'02_解析中间产物'))&&settled.complete===true&&settled.errors?.length===0&&settled.missing?.length===0&&settled.unboundRoutes?.length===0,'SETTLED_ROUTE_CAPTURE_INCOMPLETE');
 requireFact(readSource(settled.binding,true).equals(proofBytes),'STEP01_SETTLED_RAW_BINDING_INVALID');
 const saved=sourceMap(capture.sources,caseRoot),parsed=sourceMap(settled.sources,path.win32.join(caseRoot,'02_解析中间产物'),true);
 if(legacy&&compatibility.kind==='closed-snapshot'){
   requireFact(snapshotManifestBytes,'CLOSED_SNAPSHOT_MANIFEST_REQUIRED');const manifest=json(snapshotManifestBytes);
   const snapshot=manifest.newCaseSnapshot;
   requireFact(manifest.pass===true&&manifest.run===auditedRun&&snapshot?.source===caseRoot&&Array.isArray(snapshot.files)&&snapshot.files.length===saved.size&&
     snapshot.files.every(row=>typeof row.relativePath==='string'&&!path.win32.isAbsolute(row.relativePath)&&!row.relativePath.split(/[\\/]/).includes('..'))&&
     new Set(snapshot.files.map(row=>norm(path.win32.join(caseRoot,row.relativePath)))).size===saved.size,'CLOSED_SNAPSHOT_MANIFEST_BINDING');
   for(const row of snapshot.files){const actual=required(saved,path.win32.join(caseRoot,row.relativePath),'CLOSED_SNAPSHOT_FILE_REQUIRED');
     requireFact(row.sourceStable===true&&actual.sha256===row.sha256&&actual.bytes===row.bytes,'CLOSED_SNAPSHOT_FILE_BINDING');}
 }
 const anchor=required(saved,path.win32.join(caseRoot,'storage-format.v2.json'));
 const format=parseFormat(anchor.data);requireFact(format.workspaceId===workspaceId&&format.rootRole==='case','V2_ANCHOR_BINDING_INVALID');
 const state=path.win32.join(caseRoot,'04_审计与恢复','state-v2');
 const ledgerSource=required(saved,path.win32.join(state,'.idempotency.v2.jsonl'),'LEDGER_SOURCE_REQUIRED');
 const ledger=parseGenerationLedger(ledgerSource.data);
 const append=required(saved,path.win32.join(state,'.idempotency.append.v2.jsonl'),'LEDGER_SOURCE_REQUIRED');
 requireFact(append.data.length===0,'STEP03_APPEND_LEDGER_NOT_EMPTY');
 const lastByOperation=new Map();for(const row of ledger){requireFact(row.workspaceId===workspaceId&&row.binding.epochId===format.epochId,'LEDGER_CASE_BINDING');lastByOperation.set(row.operationId,row);}
 requireFact([...lastByOperation.values()].every(row=>row.state!=='pending'),'LEDGER_UNSETTLED_PENDING');
 function coverage(p){
   if(legacy){
     // Explicit historical audit only. These are derived file-list views, never
     // claimed as original live directory observations and never issue R16 proof.
     const prefix=norm(p)+'\\',entries=new Map();
     for(const source of saved.values())if(norm(source.path).startsWith(prefix)){
       const relative=source.path.slice(p.length+1).split(/[\\/]/);entries.set(relative[0],{name:relative[0],isDirectory:relative.length>1,reparse:false});
     }
     return [...entries.values()];
   }
   const matches=(capture.directories??[]).filter(d=>typeof d.path==='string'&&norm(d.path)===norm(p));
   requireFact(matches.length===1,'DIRECTORY_COVERAGE_MISSING_OR_DUPLICATE:'+p);const d=matches[0];
   requireFact(!d.error&&d.enumerationComplete===true&&Array.isArray(d.entries)&&new Set(d.entries.map(e=>e.name)).size===d.entries.length,'DIRECTORY_COVERAGE_INVALID:'+p);
   requireFact(d.entries.every(e=>e.reparse===false),'DIRECTORY_REPARSE_ENTRY:'+p);
   requireFact(d.present===true||(d.present===false&&d.absentReason==='NOT_FOUND'&&d.entries.length===0),'DIRECTORY_COVERAGE_UNKNOWN:'+p);
   return d.entries;
 }
 function resource(key){
   const root=path.win32.join(state,key),successors=coverage(path.win32.join(root,'successors')),objects=coverage(path.win32.join(root,'objects'));
   const successorNames=successors.map(e=>{requireFact(e.isDirectory===false&&/^next-[a-f0-9]{64}\.json$/.test(e.name),'CHAIN_DIRECTORY_ENTRY_INVALID');return e.name;});
   const generationNames=objects.map(e=>{requireFact(e.isDirectory===true&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(e.name),'OBJECT_DIRECTORY_ENTRY_INVALID');return e.name;});
   const resourceSources=[...saved.values()].filter(s=>norm(s.path).startsWith(norm(root)+'\\'));
   requireFact(resourceSources.every(s=>s.path.endsWith('\\container.json')?generationNames.includes(path.win32.basename(path.win32.dirname(s.path))):successorNames.includes(path.win32.basename(s.path))),'RESOURCE_COVERAGE_SOURCE_MISMATCH');
   let headDigest=hash(`WB05-GENESIS\n${anchor.sha256}\n${key}`),previousObjectDigest=null,previousObjectBytes=null,current=null;const history=[];
   while(successorNames.includes(`next-${headDigest}.json`)){
     requireFact(history.length<ACTIVATION_MAX_CHAIN,'CHAIN_LIMIT');
     const link=required(saved,path.win32.join(root,'successors',`next-${headDigest}.json`),'CHAIN_SOURCE_REQUIRED');
     const record=parseActivation(link.data);requireFact(record.workspaceId===workspaceId&&record.epochId===format.epochId&&record.resourceKey===key&&record.sequence===history.length+1&&record.predecessorDigest===headDigest&&record.object.kind==='container','CHAIN_BINDING_INVALID');
     const object=required(saved,path.win32.join(root,'objects',record.object.generationId,'container.json'),'ACTIVE_OBJECT_REQUIRED');
     requireFact(generationNames.includes(record.object.generationId)&&object.bytes===record.object.bytes&&object.sha256===record.object.sha256,'ACTIVE_OBJECT_BYTE_BINDING');
     const verdict=verifyContainer(object.data);requireFact(verdict.ok,'ACTIVE_CONTAINER_INVALID');const container=verdict.container;
     requireFact(container.action===record.object.containerAction&&container.operationId===record.operationId&&container.requestDigest===record.requestDigest&&container.preStateDigest===previousObjectDigest,'ACTIVE_CONTAINER_BINDING');
     const row=lastByOperation.get(record.operationId);
     requireFact(row?.state==='committed'&&row.action===container.action&&row.activationDigest===link.sha256&&row.binding.resourceKey===key&&row.binding.generationId===record.object.generationId&&row.binding.predecessorDigest===record.predecessorDigest&&row.binding.tokenDigest===record.tokenDigest&&hash(row.token)===record.tokenDigest&&row.requestDigest===record.requestDigest&&row.inputDigest===container.inputDigest&&row.preStateDigest===previousObjectDigest&&row.preStateBytes===previousObjectBytes&&row.intendedWriteDigest===object.sha256&&row.artifactBytes===object.bytes&&row.stableDigest===container.stableDigest&&isDeepStrictEqual(row.resultPayload,container.resultPayload),'ACTIVATION_LEDGER_BINDING');
     requireFact(hash(canonicalJson(container.resultPayload))===container.stableDigest,'CONTAINER_STABLE_PAYLOAD_DIGEST');
     current={kind:'current',container,containerSha256:object.sha256,containerPath:object.path,activationSha256:link.sha256,sequence:record.sequence};
     history.push({generationId:record.object.generationId,activationDigest:link.sha256,operationId:record.operationId});previousObjectDigest=object.sha256;previousObjectBytes=object.bytes;headDigest=link.sha256;
   }
   requireFact(history.length===successorNames.length,'CHAIN_ORPHAN_SUCCESSOR');
   requireFact(generationNames.every(id=>history.some(h=>h.generationId===id))&&generationNames.length===history.length,'ORPHAN_GENERATION');
   requireFact([...lastByOperation.values()].filter(r=>r.binding.resourceKey===key&&r.state==='committed').every(row=>history.some(h=>h.operationId===row.operationId&&h.activationDigest===row.activationDigest)),'LEDGER_ACTIVATION_MISSING');
   return current??{kind:'none',genesisDigest:headDigest};
 }
 const resources=Object.fromEntries(['policy','scan','resolve'].map(key=>[key,resource(key)]));
 // Independently select exactly the same latest route and UTF-8/OCR text that
 // frozen RouteRecordStore.parsedTextSource hands to caseDocuments.
 const routes=[...parsed.values()].filter(s=>path.win32.basename(s.path)==='route.json').map(s=>{
   let record;try{record=routeRecordSchema.parse(json(s.data));}catch{throw Error('ROUTE_SCHEMA_INVALID');}
   requireFact(record.workspaceId===workspaceId&&record.routeJobId===path.win32.basename(path.win32.dirname(s.path))&&s.materialId===record.materialId,'ROUTE_ID_BINDING');
   const imported=proof.materials.find(m=>m.materialId===record.materialId);requireFact(imported&&record.sourceSha256===(imported.storedSha256??imported.sourceSha256),'ROUTE_IMPORT_BINDING');
   return {...record,source:s};
 }).sort(compareRouteSummaries);
 const sourceBindings=[],routeBindings=[];
 for(const imported of [...proof.materials].sort((a,b)=>a.materialId.localeCompare(b.materialId))){
   const record=routes.find(r=>r.materialId===imported.materialId);requireFact(record?.status==='succeeded','LATEST_ROUTE_NOT_SUCCEEDED');
   const artifact=record.artifact;requireFact(artifact,'ROUTE_ARTIFACT_MISSING');
   const artifactSource=required(parsed,path.win32.join(settled.parseRoot,artifact.jobId,artifact.output),'ROUTE_ARTIFACT_SOURCE_REQUIRED');
   requireFact(artifactSource.materialId===imported.materialId&&artifactSource.bytes===artifact.bytes&&artifactSource.sha256===artifact.sha256,'ROUTE_ARTIFACT_BYTE_BINDING');
   let text;
   if(record.finalEngine==='markitdown')text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(artifactSource.data);
   else{
     const completion=required(parsed,path.win32.join(settled.parseRoot,artifact.jobId,'ocr-complete.json'),'OCR_COMPLETION_REQUIRED');
     const validated=ocrCompletionSchema.safeParse(json(completion.data));requireFact(validated.success,'OCR_COMPLETION_SCHEMA_INVALID');
     const receipt=validated.data,result=receipt.result,document=ocrDocumentSchema.parse(json(artifactSource.data));
     requireFact(receipt.workspaceId===workspaceId&&receipt.materialId===imported.materialId&&receipt.jobId===artifact.jobId&&result.sourceSha256===record.sourceSha256&&result.sha256===artifact.sha256&&result.bytes===artifact.bytes&&document.sourceSha256===record.sourceSha256&&document.pageCount===result.pageCount,'OCR_SOURCE_BINDING');
     text=document.pages.flatMap(page=>document.blocks.filter(b=>b.page===page.page).map(b=>b.text)).join('\n');
   }
   sourceBindings.push({documentId:imported.materialId,textLength:[...text].length,textSha256:hash(text)});
   routeBindings.push({documentId:imported.materialId,routeJobId:record.routeJobId,artifactJobId:artifact.jobId,artifactSha256:artifact.sha256,textSource:record.finalEngine==='mineru'?'ocr-page-blocks':'verified-utf8-markdown'});
 }
 let policy=sensitivePolicySchema.parse({policyVersion:sensitiveCategoryCatalog.policyVersion,enabled:sensitiveCategoryCatalog.categories.map(c=>c.id)});
 let policyDigest=hash(canonicalJson(policy));
 if(resources.policy.kind==='current'){
   policy=sensitivePolicySchema.parse(resources.policy.container.payload);const result=casePolicyWriteSchema.parse(resources.policy.container.resultPayload);
   requireFact(result.policyDigest===hash(canonicalJson(policy)),'POLICY_DIGEST_INVALID');policyDigest=result.policyDigest;
 }
 let scanView={receipt:null,stale:true};
 if(resources.scan.kind==='current'){
   const receipt=caseScanReceiptSchema.parse(resources.scan.container.payload),result=caseScanRunResultSchema.parse(resources.scan.container.resultPayload);
   const {policyDigest:scanPolicyDigest,...stableReceipt}=result;requireFact(isDeepStrictEqual(stableReceipt,receipt),'SCAN_RESULT_PAYLOAD_DIFFERS');
   requireFact(equalBindings(receipt.documents,sourceBindings),'SCAN_INDEPENDENT_SOURCE_BINDING');
   scanView={receipt,stale:scanPolicyDigest!==policyDigest};
   if(!scanView.stale)requireFact(isDeepStrictEqual(normalizedEnabled(receipt.enabled),normalizedEnabled(policy.enabled)),'SCAN_EFFECTIVE_POLICY_ENABLED_MISMATCH');
 }
 let resolveReceipt=null;
 if(resources.resolve.kind==='current'){
   resolveReceipt=sensitiveResolutionReceiptSchema.parse(resources.resolve.container.payload);
   requireFact(isDeepStrictEqual(resolveReceipt,resources.resolve.container.resultPayload)&&equalBindings(resolveReceipt.documents,sourceBindings),'RESOLVE_INDEPENDENT_SOURCE_BINDING');
   requireFact(scanView.receipt&&!scanView.stale&&isDeepStrictEqual(normalizedEnabled(resolveReceipt.enabled),normalizedEnabled(policy.enabled)),'RESOLVE_SCAN_OR_POLICY_NOT_CURRENT');
   const scanned=scanView.receipt.documents.flatMap(d=>d.findings.map(f=>({...f,documentId:d.documentId})));
   const resolved=resolveReceipt.documents.flatMap(d=>d.findings.map(f=>({...f,documentId:d.documentId})));
   requireFact(scanned.length===resolved.length&&resolved.every(f=>scanned.some(s=>f.documentId===s.documentId&&f.mentionId===`${s.documentId}:${s.start}`&&f.categoryId===s.categoryId&&f.text===s.text&&f.start===s.start&&f.end===s.end)),'RESOLVE_SCAN_FINDING_BINDING');
 }
 const evidenceRefs={workspaceId,scan:{path:paths.capture,sha256:hash(captureBytes)},resolve:{path:paths.capture,sha256:hash(captureBytes)},parsedSources:{path:paths.settled,sha256:hash(settledBytes)},step01:{path:paths.proof,sha256:hash(proofBytes)}};
 const scanValid=validateCurrentScan(scanView,sourceBindings).valid;
 const currentScanProof=scanValid&&!legacy?{run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId,scanContainerSha256:resources.scan.containerSha256,sourceBindings,evidenceRefs}:null;
 return {status:'FACTS_ONLY',run:auditedRun,mode:legacy?'compatibility-audit':'strict-r16',compatibility,admissionAllowed:!legacy,workspaceId,epochId:format.epochId,step3Pass:false,resources,sourceBindings,routeBindings,ledgerRows:ledger.length,
   guardFacts:{workspaceId,expectedWorkspaceId:workspaceId,scanView,expectedSources:sourceBindings,resolveState:resources.resolve.kind,resolveReceipt,evidenceRefs},currentScanProof,
   limits:['Immutable saved bytes, not a live locked transaction or original IPC capture.',...(legacy?['Historical compatibility audit only: no R16 admission proof. Legacy capture checks saved chains without claiming unrecorded successors absent; closed-snapshot checks the complete saved-file manifest.']:[]),'Facts and current-scan preparation only; no business action, retry or overall step/R4 PASS.',
     'OCR text is reconstructed from validated OCR JSON page/block order; prior step02 image/geometry acceptance is not rerun.']};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [capture,settled,proof,output,scanOutput]=process.argv.slice(2);
 if(!capture||!settled||!proof)throw Error('USAGE: node audit-current-step03.mjs capture.json settled-originals.json step01-materials.json [facts-output.json] [scan-proof-output.json]');
 const result=auditCurrentStep03({captureBytes:fs.readFileSync(capture),settledBytes:fs.readFileSync(settled),proofBytes:fs.readFileSync(proof),paths:{capture:path.resolve(capture),settled:path.resolve(settled),proof:path.resolve(proof)}});
 if(output)fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 if(scanOutput){requireFact(result.currentScanProof,'NO_CURRENT_SCAN_PROOF_TO_WRITE');fs.writeFileSync(scanOutput,JSON.stringify(result.currentScanProof,null,2)+'\n',{flag:'wx'});}
 console.log(JSON.stringify({status:result.status,workspaceId:result.workspaceId,resources:Object.fromEntries(Object.entries(result.resources).map(([k,v])=>[k,v.kind])),sourceBindings:result.sourceBindings,currentScanValid:!!result.currentScanProof,output:output??null,scanOutput:scanOutput??null}));
}
