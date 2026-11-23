import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''));
export function auditGroups(capture,proof){
 const failures=[];const check=(ok,name)=>{if(!ok)failures.push(name);};
 if(!proof||proof.status!=='PASS'||proof.materials?.length!==6)throw Error('CURRENT_STEP01_PROOF_REQUIRED');
 check(capture.workspaceId===proof.workspace.workspaceId,'capture-workspace-binding');
 check(proof.workspace.publishRoot.endsWith('WB08-R4-Round18-20261123-29\\positive\\02_Agent脱敏材料'),'round-twelve-output-binding');
 check(capture.complete===true&&!capture.errors?.length,'capture-complete');
 const ids=proof.materials.map(m=>m.materialId);
 check(new Set(ids).size===6,'unique-imported-materials');
 const rows=capture.sources.map(source=>{
  const bytes=Buffer.from(source.base64,'base64');
  check(bytes.length===source.bytes&&hash(bytes)===source.sha256&&source.stable===true,'captured-source-integrity:'+path.win32.basename(source.path));
  check(source.path.startsWith(capture.caseRoot+'\\'),'source-within-bound-case');
  return {...source,parsed:source.path.endsWith('.json')?json(bytes):null};
 });
 function current(resource){
  const links=rows.filter(r=>r.parsed?.resourceKey===resource&&r.path.includes('\\successors\\')).sort((a,b)=>a.parsed.sequence-b.parsed.sequence);
  if(!links.length)throw Error('ACTIVE_RESOURCE_MISSING:'+resource);
  for(let i=1;i<links.length;i++)check(links[i].parsed.sequence===links[i-1].parsed.sequence+1&&links[i].parsed.predecessorDigest===links[i-1].sha256,'activation-chain:'+resource);
  const head=links.at(-1).parsed;
  const objects=rows.filter(r=>r.path.endsWith('\\'+head.object.generationId+'\\container.json'));
  if(objects.length!==1)throw Error('ACTIVE_CONTAINER_NOT_UNIQUE:'+resource);
  const object=objects[0];
  check(object.sha256===head.object.sha256&&object.bytes===head.object.bytes&&object.parsed.operationId===head.operationId&&object.parsed.action===head.object.containerAction,'active-container-binding:'+resource);
  return object.parsed.payload;
 }
 const scan=current('scan'),resolve=current('resolve');
 const findings=resolve.documents.flatMap(d=>d.findings.map(f=>({...f,documentId:d.documentId})));
 const scanned=scan.documents.flatMap(d=>d.findings.map(f=>({...f,documentId:d.documentId})));
 check(resolve.documents.length===6&&resolve.documents.every(d=>ids.includes(d.documentId)),'resolved-import-set');
 check(new Set(findings.map(f=>f.mentionId)).size===findings.length,'resolved-mention-uniqueness');
 check(findings.length===resolve.stats.mentionCount&&findings.length===scanned.length,'actual-count-internal-consistency');
 check(resolve.documents.every(d=>scan.documents.some(s=>s.documentId===d.documentId&&s.textSha256===d.textSha256)),'scan-resolution-text-bindings');
 check(findings.every(f=>scanned.some(s=>f.mentionId===`${s.documentId}:${s.start}`&&f.text===s.text&&f.categoryId===s.categoryId&&f.end===s.end)),'scan-resolution-findings-preserved');
 const contexts=findings.filter(f=>f.text==='王同名'&&f.categoryId==='name').map(f=>{
  const role=/采购方$/u.test(f.contextBefore)?'buyer-reference':/^[（(]采购方代表/u.test(f.contextAfter)?'buyer':/^[（(]供货方代表/u.test(f.contextAfter)?'supplier':'unresolved';
  return {documentId:f.documentId,mentionId:f.mentionId,role,entityId:f.entityId,token:f.suggestedToken};
 });
 const buyer=contexts.filter(f=>f.role==='buyer'),references=contexts.filter(f=>f.role==='buyer-reference'),supplier=contexts.filter(f=>f.role==='supplier');
 check(buyer.length>0&&references.length>0&&supplier.length>0&&!contexts.some(f=>f.role==='unresolved'),'same-name-context-coverage');
 const buyers=[...buyer,...references];
 check(new Set(buyers.map(f=>f.entityId)).size===1&&new Set(buyers.map(f=>f.token)).size===1,'buyer-and-reference-same-entity');
 check(supplier.every(s=>buyers.every(b=>s.entityId!==b.entityId&&s.token!==b.token)),'supplier-distinct-from-buyer');
 const organizations=[...new Set(findings.filter(f=>f.categoryId==='organization').map(f=>f.text))].map(text=>{
  const mentions=findings.filter(f=>f.categoryId==='organization'&&f.text===text);
  check(new Set(mentions.map(f=>f.entityId)).size===1&&new Set(mentions.map(f=>f.suggestedToken)).size===1,'organization-consistency:'+text);
  return {text,mentions:mentions.length,entityIds:[...new Set(mentions.map(f=>f.entityId))],tokens:[...new Set(mentions.map(f=>f.suggestedToken))]};
 });
 check(!scanned.some(f=>f.text.includes('EXAMPLE-NOT-ID-001')&&f.categoryId==='idcard'),'decoy-not-an-id');
 return {status:failures.length?'FAIL':'PASS',workspaceId:capture.workspaceId,documents:resolve.documents.length,actualFindings:findings.length,informationalExpectedFindings:14,countUsedAsAdmissionGate:false,resolveStats:resolve.stats,contexts,organizations,failures,limits:['Verifies captured grouping state; final safe text, images, publication and native cleanup require their own evidence.']};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2]||!process.argv[3])throw Error('USAGE: node audit-step03.mjs <raw-capture.json> <current-step01-materials.json> [output.json]');
 const bytes=fs.readFileSync(process.argv[2]),proofBytes=fs.readFileSync(process.argv[3]);
 const report={auditedUtc:new Date().toISOString(),captureSha256:hash(bytes),proofSha256:hash(proofBytes),...auditGroups(json(bytes),json(proofBytes))};
 const output=process.argv[4]||path.join(path.dirname(process.argv[2]),'step03-independent-audit.json');
 fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,status:report.status,actualFindings:report.actualFindings,contexts:report.contexts,failures:report.failures}));
 if(report.status!=='PASS')process.exitCode=1;
}
