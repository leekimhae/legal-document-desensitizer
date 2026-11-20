import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {runR18SingleMaterialStep03} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/single-material-step03.mjs';
import {run} from '../../artifacts/WB-08/r18-step03-single-20261120-06/local-tools/prepare-step03.mjs';

const prior = index=>JSON.parse(fs.readFileSync(new URL(
  '../../artifacts/WB-08/r18-step03-single-20261120-05/state/main/received/response-'+
  String(index).padStart(4,'0')+'.json',import.meta.url),'utf8')).report;
const basic = Object.fromEntries(['admission','start','create','import','verifyImport','parse']
  .map((name,index)=>[name,prior(index+1)]));
const pending = prior(7);
const parsed = prior(13);
const workspaceId = pending.workspaceId;
const reachedChain = Error('TEST_REACHED_CHAIN');

function fixture(responses, options={}){
  let now=0;
  const calls=[];
  const pauses=[];
  const result=runR18SingleMaterialStep03({
    async invoke(_phase,id){
      const entries=responses[id];
      const value=Array.isArray(entries)?entries.shift():entries;
      assert(value,'unexpected request '+id);
      calls.push({id,started:now});
      now+=value.ms??0;
      return value.report??value;
    },
    prepareChain:id=>{assert.equal(id,workspaceId);throw reachedChain;},
    clock:()=>now,pause:ms=>{pauses.push(ms);now+=ms;},
    ...options,
  });
  return {result,calls,pauses};
}

test('06 accepts the archived valid parse receipt on the final in-flight poll',async()=>{
  assert.deepEqual([pending.specialStatus,parsed.specialStatus],['PENDING','TXT_PARSE_PASS_NO_OCR']);
  const observations=[...Array(9).fill({report:pending,ms:7000}),{report:parsed,ms:12000}];
  const {result,calls,pauses}=fixture({...basic,observeParse:observations});
  await assert.rejects(result,error=>error===reachedChain);
  assert.deepEqual(calls.filter(row=>row.id==='observeParse').map(row=>row.started),
    [0,9000,18000,27000,36000,45000,54000,63000,72000,81000]);
  assert.deepEqual(pauses,Array(9).fill(2000));
  assert.equal(calls.filter(row=>row.id==='parse').length,1);
});

test('06 times out at or beyond 90000 ms without starting another poll on persistent PENDING',async()=>{
  for(const finalMs of [7000,12000]){
    const observations=[...Array(9).fill({report:pending,ms:7000}),{report:pending,ms:finalMs}];
    const {result,calls,pauses}=fixture({...basic,observeParse:observations});
    await assert.rejects(result,/R18_TIMEOUT_OBSERVEPARSE/u);
    assert.equal(calls.filter(row=>row.id==='observeParse').length,10);
    assert(pauses.every(ms=>ms===2000));
  }
});

test('a last in-flight parse response still rejects errors, unexpected pages and workspace drift',async()=>{
  const scenarios=[
    [{...parsed,errors:['PRODUCT_ERROR']},/R18_FAILED_OBSERVEPARSE/u],
    [{...parsed,page02:false},/R18_FAILED_OBSERVEPARSE/u],
    [{...parsed,workspaceId:'00000000-0000-0000-0000-000000000000'},/R18_WORKSPACE_DRIFT/u],
  ];
  for(const [report,error] of scenarios){
    const {result,calls}=fixture({...basic,observeParse:[...Array(9).fill({report:pending,ms:7000}),{report,ms:12000}]});
    await assert.rejects(result,error);
    assert.equal(calls.filter(row=>row.id==='observeParse').length,10);
  }
});

test('host import, recognition and resolve have independent budgets at seven seconds per round-trip',async()=>{
  const scan='a'.repeat(64);
  const resolve='b'.repeat(64);
  const receipts=(count,waiting,complete)=>[
    ...Array(count).fill({report:{status:waiting},ms:7000}),{report:complete,ms:7000},
  ];
  const {result,calls,pauses}=fixture({
    ...basic,
    verifyImport:receipts(6,'UNKNOWN',basic.verifyImport),
    observeParse:[{report:parsed,ms:7000}],
    exportSettled:{complete:true,materials:1},
    categories:{status:'POLICY_READ_ON02',policyValidationPassed:true,entered03:false},
    detect:{status:'SUBMITTED_ON02_ONCE',entered03:false},
    recognize:receipts(12,'PENDING',{status:'RECEIPT_OBSERVED'}),
    capture:{complete:true},
    review:{status:'GROUP_PREPARATION_VIEW_ONLY'},
    group:{status:'SUBMITTED_REQUIRES_RESOLVE_AUDIT',submitted:true},
    resolve:receipts(12,'RESOLVE_PENDING',{status:'RESOLVE_OBSERVED_REQUIRES_AUDIT',scanSha256:scan,resolveSha256:resolve}),
    snapshot:{status:'READ_REVIEW_DATA_REFRESH_SUBMITTED',scanContainerSha256:scan,resolveContainerSha256:resolve},
  },{
    prepareChain:id=>assert.equal(id,workspaceId),
    readEvidence:()=>null,
    stageProof:(name,data)=>({name,sha256:createHash('sha256').update(data).digest('hex')}),
    audit:{
      scan:()=>({run,status:'CURRENT_SCAN_VALID',valid:true,workspaceId,sourceBindings:[{}],scanContainerSha256:scan}),
      resolve:()=>({run,status:'CURRENT_RESOLVE_VALID',workspaceId,scanSha256:scan,resolveSha256:resolve}),
      snapshot:()=>({step3Pass:true,workspaceId,completion:{valid:true,resolveContainerSha256:resolve}}),
    },
  });
  assert.deepEqual([(await result).step3Pass,calls.filter(row=>row.id==='recognize').length,
    calls.filter(row=>row.id==='resolve').length],[true,13,13]);
  assert.equal(calls.filter(row=>row.id==='verifyImport').length,7);
  for(const action of ['parse','categories','detect','review','group','snapshot']) {
    assert.equal(calls.filter(row=>row.id===action).length,1,action);
  }
  assert(pauses.every(ms=>ms===2000));
});
