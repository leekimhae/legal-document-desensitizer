import test from 'node:test';
import assert from 'node:assert/strict';
import {validPublicationIntegrationProof} from '../../tools/wb05/verify-publication-integration.mjs';
function fixture(){const hashes=Object.fromEntries(Array.from({length:101},(_,i)=>[`source-${i}`,'a'.repeat(64)]));
 const total={tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0};
 const names=['scoped','isolated-prepare','test_publish_prepare_v2.py','test_publish_plan_worker.py','test_publish_sealed_package_worker.py','test_publish_sealed_case_binding.py','typecheck','lint','schema:check'];
 return {scope:'publication-integration-development-checkpoint',base:'a'.repeat(40),startedAt:'2026-10-07T10:00:00.000Z',endedAt:'2026-10-07T10:00:01.000Z',closed:false,productionReady:false,
  fullBusinessJourney:false,signingVerified:false,controlledAuthorizationVerified:false,migrationVerified:false,formalWB051112:false,
  sourcesBefore:hashes,sourcesAfter:{...hashes},cleanup:{newOwnedRoots:[],nativeProcesses:[]},steps:names.map((name,i)=>({name,exitCode:0,signal:null,totals:i<6?total:null}))};}
test('WB05 development receipt refuses source drift, skipped/failed work and process/file residue',()=>{
 assert.equal(validPublicationIntegrationProof(fixture()),true);
 for(const change of [value=>value.sourcesAfter['source-1']='b'.repeat(64),value=>value.steps[1].exitCode=1,
  value=>value.steps[1].totals={...value.steps[1].totals,skipped:1},value=>value.cleanup.newOwnedRoots.push('wb05-owned'),
  value=>value.cleanup.nativeProcesses.push({ProcessId:1}),value=>value.steps.pop(),value=>value.steps[5].name='another-check',
  value=>value.steps[2].totals=null]){
  const value=fixture();change(value);assert.equal(validPublicationIntegrationProof(value),false);}
});
test('WB05 publication integration receipt cannot be promoted to product/formal acceptance',()=>{
 const value=fixture();value.closed=true;assert.equal(validPublicationIntegrationProof(value),false);
 const other=fixture();other.productionReady=true;assert.equal(validPublicationIntegrationProof(other),false);
 const formal=fixture();formal.formalWB051112=true;assert.equal(validPublicationIntegrationProof(formal),false);
});
