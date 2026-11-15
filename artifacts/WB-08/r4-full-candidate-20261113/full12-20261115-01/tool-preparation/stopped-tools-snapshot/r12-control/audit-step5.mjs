// Host-only read-only audit of round-12 captured originals and actual final UI text.
// No VM, application IPC, re-parsing, OCR or product imports are used.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,win32} from 'node:path';
import {fileURLToPath} from 'node:url';

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digest=/^[a-f0-9]{64}$/;
const sha=value=>createHash('sha256').update(value).digest('hex');
const parse=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u,''));
const key=path=>win32.normalize(path).toLowerCase();
const canonical=value=>JSON.stringify(value&&typeof value==='object'?(Array.isArray(value)?value.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))]))):value);
const check=(condition,code)=>assert.ok(condition,code);
const same=(actual,expected,code)=>assert.equal(actual,expected,code);
const count=(text,value)=>text.split(value).length-1;

function sourceBytes(source){
  check(typeof source.base64==='string'&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(source.base64),'RAW_BASE64');
  const bytes=Buffer.from(source.base64,'base64');same(bytes.length,source.bytes,'RAW_LENGTH');same(sha(bytes),source.sha256,'RAW_SHA');same(source.stable,true,'RAW_UNSTABLE');return bytes;
}
function decisionContext(rows,row,record){
  const members=rows.filter(r=>row.entityId?r.entityId===row.entityId:r.rowId===row.rowId).sort((a,b)=>a.rowId<b.rowId?-1:a.rowId>b.rowId?1:0).map(({rowId,categoryId,text})=>({rowId,categoryId,text}));
  const replacement=record.kind==='confirm'?row.suggestedToken:record.kind==='keep'?'original':record.token;
  return sha(canonical({groupDigest:sha(canonical(members)),substitutionDigest:sha(canonical(replacement))}));
}
export function verifySuccessorChain(records,workspaceId){
  records=records.toSorted((a,b)=>a.value.sequence-b.value.sequence);
  check(records.length>0,'ACTIVE_RESOLVE_MISSING');let previous;
  for(const [index,entry] of records.entries()){
    const value=entry.value;same(value.sequence,index+1,'ACTIVE_RESOLVE_SEQUENCE');if(index) same(value.predecessorDigest,previous,'ACTIVE_RESOLVE_CHAIN');else check(digest.test(value.predecessorDigest),'ACTIVE_RESOLVE_GENESIS_DIGEST');same(value.workspaceId,workspaceId,'ACTIVE_RESOLVE_WORKSPACE');same(value.resourceKey,'resolve','ACTIVE_RESOLVE_RESOURCE');
    same(win32.basename(entry.path),`next-${value.predecessorDigest}.json`,'ACTIVE_RESOLVE_FILENAME');previous=entry.sha256;
  }
  return records.at(-1).value;
}
function activeResolve(sources,caseRoot,workspaceId){
  const root=win32.join(caseRoot,'04_审计与恢复/state-v2/resolve');
  const records=[...sources.values()].filter(s=>key(s.path).startsWith(key(win32.join(root,'successors'))+'\\')).map(s=>({...s,value:parse(s.bytes)}));
  const head=verifySuccessorChain(records,workspaceId);check(uuid.test(head.object?.generationId),'ACTIVE_RESOLVE_GENERATION');
  const object=sources.get(key(win32.join(root,'objects',head.object.generationId,'container.json')));check(object,'ACTIVE_RESOLVE_OBJECT_MISSING');same(object.sha256,head.object.sha256,'ACTIVE_RESOLVE_OBJECT_SHA');same(object.bytes.length,head.object.bytes,'ACTIVE_RESOLVE_OBJECT_LENGTH');
  const container=parse(object.bytes);same(container.operationId,head.operationId,'ACTIVE_RESOLVE_OPERATION');same(container.action,head.object.containerAction,'ACTIVE_RESOLVE_ACTION');
  check(container.payload&&Array.isArray(container.payload.documents),'ACTIVE_RESOLVE_PAYLOAD');return {receipt:container.payload,sha256:object.sha256};
}
function finalTexts(preview,binding){
  let view=preview;
  if(Object.hasOwn(preview,'success')){
    same(preview.success,true,'PREVIEW_WRAPPER_FAILED');check(Array.isArray(preview.output)&&preview.output.length===1,'PREVIEW_WRAPPER_OUTPUT');
    const output=preview.output[0];if(output.status!==undefined)same(output.status,'IDLE','PREVIEW_NOT_IDLE');view=output.view??output;
  }
  same(view.workspaceId,binding.workspace.workspaceId,'PREVIEW_WORKSPACE');same(view.busy,false,'PREVIEW_BUSY');assert.deepEqual(view.errors,[],'PREVIEW_ERRORS');
  check(Number.isFinite(Date.parse(view.utc))&&Date.parse(view.utc)>=Date.parse(binding.workspace.createdAt),'PREVIEW_TIME');
  check(Array.isArray(view.rows),'FINAL_TEXT_ROWS');const start=view.rows.findIndex(r=>r.type==='Text'&&r.name==='当前文本预览');check(start>=0,'FINAL_TEXT_SECTION_MISSING');
  const stop=view.rows.findIndex((r,i)=>i>start&&r.type==='Text'&&r.name.startsWith('预览摘要 '));check(stop>start,'FINAL_TEXT_DIGEST_MISSING');
  const texts=new Map();const labels=new Map(binding.materials.map(m=>[`材料 ${m.materialId.slice(0,8)}…${m.materialId.slice(-8)}`,m.materialId]));same(labels.size,6,'FINAL_TEXT_LABEL_COLLISION');
  for(let i=start+1;i<stop;i++){
    const row=view.rows[i];check(row.type==='Text','FINAL_TEXT_UNEXPECTED_CONTROL');const documentId=labels.get(row.name);check(documentId,'FINAL_TEXT_UNKNOWN_MATERIAL');check(!texts.has(documentId),'FINAL_TEXT_DUPLICATE_MATERIAL');
    const text=view.rows[++i];check(text&&text.type==='Text'&&typeof text.name==='string'&&text.name.length>0&&!labels.has(text.name)&&!text.name.startsWith('预览摘要 '),'FINAL_TEXT_MISSING');texts.set(documentId,text.name);
  }
  same(texts.size,6,'FINAL_TEXT_COUNT');return {texts,view};
}

