import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {deriveReleasePlanDigest} from '../../desktop/electron/release/release-plan-controller.ts';
const digest='a'.repeat(64),input={workspaceId:randomUUID(),releaseId:randomUUID(),
 readiness:{ready:true,contextDigest:digest,previewDigest:digest,renderDigest:digest,blockers:[]},
 provenance:{sourcePlanDigest:digest,indexDigest:digest,reportDigest:digest}};
test('WB05 release credential binds publication epoch and predecessor independently of case readiness',()=>{
 const publication={workspaceId:input.workspaceId,epochId:randomUUID(),headDigest:digest};
 const binding={...input,publication,caseHeadsDigest:digest};
 const original=deriveReleasePlanDigest(binding);
 assert.notEqual(original,deriveReleasePlanDigest(input));
 for(const changed of [{...publication,headDigest:'b'.repeat(64)},{...publication,epochId:randomUUID()}])
  assert.notEqual(original,deriveReleasePlanDigest({...binding,publication:changed}));
 assert.notEqual(original,deriveReleasePlanDigest({...binding,caseHeadsDigest:'c'.repeat(64)}));
 assert.throws(()=>deriveReleasePlanDigest({...binding,publication:{...publication,workspaceId:randomUUID()}}));
 assert.throws(()=>deriveReleasePlanDigest({...binding,caseHeadsDigest:undefined}));
});
