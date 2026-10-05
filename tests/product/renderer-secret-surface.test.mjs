import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { releaseRequestSchema } from '../../desktop/shared/release-contract.ts';
import { auditReadViewSchema,auditVerifyViewSchema,auditEntityProjectionSchema,auditDocumentProjectionSchema } from '../../desktop/shared/release-audit-contract.ts';
const id='11111111-2222-4333-8444-555555555555';
test('release surfaces reject secrets, plaintext rows and arbitrary filesystem selectors at every new action',()=>{
  const requests=[{action:'recovery.warning'},{action:'recovery.confirm',actor:'lawyer-001',warningSha256:'a'.repeat(64),warningText:'five facts'},
    {action:'recovery.run',grantId:'a'.repeat(32),clientToken:id},{action:'audit.read',limit:50},{action:'audit.verify'},
    {action:'release.sign',releaseId:id,manifestSha256:'a'.repeat(64),safetyReportDigest:'b'.repeat(64),reviewer:'lawyer-001',clientToken:id}];
  for(const request of requests){const base={protocolVersion:1,requestId:id,workspaceId:id,...request};
    assert.equal(releaseRequestSchema.safeParse(base).success,true,request.action);
    for(const field of ['secret','master','records','outputPath','logPath','surfaceForms'])assert.equal(releaseRequestSchema.safeParse({...base,[field]:'private'}).success,false,`${request.action}/${field}`);
  }
});
test('audit projections carry bounded metadata and exact issue codes instead of private objects',()=>{
  const read={entries:[],total:0,truncated:false},verify={ok:true,claims:{tokens:null,envelope:true,binding:true},issues:[]};
  for(const [schema,value] of [[auditReadViewSchema,read],[auditVerifyViewSchema,verify]])for(const field of ['records','secret','envelope','documents','path'])assert.equal(schema.safeParse({...value,[field]:'private'}).success,false);
  assert.equal(auditVerifyViewSchema.safeParse({...verify,issues:[{code:'private',detail:'original body'}]}).success,false);
  assert.equal(auditEntityProjectionSchema.safeParse({entityId:'e1',categoryId:'name',token:'【姓名1】',ordinal:1,surfaceForms:['original']}).success,false);
  assert.equal(auditDocumentProjectionSchema.safeParse({documentId:'d1',findings:[{entityId:'e1',suggestedToken:'【姓名1】',context:'original'}]}).success,false);
});
test('delivered release controls never collect a passphrase or submit a filesystem path',async()=>{
  const source=await readFile('desktop/renderer/src/ReleasePanel.tsx','utf8');
  assert.equal(/type\s*=\s*["']password|\b(?:master|passphrase|outputPath|logPath)\s*:/u.test(source),false);
  for(const action of ['release.sign','recovery.warning','recovery.confirm','recovery.run','audit.read','audit.verify'])assert.ok(source.includes(`action: '${action}'`));
});
