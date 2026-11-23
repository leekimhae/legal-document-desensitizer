export const run='r4-round18-20261124-33';
export const task='WB08-R4-ROUND18-20261124-33';
export const networkTask='WB08-R4-ROUND18-NETWORK-20261124-33';
export const install=String.raw`C:\PaddleCandidate-09\CaseRedactor-Paddle`;
export const guestParent=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
export const guestRoot=guestParent+'\\'+run;
export const networkRoot=guestParent+'\\r4-round18-network-20261124-33';
export const outputName='WB08-R4-Round18-20261124-33';
export const outputRoot=String.raw`C:\Users\小李\Desktop`+'\\'+outputName;
export const account='DESKTOP-NTBK127\\小李';
export const lock32='482702c8c20449d4b3de70b4dc1f7fd2d75fe86d';
export const budgets={preCreate:30000,import:180000,parseOcr:1800000,detect:300000,resolve:300000,
  review:300000,preview:600000,publication:300000,access:600000,recovery:600000,reopen:300000,negative:300000};
export const intervalMs=2000;
const operatorEvidenceMs=1_800_000;
const guestRequestWaitMs=360_000;
const guestAckGraceMs=900_000;
const runnerReadyMs=1_800_000;
const closeoutReserveMs=1_800_000;
const guestEngineControlMs=600_000;
const engineResponseGraceMs=120_000;
const engineStep=/^step0[6-9]-/u;
export const previewSettlementGoals=Object.freeze({
  'step05-suggestion':'suggestion','step05-plan':'plan','step05-render':'render','step05-text':'text',
  'step05-show-page1':'page1','step05-show-page2':'page2','step05-unconfirmed-check':'unconfirmed',
  'step05-confirm':'confirm','step05-readiness':'readiness',
});
const phaseByPrefix={
  step04:'review',step05:'preview',step06:'publication',step07:'access',
  step08:'recovery',step09:'reopen',step10:'negative',
};
export function requestBudgetMs(step){
  if(engineStep.test(step.id)){
    // V2 plan waits for the reviewer edit and then for the plan button.
    const waits=step.id==='step07-v2-plan'?2:1;
    return waits*guestEngineControlMs+engineResponseGraceMs;
  }
  if(step.id.startsWith('step05-')){
    // The pre-action idle gate and the post-action readback each have their own bound.
    const waits=Object.hasOwn(previewSettlementGoals,step.id)?2:1;
    return waits*budgets.preview+engineResponseGraceMs;
  }
  if(step.id==='step04-manual-revoke'){
    // Existing pre-action idle gate, the withdrawal readback, then review-idle proof.
    return 2*budgets.review+210_000+engineResponseGraceMs;
  }
  if(step.id.startsWith('step04-')||step.id==='open-manual-load'){
    return 2*budgets.review+engineResponseGraceMs;
  }
  return budgets[step.budget??phaseByPrefix[step.id.split('-')[0]]]??180_000;
}

const one=(id,entry=id)=>({id,entry});
const observe=(id,entry,budget)=>({id,entry,budget});
const witness=(id,budget)=>({id,budget,witness:true});
const list=text=>text.split(' ').map(id=>one(id));
export const priorWitnessIds=Object.freeze([
  'parse-evidence','review-evidence','page1-evidence','page2-evidence','unconfirmed-evidence','preview-evidence',
]);
// Ordered calls only. Repeated observations never submit the operation again.
export const steps=[
  one('start'),one('create','pre-create'),one('import','import-six'),observe('verify-import','verify-six','import'),
  one('parse','step02-activate'),observe('observe-parse','step02-observe','parseOcr'),one('settled','export-settled'),
  one('categories','load-policy'),one('save-policy'),one('detect','run-recognition-once'),observe('recognize','read-recognition','detect'),
  one('scan','capture-review'),one('review','load-review'),one('group','generate-groups-once'),
  observe('initial-resolve','read-resolve','resolve'),one('capture-initial','capture-review'),
  ...list('prepare-name-split submit-name-split-once'),observe('split','observe-split','resolve'),
  one('capture-split','capture-review'),one('refresh','refresh-review-only'),one('snapshot','capture-review'),
  ...list('step04-name-confirm step04-name-edit step04-name-revoke step04-name-keep step04-name-final step04-buyer-confirm step04-enterprise-plan step04-enterprise-apply step04-email-plan step04-email-apply step04-name-batch-plan step04-name-batch-apply open-manual-load step04-manual-plan step04-manual-apply step04-manual-revoke'),
  ...list('step05-read step05-expand-coordinates step05-suggestion step05-plan step05-render step05-text step05-show-page1 step05-page1-into-view'),
  ...list('step05-show-page2 step05-page2-into-view step05-unconfirmed-check step05-confirm step05-readiness'),
  ...list('step06-enter step06-publish-tab step06-reviewer step06-plan step06-publish step06-confirm-publication step06-post-publish-status step06-sign-tab step06-sign step06-sign-status'),
  witness('publication-evidence','publication'),
  witness('b07-revoked-ui','access'),witness('b07-expired-ui','access'),
  witness('v2-review-evidence','publication'),witness('b07-v1-before-switch-ui','access'),
  ...list('step07-publish-tab step07-v2-plan step07-v2-publish step07-v2-confirm-publication'),
  witness('b07-superseded-ui','access'),witness('b07-v2-read-ui','access'),witness('b07-server-audit','access'),
  one('close-before-recovery'),one('start-recovery'),one('open-recovery','open-bound-case'),
  ...list('step08-recovery-tab step08-status step08-create'),witness('vault-created','recovery'),
  one('step08-verify'),witness('vault-verified','recovery'),
  ...list('step08-warnings step08-actor step08-check-five step08-confirm-warnings step08-recover'),
  witness('recovery-evidence','recovery'),one('close-positive'),one('reopen'),one('open-original','step09-open-positive'),
  ...list('step09-sign-tab step09-current step09-recovery-tab step09-audit step09-mapping-status step09-mapping-verify'),
  witness('reopen-evidence','reopen'),one('close-reopened'),one('start-negative'),
  ...list('step10-create-negative step10-import-negative'),observe('verify-negative','step10-verify-negative-import','import'),
  one('negative-parse','step10-parse-negative-once'),observe('observe-negative','step10-observe-negative','negative'),one('close-negative'),
  one('postcheck','run-postcheck'),witness('closeout-evidence','reopen'),
];

// Budget every step's host response, guest handoffs and any operator pause.
// The acknowledgement grace includes receipt fetch, evidence checks and ACK delivery.
const plannedMainMs=runnerReadyMs+closeoutReserveMs+steps.reduce((total,step)=>
  total+requestBudgetMs(step)+guestRequestWaitMs+guestAckGraceMs+
  (step.witness?operatorEvidenceMs:(budgets[step.budget]??0)),0);
const dayMs=86_400_000;
export const timing=Object.freeze({
  operatorEvidenceMs,guestRequestWaitMs,guestAckGraceMs,runnerReadyMs,closeoutReserveMs,guestEngineControlMs,engineResponseGraceMs,
  plannedMainMs,mainExecutionLimitHours:Math.ceil(plannedMainMs/dayMs)*24,
});