export function auditStep5({binding,capture,preview,expectedWorkspaceId}){
  check(uuid.test(expectedWorkspaceId),'EXPECTED_WORKSPACE_REQUIRED');same(binding.status,'PASS','BINDING_NOT_PASS');same(binding.workspace?.workspaceId,expectedWorkspaceId,'BINDING_WORKSPACE');
  check(Array.isArray(binding.materials)&&binding.materials.length===6,'MATERIAL_COUNT');check(win32.normalize(binding.workspace.publishRoot).endsWith('-第12次\\正例\\02_Agent脱敏材料'),'ROUND12_PUBLISH_ROOT');
  same(win32.basename(binding.workspace.caseRoot),expectedWorkspaceId,'CASE_ROOT_WORKSPACE');
  const byId=new Map(),byName=new Map();for(const material of binding.materials){check(uuid.test(material.materialId)&&!byId.has(material.materialId),'MATERIAL_UUID');same(material.status,'PASS','MATERIAL_NOT_PASS');check(digest.test(material.sourceSha256),'MATERIAL_SOURCE_SHA');check(!byName.has(material.name),'MATERIAL_NAME_DUPLICATE');byId.set(material.materialId,material);byName.set(material.name,material);}
  same(capture.workspaceId,expectedWorkspaceId,'CAPTURE_WORKSPACE');same(key(capture.caseRoot),key(binding.workspace.caseRoot),'CAPTURE_CASE_ROOT');same(key(capture.publishRoot),key(binding.workspace.publishRoot),'CAPTURE_PUBLISH_ROOT');same(capture.complete,true,'CAPTURE_INCOMPLETE');assert.deepEqual(capture.errors,[],'CAPTURE_ERRORS');
  same(capture.ui?.workspaceId,expectedWorkspaceId,'CAPTURE_UI_WORKSPACE');assert.deepEqual(capture.ui?.errors,[],'CAPTURE_UI_ERRORS');check(Date.parse(capture.capturedUtc)>=Date.parse(binding.workspace.createdAt),'CAPTURE_TIME');
  const sources=new Map();for(const source of capture.sources){const path=key(source.path);check(path.startsWith(key(capture.caseRoot)+'\\'),'CAPTURE_SOURCE_OUTSIDE_CASE');check(!sources.has(path),'CAPTURE_SOURCE_DUPLICATE');const bytes=sourceBytes(source);sources.set(path,{path:source.path,sha256:source.sha256,bytes});}
  for(const relative of ['storage-format.v2.json','00_任务配置/current.json']){const source=sources.get(key(win32.join(capture.caseRoot,relative)));check(source,'CAPTURE_IDENTITY_MISSING');same(parse(source.bytes).workspaceId,expectedWorkspaceId,'CAPTURE_IDENTITY_WORKSPACE');}
  const {receipt,sha256:resolveSha256}=activeResolve(sources,capture.caseRoot,expectedWorkspaceId);same(receipt.documents.length,6,'RESOLVE_MATERIAL_COUNT');
  const headerSource=sources.get(key(win32.join(capture.caseRoot,'04_审计与恢复/decision-v2-header.json')));check(headerSource,'DECISION_HEADER_MISSING');const header=parse(headerSource.bytes);same(header.resolutionVersion,receipt.resolutionVersion,'DECISION_HEADER_RESOLUTION');check(digest.test(header.saltFingerprint),'DECISION_HEADER_SALT_FINGERPRINT');
  const seen=new Set(),rows=[];for(const doc of receipt.documents){check(byId.has(doc.documentId)&&!seen.has(doc.documentId),'RESOLVE_MATERIAL_UUID');seen.add(doc.documentId);for(const finding of doc.findings){const row={...finding,documentId:doc.documentId,rowId:`${doc.documentId}#${finding.mentionId}`};check(typeof row.text==='string'&&row.text.length>0,'RESOLVE_EMPTY_VALUE');check(row.mentionId.startsWith(doc.documentId+':'),'RESOLVE_MENTION_UUID');rows.push(row);}}
  const rowsById=new Map(rows.map(row=>[row.rowId,row]));same(rowsById.size,rows.length,'RESOLVE_DUPLICATE_ROW');
  const records=[...sources.values()].filter(s=>/^decision(?:-v2)?-\d{6}-[a-f0-9]{16}\.json$/u.test(win32.basename(s.path))).map(s=>({source:s,record:parse(s.bytes)})).sort((a,b)=>a.record.seq-b.record.seq);check(records.length>0,'DECISIONS_MISSING');
  const effective=new Map();let previous=null;
  for(const [index,{source,record}] of records.entries()){
    same(record.seq,index+1,'DECISION_SEQUENCE');same(record.previousDigest,previous,'DECISION_CHAIN');const unsigned={...record};delete unsigned.digest;same(sha(canonical(unsigned)),record.digest,'DECISION_DIGEST');check(win32.basename(source.path).endsWith(`-${record.digest.slice(0,16)}.json`),'DECISION_FILENAME');previous=record.digest;
    const row=rowsById.get(record.rowId);check(row,'DECISION_MATERIAL_ROW');check(['confirm','edit','keep','revoke'].includes(record.kind),'DECISION_KIND');
    if(record.kind==='revoke'){check(records.slice(0,index).some(x=>x.record.seq===record.revokes&&x.record.rowId===record.rowId),'DECISION_REVOKE_TARGET');effective.delete(record.rowId);continue;}
    check(record.contextDigest!==undefined,'DECISION_CONTEXT_REQUIRED');if(record.contextDigest!==decisionContext(rows,row,record)){effective.delete(record.rowId);continue;}effective.set(record.rowId,record);
  }
  const {texts,view}=finalTexts(preview,binding),settled=[];
  for(const row of rows.filter(r=>['name','organization'].includes(r.categoryId))){const record=effective.get(row.rowId);check(record,'NAME_OR_ORG_UNDECIDED');if(record.kind==='keep')continue;const token=record.kind==='edit'?record.token:row.suggestedToken;check(typeof token==='string'&&/^【[^【】\r\n]+】$/u.test(token),'DECISION_TOKEN');settled.push({...row,token});}
  check(settled.some(r=>r.categoryId==='name')&&settled.some(r=>r.categoryId==='organization'),'CONFIRMED_CATEGORIES_MISSING');
  const values=new Map();for(const row of settled)values.set(`${row.categoryId}\0${row.text}`,{categoryId:row.categoryId,value:row.text});
  for(const entity of receipt.entities??[]){if(settled.some(r=>r.entityId===entity.entityId))for(const value of entity.surfaceForms??[])values.set(`${entity.categoryId}\0${value}`,{categoryId:entity.categoryId,value});}
  const residual=[];for(const {categoryId,value} of values.values()){check(typeof value==='string'&&value.length>0,'EMPTY_CONFIRMED_VALUE');for(const [documentId,text] of texts)if(text.includes(value))residual.push({categoryId,documentId,valueSha256:sha(value),count:count(text,value)});}
  check(residual.length===0,`ORIGINAL_VALUE_RESIDUE ${JSON.stringify(residual)}`);
  const one=items=>{same(items.length,1,'PARTY_ROLE_NOT_UNIQUE');return items[0];};
  const buyerMaterial=one(binding.materials.filter(m=>m.name.startsWith('01-'))),supplierMaterial=one(binding.materials.filter(m=>m.name.startsWith('02-')));
  const people=settled.filter(r=>r.categoryId==='name');
  const buyer=one(people.filter(r=>r.documentId===buyerMaterial.materialId&&/^[（(]采购方代表/u.test(r.contextAfter)));
  const supplier=one(people.filter(r=>r.documentId===supplierMaterial.materialId&&/^[（(]供货方代表/u.test(r.contextAfter)));
  const reference=one(people.filter(r=>r.documentId===supplierMaterial.materialId&&r.contextBefore.endsWith('采购方')));
  same(reference.entityId,buyer.entityId,'BUYER_REFERENCE_ENTITY');same(reference.token,buyer.token,'BUYER_REFERENCE_ALIAS');check(supplier.entityId!==buyer.entityId&&supplier.token!==buyer.token,'SUPPLIER_NOT_DISTINCT');
  const buyerText=texts.get(buyerMaterial.materialId),supplierText=texts.get(supplierMaterial.materialId);
  check(buyerText.includes(buyer.token+'（采购方代表）')||buyerText.includes(buyer.token+'(采购方代表)'),'BUYER_SUBJECT_ALIAS');
  check(supplierText.includes(supplier.token+'（供货方代表')||supplierText.includes(supplier.token+'(供货方代表'),'SUPPLIER_SUBJECT_ALIAS');
  const referenceMatch=supplierText.match(/与采购方(【[^【】\r\n]+】)/u);same(referenceMatch?.[1],buyer.token,'BUYER_REFERENCE_ALIAS');
  check(supplierText.includes('与采购方'+buyer.token+'不是同一人'),'COMPARISON_PHRASE_SWALLOWED_OR_CHANGED');
  const tokenCounts=[];for(const documentId of byId.keys()){const expected=new Map();for(const row of settled.filter(r=>r.documentId===documentId))expected.set(row.token,(expected.get(row.token)??0)+1);for(const [token,want] of expected){const actual=count(texts.get(documentId),token);same(actual,want,'FINAL_TOKEN_COUNT');tokenCounts.push({documentId,token,expected:want,actual});}}
  return {schemaVersion:1,scope:'round12-six-final-ui-texts-and-case-bound-captured-originals',auditedUtc:new Date().toISOString(),status:'PASS',workspaceId:expectedWorkspaceId,caseRoot:binding.workspace.caseRoot,publishRoot:binding.workspace.publishRoot,materialCount:6,materials:binding.materials.map(m=>({name:m.name,materialId:m.materialId,sourceSha256:m.sourceSha256,finalTextSha256:sha(texts.get(m.materialId)),finalTextCharacters:texts.get(m.materialId).length})),resolveSha256,decisionRecordCount:records.length,confirmedNameOrOrgRows:settled.length,confirmedValueCount:values.size,originalValueResidueCount:0,aliasChecks:{buyerToken:buyer.token,supplierToken:supplier.token,buyerReferenceToken:reference.token,buyerReferenceMatches:true,supplierDistinct:true,notSamePersonPhrasePreserved:true},tokenCounts,preview:{utc:view.utc,confirmed:view.confirmed??null,ready:view.ready??null},boundary:'Read-only captured-input audit; no OCR, product action, preview confirmation, release or overall acceptance. Salted valueDigest is not independently recomputed without the case salt.'};
}

export function runCli(args){
  same(args.length,5,'Usage: node audit-step5.mjs <binding.json> <capture.json> <preview-wrapper.json> <NEW-report.json> <workspace-uuid>');
  const [bindingPath,capturePath,previewPath,outputPath,expectedWorkspaceId]=args,inputs=[bindingPath,capturePath,previewPath].map(path=>({path:resolve(path),bytes:readFileSync(path)}));
  const report=auditStep5({binding:parse(inputs[0].bytes),capture:parse(inputs[1].bytes),preview:parse(inputs[2].bytes),expectedWorkspaceId});report.inputs=inputs.map(({path,bytes})=>({path,bytes:bytes.length,sha256:sha(bytes)}));
  check(!inputs.some(input=>input.path===resolve(outputPath)),'OUTPUT_IS_INPUT');writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});return report;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{const report=runCli(process.argv.slice(2));console.log(JSON.stringify({status:report.status,workspaceId:report.workspaceId,materialCount:report.materialCount,originalValueResidueCount:report.originalValueResidueCount}));}catch(error){console.error(error.message);process.exitCode=1;}
}
