import test from 'node:test';
import assert from 'node:assert/strict';
import { sensitiveCategoryCatalog, SENSITIVE_RULE_SET_VERSION,
  SENSITIVE_POLICY_VERSION, SENSITIVE_FOLDING_VERSION } from '../../paddle-build/paddle-20261115-05/source/desktop/shared/sensitive-contract.ts';
import { caseFailure } from '../../paddle-build/paddle-20261115-05/source/desktop/shared/case-contract.ts';

let api = {};
try { api = await import('./step03-guard.mjs'); } catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
}
const evaluate = input => {
  assert.equal(typeof api.evaluateStep03, 'function', 'pure step03 guard must exist');
  return api.evaluateStep03(input);
};
const workspaceId = '00000000-0000-4000-8000-000000000012';
const sourceBindings = Array.from({length:6}, (_,i) => ({documentId:`doc-${i}`,textLength:12,textSha256:String(i).repeat(64)}));
const stats = {findingCount:0,verifiedCount:0,unverifiedCount:0,supersededCount:0,supersededByCategory:{},
  vetoedCount:0,vetoedByCategory:{},nestedCount:0,nestedTruncated:false,overlapCount:0,nestedCandidates:[],byCategory:{}};
const scanView = {stale:false,receipt:{ruleSetVersion:SENSITIVE_RULE_SET_VERSION,policyVersion:SENSITIVE_POLICY_VERSION,
  foldingVersion:SENSITIVE_FOLDING_VERSION,enabled:sensitiveCategoryCatalog.categories.map(c=>c.id),disabled:[],
  documents:sourceBindings.map(source=>({...source,findings:[],stats:structuredClone(stats)}))}};
