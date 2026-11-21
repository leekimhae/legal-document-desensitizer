// Immutable host audit only: no product/native broker/controller/IPC is invoked.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {parseFormat,parseActivation,ACTIVATION_MAX_CHAIN} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/shared/activation-contract.ts';
import {verifyContainer,canonicalJson} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/electron/case/commit-container.ts';
import {parseGenerationLedger} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/electron/case/generation-ledger.ts';
import {strictJson} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/electron/ipc/strict-json.ts';
import {sensitiveCategoryCatalog,sensitivePolicySchema,caseScanReceiptSchema,sensitiveResolutionReceiptSchema} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/shared/sensitive-contract.ts';
import {casePolicyWriteSchema,caseScanRunResultSchema,caseScanReceiptViewSchema} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/shared/case-contract.ts';
import {routeRecordSchema,compareRouteSummaries} from 'file:///C:/Users/29628/orca/workspaces/2026%E6%A1%88%E4%BB%B6%E8%84%B1%E6%95%8F%E8%BD%AF%E4%BB%B6/orca-wb08-smoke/desktop/shared/routing-contract.ts';
const run='r18-step03-single-20261121-07',hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const norm=value=>path.win32.resolve(value).toLowerCase();
const json=bytes=>strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).replace(/^\uFEFF/,''));
const requireFact=(value,code)=>{if(!value)throw new Error(code);};
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;
const inputSha='2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2';
const fixedInstall='C:\\PaddleCandidate-08\\CaseRedactor-Paddle';
const fixedIdentity='DESKTOP-NTBK127\\小李';
function sameProduct(live,product){
 return live&&live.pid===product.mainPid&&live.uiPid===product.mainPid&&live.session===product.session&&live.identity===product.identity&&live.elevated===false&&
  norm(live.exe)===norm(product.exe)&&Number.isFinite(Date.parse(live.startedUtc))&&Math.abs(Date.parse(live.startedUtc)-Date.parse(product.startedUtc))<=1;
}
export function validateSpecialRuntimeFacts({config,seal,proof,parse,product,launch,proofBytes,parseBytes,productBoundBytes,launchIntentBytes}){
 requireFact(config.kind==='WB08_STEP03_CHAIN_SPECIAL'&&config.run===run&&config.expectedMaterialCount===1&&config.fullR4Allowed===false&&config.ocrAllowed===false&&config.enter03Allowed===true&&config.resolveAllowed===true,'SPECIAL_CONFIG_BINDING');
 requireFact(config.install===fixedInstall&&config.expectedIdentity===fixedIdentity&&config.expectedSession===1,'SPECIAL_PRODUCT_CONFIG_BINDING');
 requireFact(config.caseLabel==='WB08-R18-Step03Single-20261121-07'&&config.outputRoot==='C:\\Users\\小李\\Desktop\\WB08-R18-Step03Single-20261121-07'&&config.publishRoot===config.outputRoot+'\\positive\\02_Agent脱敏材料','SPECIAL_OUTPUT_CONFIG_BINDING');
 requireFact(config.input?.name==='01-同名甲-合成.txt'&&config.input.bytes===212&&config.input.sha256===inputSha,'SPECIAL_SINGLE_APPROVED_INPUT');
 requireFact(seal.schemaVersion===1&&seal.kind==='STEP03_CHAIN_RUNTIME_FACTS'&&seal.run===run&&seal.expectedMaterialCount===1,'SPECIAL_SEAL_BINDING');
 const refs={step01:['step01-materials.json',proofBytes],parse:['parse-proof.json',parseBytes],productBound:['product-bound.json',productBoundBytes],launchIntent:['product-launch.intent.json',launchIntentBytes]};
 requireFact(seal.refs&&Object.keys(seal.refs).length===4,'SPECIAL_SEAL_EXACT_REFS');
 for(const [key,[name,bytes]]of Object.entries(refs))requireFact(Buffer.isBuffer(bytes)&&seal.refs[key]?.name===name&&seal.refs[key].bytes===bytes.length&&seal.refs[key].sha256===hash(bytes),'SPECIAL_SEAL_RAW_BINDING:'+key);
 requireFact(Number.isInteger(product.mainPid)&&product.mainPid>0&&Number.isFinite(Date.parse(product.startedUtc))&&product.exe===fixedInstall+'\\runtime\\electron\\electron.exe'&&product.entry===fixedInstall+'\\start-portable.cmd'&&product.identity===fixedIdentity&&product.session===1,'SPECIAL_PRODUCT_BINDING');
 for(const field of ['mainPid','startedUtc','exe','entry','identity','session'])requireFact(product[field]===seal.product?.[field]&&product[field]===proof.product?.[field],'SPECIAL_SEAL_PRODUCT_BINDING:'+field);
 requireFact(launch.entry===product.entry&&launch.launcher==='cmd.exe'&&launch.arguments==='/d /c start-portable.cmd'&&launch.expectedApplicationName==='法律文书脱敏助手'&&launch.outputRoot===config.outputRoot&&launch.fullR4===false,'SPECIAL_REAL_START_COMMAND');
 const ws=proof.workspace,m=proof.materials?.[0];
 requireFact(proof.status==='PASS'&&proof.receiptCount===1&&Array.isArray(proof.errors)&&proof.errors.length===0&&proof.materials?.length===1,'SPECIAL_SINGLE_IMPORT_REQUIRED');
 requireFact(uuid.test(ws?.workspaceId)&&ws.workspaceId===seal.workspaceId&&ws.caseLabel===config.caseLabel&&ws.publishRoot===config.publishRoot&&ws.caseRoot==='C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\'+ws.workspaceId&&Number.isFinite(Date.parse(ws.createdAt))&&Date.parse(ws.createdAt)>Date.parse(product.startedUtc),'SPECIAL_NEW_CASE_OUTPUT_BINDING');
 requireFact(m.status==='PASS'&&uuid.test(m.materialId)&&m.name===config.input.name&&m.sourceSha256===inputSha&&m.storedSha256===inputSha&&m.sourceBytes===212&&m.storedBytes===212,'SPECIAL_SINGLE_IMPORT_BYTES');
 const parseRoot=path.win32.join(ws.caseRoot,'02_解析中间产物');
 requireFact(parse.status==='PASS'&&parse.kind==='BUTTON_VISIBILITY_SINGLE_TXT_PARSE_ONLY'&&parse.workspaceId===ws.workspaceId&&parse.materialId===m.materialId&&parse.sourceSha256===inputSha&&parse.finalEngine==='markitdown'&&parse.noOCR===true&&parse.page02===true&&uuid.test(parse.routeJobId)&&parse.routePath===path.win32.join(parseRoot,parse.routeJobId,'route.json')&&/^[a-f0-9]{64}$/u.test(parse.routeSha256),'SPECIAL_PARSE_BINDING');
 requireFact(typeof parse.documentPath==='string'&&norm(parse.documentPath).startsWith(norm(parseRoot)+'\\')&&path.win32.basename(parse.documentPath)==='document.md'&&Number.isInteger(parse.documentBytes)&&parse.documentBytes>0&&/^[a-f0-9]{64}$/u.test(parse.documentSha256),'SPECIAL_PARSE_DOCUMENT_BINDING');
}
function validateCompletion({capture,resources,resolveReceipt,scanValid,ledgerRows}){
 requireFact(scanValid&&resources.resolve.kind==='current'&&resolveReceipt,'SPECIAL_COMPLETE_CURRENT_RESOLVE_REQUIRED');
 requireFact(resources.scan.sequence===1&&resources.resolve.sequence===1&&resources.policy.kind==='none'&&ledgerRows===4,'SPECIAL_COMPLETE_SINGLE_INITIAL_OPERATIONS');
 const view=capture.ui,names=view?.rows?.map(row=>row.name)??[],count=resolveReceipt.stats.mentionCount;
 requireFact(view?.workspaceId===capture.workspaceId&&Array.isArray(view.errors)&&view.errors.length===0&&Array.isArray(view.rows),'SPECIAL_SNAPSHOT_UI_BINDING');
 requireFact(names.includes('跨文件分组与冲突')&&names.includes('复核进度')&&names.some(name=>typeof name==='string'&&new RegExp(`共\\s*${count}\\s*处发现`).test(name)),'SPECIAL_SNAPSHOT_SUCCESS_UI_REQUIRED');
 requireFact(!names.some(name=>typeof name==='string'&&/^正在处理复核操作|^正在读取本案(?:件)?|^其他步骤正在运行/u.test(name)),'SPECIAL_SNAPSHOT_STILL_BUSY');
 const read=view.rows.filter(row=>row.type==='Button'&&row.name==='读取本案复核数据');
 requireFact(read.length===1&&read[0].enabled===true,'SPECIAL_SNAPSHOT_READ_CONTROL_REQUIRED');
 return {valid:true,workspaceId:capture.workspaceId,documents:resolveReceipt.stats.documentCount,mentions:count,entityCount:resolveReceipt.stats.entityCount,conflictCount:resolveReceipt.stats.conflictCount,
  resolveContainerSha256:resources.resolve.containerSha256,resolveOperationId:resources.resolve.container.operationId,snapshotEvidence:'UI_SCHEMA_VALIDATED_RENDER',rawSnapshot:'NOT_CAPTURED',
  limits:['The preserved UI is the application rendering after schema validation; it is not an original IPC response.','Current scan and resolution are independently verified from immutable V2 store/ledger bytes.']};
}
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
function equalBindings(actual,wanted){return actual.length===1&&new Set(actual.map(d=>d.documentId)).size===1&&actual.every(a=>wanted.some(b=>a.documentId===b.documentId&&a.textLength===b.textLength&&a.textSha256===b.textSha256));}
// Python categories.resolve_policy returns category-catalog order while a stored
// policy schema permits another order. Compare the complete normalized sets.
const normalizedEnabled=enabled=>sensitiveCategoryCatalog.categories.map(c=>c.id).filter(id=>enabled.includes(id));

export function auditSpecialStep03({captureBytes,settledBytes,proofBytes,configBytes,parseBytes,productBoundBytes,launchIntentBytes,sealBytes,phase='current-scan',paths={capture:'capture.json',settled:'settled.json',proof:'step01-materials.json'}}){
 requireFact(['current-scan','complete'].includes(phase),'SPECIAL_PHASE_INVALID');
 const auditedRun=run;
 const config=json(configBytes),seal=json(sealBytes),proof=json(proofBytes),parse=json(parseBytes),product=json(productBoundBytes),launch=json(launchIntentBytes);
 validateSpecialRuntimeFacts({config,seal,proof,parse,product,launch,proofBytes,parseBytes,productBoundBytes,launchIntentBytes});
 const capture=json(captureBytes),settled=json(settledBytes),workspaceId=proof.workspace.workspaceId,caseRoot=proof.workspace.caseRoot,publishRoot=proof.workspace.publishRoot;
 requireFact(capture.live&&sameProduct(capture.live,product),'SPECIAL_CAPTURE_LIVE_PRODUCT_BINDING');
 for(const report of [capture,settled])requireFact(report.workspaceId===workspaceId&&norm(report.caseRoot)===norm(caseRoot)&&
   norm(report.publishRoot)===norm(publishRoot)&&report.run===auditedRun,'CASE_BINDING_INVALID');
 requireFact(capture.complete===true&&Array.isArray(capture.errors)&&capture.errors.length===0,'CAPTURE_INCOMPLETE');
 requireFact(settled.run===auditedRun&&norm(settled.parseRoot)===norm(path.win32.join(caseRoot,'02_解析中间产物'))&&settled.complete===true&&settled.errors?.length===0&&settled.missing?.length===0&&settled.unboundRoutes?.length===0,'SETTLED_ROUTE_CAPTURE_INCOMPLETE');
 requireFact(readSource(settled.binding,true).equals(proofBytes),'STEP01_SETTLED_RAW_BINDING_INVALID');
 const saved=sourceMap(capture.sources,caseRoot),parsed=sourceMap(settled.sources,path.win32.join(caseRoot,'02_解析中间产物'),true);
 const anchor=required(saved,path.win32.join(caseRoot,'storage-format.v2.json'));
 const format=parseFormat(anchor.data);requireFact(format.workspaceId===workspaceId&&format.rootRole==='case','V2_ANCHOR_BINDING_INVALID');
 const state=path.win32.join(caseRoot,'04_审计与恢复','state-v2');
 const ledgerSource=required(saved,path.win32.join(state,'.idempotency.v2.jsonl'),'LEDGER_SOURCE_REQUIRED');
 const ledger=parseGenerationLedger(ledgerSource.data);
 requireFact(ledger.every(row=>({scan:'scan.run',resolve:'resolve.run'})[row.binding.resourceKey]===row.action),'SPECIAL_UNAUTHORIZED_LEDGER_ACTION');
 const append=required(saved,path.win32.join(state,'.idempotency.append.v2.jsonl'),'LEDGER_SOURCE_REQUIRED');
 requireFact(append.data.length===0,'STEP03_APPEND_LEDGER_NOT_EMPTY');
 const lastByOperation=new Map();for(const row of ledger){requireFact(row.workspaceId===workspaceId&&row.binding.epochId===format.epochId,'LEDGER_CASE_BINDING');lastByOperation.set(row.operationId,row);}
 requireFact([...lastByOperation.values()].every(row=>row.state!=='pending'),'LEDGER_UNSETTLED_PENDING');
 function coverage(p){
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
 // Independently select exactly the same latest route and UTF-8 text that
 // frozen RouteRecordStore.parsedTextSource hands to caseDocuments.
 const routes=[...parsed.values()].filter(s=>path.win32.basename(s.path)==='route.json').map(s=>{
   let record;try{record=routeRecordSchema.parse(json(s.data));}catch{throw Error('ROUTE_SCHEMA_INVALID');}
   requireFact(record.workspaceId===workspaceId&&record.routeJobId===path.win32.basename(path.win32.dirname(s.path))&&s.materialId===record.materialId,'ROUTE_ID_BINDING');
   const imported=proof.materials.find(m=>m.materialId===record.materialId);requireFact(imported&&record.sourceSha256===(imported.storedSha256??imported.sourceSha256),'ROUTE_IMPORT_BINDING');
   return {...record,source:s};
 }).sort(compareRouteSummaries);
 const sourceBindings=[],routeBindings=[],textsByDocumentId=new Map();
 for(const imported of [...proof.materials].sort((a,b)=>a.materialId.localeCompare(b.materialId))){
   const record=routes.find(r=>r.materialId===imported.materialId);requireFact(record?.status==='succeeded','LATEST_ROUTE_NOT_SUCCEEDED');
   requireFact(routes.length===1&&record.finalEngine==='markitdown'&&record.attempts.length===1&&record.attempts[0].engine==='markitdown'&&record.attempts[0].status==='succeeded','SPECIAL_SINGLE_MARKITDOWN_ONLY');
   const artifact=record.artifact;requireFact(artifact,'ROUTE_ARTIFACT_MISSING');
   requireFact(artifact.output==='document.md'&&norm(record.source.path)===norm(parse.routePath)&&record.source.sha256===parse.routeSha256&&record.routeJobId===parse.routeJobId,'SPECIAL_PARSE_ROUTE_BINDING');
   const artifactSource=required(parsed,path.win32.join(settled.parseRoot,artifact.jobId,artifact.output),'ROUTE_ARTIFACT_SOURCE_REQUIRED');
   requireFact(artifactSource.materialId===imported.materialId&&artifactSource.bytes===artifact.bytes&&artifactSource.sha256===artifact.sha256,'ROUTE_ARTIFACT_BYTE_BINDING');
   requireFact(norm(artifactSource.path)===norm(parse.documentPath)&&artifactSource.sha256===parse.documentSha256&&artifactSource.bytes===parse.documentBytes,'SPECIAL_PARSE_DOCUMENT_BINDING');
   let text;
   text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(artifactSource.data);
   textsByDocumentId.set(imported.materialId,[...text]);
   sourceBindings.push({documentId:imported.materialId,textLength:[...text].length,textSha256:hash(text)});
   routeBindings.push({documentId:imported.materialId,routeJobId:record.routeJobId,artifactJobId:artifact.jobId,artifactSha256:artifact.sha256,textSource:'verified-utf8-markdown'});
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
   requireFact(receipt.documents.every(document=>document.findings.every(finding=>textsByDocumentId.get(document.documentId).slice(finding.start,finding.end).join('')===finding.text)),'SCAN_FINDING_PARSED_TEXT_BINDING');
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
 const scanParsed=caseScanReceiptViewSchema.safeParse(scanView);
 const scanValid=scanParsed.success&&!scanParsed.data.stale&&!!scanParsed.data.receipt&&equalBindings(scanParsed.data.receipt.documents,sourceBindings);
 const completion=phase==='complete'?validateCompletion({capture,resources,resolveReceipt,scanValid,ledgerRows:ledger.length}):null;
 const initialScan=scanValid&&resources.scan.sequence===1&&resources.resolve.kind==='none'&&resources.policy.kind==='none'&&ledger.length===2;
 const currentScanProof=initialScan?{run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId,scanContainerSha256:resources.scan.containerSha256,sourceBindings,evidenceRefs}:null;
 return {status:'FACTS_ONLY',run:auditedRun,mode:'strict-step03-special',admissionAllowed:true,workspaceId,epochId:format.epochId,step3Pass:completion?.valid===true,completion,runtimeSealSha256:hash(sealBytes),product,resources,sourceBindings,routeBindings,ledgerRows:ledger.length,
   guardFacts:{workspaceId,expectedWorkspaceId:workspaceId,scanView,expectedSources:sourceBindings,resolveState:resources.resolve.kind,resolveReceipt,evidenceRefs},currentScanProof,
   limits:['Strict single-material special only; never a full-R4 admission or completion result.','Immutable saved bytes, not a live locked transaction or original IPC capture.','The caller must independently freeze this auditor and its owning-schema import closure before the corresponding phase or current-proof action.']};
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const [phase,config,productBound,launchIntent,proof,parse,seal,capture,settled,output,scanOutput]=process.argv.slice(2);
 requireFact(phase&&config&&productBound&&launchIntent&&proof&&parse&&seal&&capture&&settled&&output,'USAGE: node audit.mjs <current-scan|complete> config product-bound launch-intent step01 parse-proof seal capture settled output [scan-proof-output]');
 const report=auditSpecialStep03({phase,configBytes:fs.readFileSync(config),productBoundBytes:fs.readFileSync(productBound),launchIntentBytes:fs.readFileSync(launchIntent),proofBytes:fs.readFileSync(proof),parseBytes:fs.readFileSync(parse),sealBytes:fs.readFileSync(seal),captureBytes:fs.readFileSync(capture),settledBytes:fs.readFileSync(settled),paths:{capture:path.resolve(capture),settled:path.resolve(settled),proof:path.resolve(proof)}});
 fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 if(scanOutput){requireFact(report.currentScanProof,'SPECIAL_NO_CURRENT_SCAN_PROOF');fs.writeFileSync(scanOutput,JSON.stringify(report.currentScanProof,null,2)+'\n',{flag:'wx'});}
 console.log(JSON.stringify({status:report.status,run:report.run,workspaceId:report.workspaceId,mode:report.mode,currentScanValid:!!report.currentScanProof,step3Pass:report.step3Pass,completion:report.completion,output,scanOutput:scanOutput??null}));
}
