export const run='r4-round18-20261123-27';
export const task='WB08-R4-ROUND18-20261123-27';
export const networkTask='WB08-R4-ROUND18-NETWORK-20261123-27';
export const install=String.raw`C:\PaddleCandidate-09\CaseRedactor-Paddle`;
export const guestParent=String.raw`C:\Users\Public\Documents\WB08-Acceptance\tool-checks`;
export const guestRoot=guestParent+'\\'+run;
export const networkRoot=guestParent+'\\r4-round18-network-20261123-27';
export const outputName='WB08-R4-Round18-20261123-27';
export const outputRoot=String.raw`C:\Users\小李\Desktop`+'\\'+outputName;
export const account='DESKTOP-NTBK127\\小李';
export const lock26='d5a9e3d9258d0aecd1ef4886bfa5d1c4cd747ce6';
export const budgets={preCreate:30000,import:180000,parseOcr:1800000,detect:300000,resolve:300000,
  review:300000,preview:600000,publication:300000,access:600000,recovery:600000,reopen:180000,negative:300000};
export const intervalMs=2000;
const operatorEvidenceMs=1_800_000;
const guestRequestWaitMs=360_000;
const guestAckGraceMs=900_000;
const runnerReadyMs=1_800_000;
const closeoutReserveMs=1_800_000;
const phaseByPrefix={
  step04:'review',step05:'preview',step06:'publication',step07:'access',
  step08:'recovery',step09:'reopen',step10:'negative',
};
export function requestBudgetMs(step){
  return budgets[step.budget??phaseByPrefix[step.id.split('-')[0]]]??180_000;
}

const one=(id,entry=id)=>({id,entry});
const observe=(id,entry,budget)=>({id,entry,budget});
const witness=(id,budget)=>({id,budget,witness:true});
const list=text=>text.split(' ').map(id=>one(id));
// Ordered calls only. Repeated observations never submit the operation again.
export const steps=[
  one('start'),one('create','pre-create'),one('import','import-six'),observe('verify-import','verify-six','import'),
  one('parse','step02-activate'),observe('observe-parse','step02-observe','parseOcr'),one('settled','export-settled'),
  witness('parse-evidence','parseOcr'),one('categories','load-policy'),one('save-policy'),one('detect','run-recognition-once'),observe('recognize','read-recognition','detect'),
  one('scan','capture-review'),one('review','load-review'),one('group','generate-groups-once'),
  observe('initial-resolve','read-resolve','resolve'),one('capture-initial','capture-review'),
  ...list('prepare-name-split submit-name-split-once'),observe('split','observe-split','resolve'),
  one('capture-split','capture-review'),one('refresh','refresh-review-only'),one('snapshot','capture-review'),
  ...list('step04-name-confirm step04-name-edit step04-name-revoke step04-name-keep step04-name-final step04-buyer-confirm step04-enterprise-plan step04-enterprise-apply step04-email-plan step04-email-apply step04-name-batch-plan step04-name-batch-apply open-manual-load step04-manual-plan step04-manual-apply step04-manual-revoke'),
  witness('review-evidence','review'),
  ...list('step05-read step05-expand-coordinates step05-suggestion step05-plan step05-render step05-text step05-show-page1 step05-page1-into-view'),witness('page1-evidence','preview'),
  ...list('step05-show-page2 step05-page2-into-view'),witness('page2-evidence','preview'),one('step05-unconfirmed-check'),witness('unconfirmed-evidence','preview'),...list('step05-confirm step05-readiness'),
  witness('preview-evidence','preview'),
  ...list('step06-enter step06-publish-tab step06-reviewer step06-plan step06-publish step06-confirm-publication step06-post-publish-status step06-sign-tab step06-sign step06-sign-status'),
  witness('publication-evidence','publication'),
  witness('b07-revoked-ui','access'),witness('b07-expired-ui','access'),
  witness('v2-review-evidence','publication'),witness('b07-v1-before-switch-ui','access'),
  ...list('step07-publish-tab step07-v2-plan step07-v2-publish step07-v2-confirm-publication'),
  witness('b07-superseded-ui','access'),witness('b07-v2-read-ui','access'),witness('b07-server-audit','access'),
  one('close-before-recovery'),one('start-recovery'),one('open-recovery','open-bound-case'),
  ...list('step08-recovery-tab step08-status step08-create'),witness('vault-created','recovery'),
  ...list('step08-verify step08-warnings step08-actor step08-check-five step08-confirm-warnings step08-recover'),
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
  operatorEvidenceMs,guestRequestWaitMs,guestAckGraceMs,runnerReadyMs,closeoutReserveMs,
  plannedMainMs,mainExecutionLimitHours:Math.ceil(plannedMainMs/dayMs)*24,
});

