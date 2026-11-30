import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {caseScanReceiptSchema,sensitiveResolutionReceiptSchema} from '../../desktop/shared/sensitive-contract.ts';
import {releaseRequestSchema} from '../../desktop/shared/release-contract.ts';
import {randomUUID} from 'node:crypto';
const fixture=JSON.parse(await readFile('tests/product/fixtures/wave3-legacy-v4.json','utf8'));

test('historical vocabulary is not a licence to label the new alias variant v4',()=>{
 for(const [schema,key] of [[caseScanReceiptSchema,'scan'],[sensitiveResolutionReceiptSchema,'resolution']]){
  const receipt=structuredClone(fixture[key]);
  const org=receipt.documents.flatMap(d=>d.findings).find(f=>f.categoryId==='organization');
  org.variant='org-declared-alias';
  assert.equal(schema.safeParse({...receipt,ruleSetVersion:'sensitive-rules-v5'}).success,true);
  assert.equal(schema.safeParse(receipt).success,false);
 }
});

test('renderer cannot choose which recognition generation to sign',()=>{
 const request={protocolVersion:1,action:'release.sign',workspaceId:randomUUID(),requestId:randomUUID(),clientToken:randomUUID(),
  releaseId:randomUUID(),manifestSha256:'a'.repeat(64),safetyReportDigest:'b'.repeat(64),reviewer:'lawyer-001'};
 assert.equal(releaseRequestSchema.safeParse(request).success,true);
 assert.equal(releaseRequestSchema.safeParse({...request,recognitionVersion:'sensitive-rules-v4'}).success,false);
 assert.equal(releaseRequestSchema.safeParse({...request,ruleSetVersion:'sensitive-rules-v4'}).success,false);
});