const button = (name, enabled=true) => ({name,type:'Button',enabled,offscreen:false});
const panel = rows => ({present:true,rows,alerts:[]});
const unready=caseFailure(workspaceId,'SENSITIVE_REVIEW_INPUT_INVALID').error;
const expectedNoneAlert=`${unready.message}（${unready.code}）`;
function fixture(phase='recognition-ready') {
  const input={phase,workspaceId,expectedWorkspaceId:workspaceId,expectedSources:structuredClone(sourceBindings),
    scanView:structuredClone(scanView),resolveState:'none',
    evidenceRefs:{workspaceId,scan:{path:'synthetic/current-scan.json',sha256:'a'.repeat(64)},
      resolve:{path:'synthetic/current-v2-capture.json',sha256:'b'.repeat(64)},
      parsedSources:{path:'synthetic/independent-parsed-sources.json',sha256:'c'.repeat(64)}},
    choices:sensitiveCategoryCatalog.categories.map(c=>({label:c.label,state:'On',enabled:true})),
    panels:{recognition:panel([button('运行本案识别'),button('保存类别选择',false)]),
      reviewActions:panel([button('读取本案复核数据'),button('生成初始跨文件分组'),
        {name:'识别已有结果，尚无可读取的分组回执。',type:'Text'}]),
      reviewSnapshot:panel([]),otherAlerts:[]}};
  if(phase==='recognition-ready'){
    input.panels.reviewActions={present:false,rows:[],alerts:[]};
    input.panels.reviewSnapshot={present:false,rows:[],alerts:[]};
  }else input.panels.recognition={present:false,rows:[],alerts:[]};
  return input;
}
test('loaded default categories admit only a single recognition intent',()=>{
  assert.equal(evaluate(fixture()).status,'READY_FOR_SINGLE_RECOGNITION');
});
test('wrong workspace is blocked before any action',()=>{
  const input=fixture();input.workspaceId='different';assert.equal(evaluate(input).status,'BLOCKED');
});
test('matching blank or malformed workspace values never count as a case binding',()=>{
  for(const value of ['', 'wrong-case']){
    const input=fixture();input.workspaceId=value;input.expectedWorkspaceId=value;
    assert.equal(evaluate(input).status,'BLOCKED');
  }
});
test('recognition-ready cannot silently discard review panels or their diagnostics',()=>{
  for(const key of ['reviewActions','reviewSnapshot']){
    const input=fixture();input.panels[key]=panel([]);
    input.panels[key].alerts=['SENSITIVE_REVIEW_INPUT_INVALID'];
    assert.equal(evaluate(input).status,'BLOCKED');
  }
});
test('missing or duplicate recognition button is a flow error',()=>{
  const missing=fixture();missing.panels.recognition.rows=[];
  assert.ok(evaluate(missing).failures.includes('FLOW_CONTROL:运行本案识别'));
  const duplicate=fixture();duplicate.panels.recognition.rows.push(button('运行本案识别'));
  assert.equal(evaluate(duplicate).status,'BLOCKED');
});
test('offscreen, disabled, changed or incomplete default selection blocks recognition',()=>{
  for(const change of [i=>i.panels.recognition.rows[0].enabled=false,
    i=>i.panels.recognition.rows[0].offscreen=true,i=>i.choices.pop(),i=>i.choices[0].state='Off',
    i=>i.panels.recognition.rows[1].enabled=true]){
    const input=fixture();change(input);assert.equal(evaluate(input).status,'BLOCKED');
  }
});
test('before scan, missing receipt never admits group preparation',()=>{
  const input=fixture('group-preparation');input.scanView={receipt:null,stale:true};
  assert.equal(evaluate(input).status,'BLOCKED');
});
test('fresh independently source-bound scan and missing resolve admit preparation only',()=>{
  const input=fixture('group-preparation');
  input.panels.reviewSnapshot.alerts=[expectedNoneAlert];
  const result=evaluate(input);
  assert.equal(result.status,'PREPARATION_ONLY');assert.equal(result.step3Pass,false);
  assert.deepEqual(result.pendingSnapshotAlerts,input.panels.reviewSnapshot.alerts);
  assert.equal(result.requiresSnapshotDiagnosisReview,true);
});
test('preparation requires same-case preserved scan, None-state and independent source evidence references',()=>{
  const input=fixture('group-preparation');delete input.evidenceRefs;
  assert.equal(evaluate(input).status,'BLOCKED');
  const wrong=fixture('group-preparation');wrong.evidenceRefs.workspaceId='different';
  assert.equal(evaluate(wrong).status,'BLOCKED');
});
test('a real unrelated snapshot error blocks even when resolve is absent',()=>{
  const input=fixture('group-preparation');input.panels.reviewSnapshot.alerts=['应用连接异常（TRANSPORT_ERROR）'];
  assert.equal(evaluate(input).status,'BLOCKED');
});
test('snapshot diagnosis by itself never substitutes for preparation evidence',()=>{
  const input=fixture('group-preparation');input.panels.reviewActions.rows=[];
  input.panels.reviewSnapshot.alerts=['SENSITIVE_REVIEW_INPUT_INVALID'];
  assert.equal(evaluate(input).status,'BLOCKED');
});
test('stale, malformed, duplicate, changed-source and unknown-resolution inputs block grouping',()=>{
  for(const change of [i=>i.scanView.stale=true,i=>delete i.scanView.receipt.policyVersion,
    i=>i.scanView.receipt.documents[1].documentId=i.scanView.receipt.documents[0].documentId,
    i=>i.expectedSources[0].textSha256='f'.repeat(64),i=>i.resolveState='unknown']){
    const input=fixture('group-preparation');change(input);assert.equal(evaluate(input).status,'BLOCKED');
  }
});
test('actions-panel or other-panel alerts never receive the preparation exception',()=>{
  for(const panelName of ['reviewActions','otherAlerts']){
    const input=fixture('group-preparation');
    if(panelName==='otherAlerts')input.panels.otherAlerts=['real failure'];
    else input.panels[panelName].alerts=['SENSITIVE_REVIEW_INPUT_INVALID'];
    assert.equal(evaluate(input).status,'BLOCKED');
  }
});
test('group preparation cannot discard a recognition panel still mounted or reporting errors',()=>{
  const input=fixture('group-preparation');input.panels.recognition=panel([]);
  input.panels.recognition.alerts=['real recognition failure'];assert.equal(evaluate(input).status,'BLOCKED');
});
test('completion cannot retain pending alerts or a missing committed resolution',()=>{
  const input=fixture('complete');input.panels.reviewSnapshot.alerts=['SENSITIVE_REVIEW_INPUT_INVALID'];
  assert.equal(evaluate(input).status,'BLOCKED');
  input.panels.reviewSnapshot.alerts=[];assert.equal(evaluate(input).status,'BLOCKED');
});
test('unsupported phase cannot report readiness',()=>{
  assert.equal(evaluate(fixture('skip-to-pass')).status,'BLOCKED');
});
