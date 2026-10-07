import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {signatureV2Contract,signatureRecordV2Schema,signaturePublicationBindingSchema} from '../../desktop/shared/signature-v2-contract.ts';
import {canonicalJson} from '../../desktop/electron/case/commit-container.ts';
import {signatureCalculationSchema} from '../../desktop/electron/release/release-sign-engine-session.ts';
import {signatureParamsSchema,sidecarRequestSchema} from '../../desktop/shared/sidecar-contract.ts';
import {SENSITIVE_POLICY_VERSION,SENSITIVE_RULE_SET_VERSION} from '../../desktop/shared/sensitive-contract.ts';
function fixture(){const record={recordVersion:'release-signature-v2',releaseId:randomUUID(),manifestDigest:'a'.repeat(64),
 reviewer:'lawyer-001',ruleSetVersion:SENSITIVE_RULE_SET_VERSION,policyVersion:SENSITIVE_POLICY_VERSION,
 reportDigest:'b'.repeat(64),reportDocumentCount:1,reportRefusedCount:0,materialCount:3,materialRoot:'c'.repeat(64),
 signedAt:'2026-10-07T10:00:00.000Z',correlationId:randomUUID(),workspaceId:randomUUID(),epochId:randomUUID(),
 headDigest:'d'.repeat(64),sourcePlanDigest:'e'.repeat(64)};
 record.recordDigest=createHash('sha256').update(canonicalJson(record)).digest('hex').slice(0,32);return record;}
test('v2 signature calculation accepts closed activation binding and detects changed bindings',()=>{
 const record=fixture(),line=JSON.stringify(record)+'\n';assert.equal(signatureCalculationSchema.safeParse({record,line}).success,true);
 for(const change of [{headDigest:'f'.repeat(64)},{epochId:randomUUID()},{sourcePlanDigest:'f'.repeat(64)},{extra:true}]){
  const changed={...record,...change};assert.equal(signatureCalculationSchema.safeParse({record:changed,line:JSON.stringify(changed)+'\n'}).success,false);}
});
test('v2 signature wire binding is closed; v1 requests retain their original shape',()=>{
 const record=fixture(),base={manifestBase64:'e30=',manifestSha256:record.manifestDigest,report:null,materialReadings:[{path:'safety-report.json',byteSize:1,digest:'a'.repeat(64)}],
 reviewer:record.reviewer,signedAt:record.signedAt,correlationId:record.correlationId,ledgerBase64:null};
 assert.equal(signatureParamsSchema.safeParse(base).success,true);
 const publicationBinding={workspaceId:record.workspaceId,epochId:record.epochId,headDigest:record.headDigest,sourcePlanDigest:record.sourcePlanDigest};
 assert.equal(signatureParamsSchema.safeParse({...base,publicationBinding}).success,true);
 assert.equal(signatureParamsSchema.safeParse({...base,publicationBinding:{...publicationBinding,extra:true}}).success,false);
 const frame={protocolVersion:1,type:'request',caseId:record.workspaceId,jobId:randomUUID(),requestId:randomUUID(),
  method:'sensitive.signature',timeoutMs:60000,params:{...base,publicationBinding}};
 assert.equal(sidecarRequestSchema.safeParse(frame).success,true);
 assert.equal(sidecarRequestSchema.safeParse({...frame,caseId:randomUUID()}).success,false);
});
test('v2 signature has a separate strict schema pin',async()=>{
 const pin=JSON.parse(await readFile('contracts/sensitive/release-signature-v2.json','utf8'));
 assert.deepEqual(pin,{...signatureV2Contract,recordSchema:z.toJSONSchema(signatureRecordV2Schema),
  bindingSchema:z.toJSONSchema(signaturePublicationBindingSchema)});
 assert.equal(pin.recordSchema.additionalProperties,false);assert.equal(pin.bindingSchema.additionalProperties,false);
});
