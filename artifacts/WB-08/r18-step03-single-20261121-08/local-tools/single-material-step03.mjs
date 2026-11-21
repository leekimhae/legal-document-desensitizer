import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout} from 'node:timers/promises';
import {run} from './prepare-step03.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const sha256 = /^[a-f0-9]{64}$/u;
const workspaceId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;

const hasNoErrors = errors => errors === undefined || Array.isArray(errors) && errors.length === 0;
const passiveMessage = '发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。（SENSITIVE_REVIEW_INPUT_INVALID）';
export function groupPreparationReady(report) {
  if (report.status !== 'GROUP_PREPARATION_VIEW_ONLY' || !hasNoErrors(report.errors) ||
      !Array.isArray(report.view?.errors) || !Array.isArray(report.rawDiagnostics) ||
      !report.rawDiagnostics.every(message => message === passiveMessage)) return false;
  const errors = report.view.errors;
  return report.reviewDiagnostic === 'CLEAR' && errors.length === 0 ||
    report.reviewDiagnostic === 'PASSIVE_SNAPSHOT_REFUSAL' && errors.length === 1 && errors[0] === passiveMessage &&
    report.rawDiagnostics.includes(passiveMessage);
}
const parseState = state => report => report.page02 === true &&
  report.specialStatus === state && Array.isArray(report.errors) && report.errors.length === 0;
export const parseCompleted = parseState('TXT_PARSE_PASS_NO_OCR');
export const hostObservation = Object.freeze({
  intervalMs:2000,
  budgetsMs:Object.freeze({
    verifyImport:60000,
    observeParse:90000,
    recognize:120000,
    resolve:120000,
  }),
});

// The caller owns transport and approval. Each call must use a verified R18
// call-table entry. A failed submission is never retried by this flow.
export async function runR18SingleMaterialStep03({
  invoke, prepareChain, readEvidence, audit, stageProof,
  clock = () => performance.now(), pause = setTimeout,
}) {
  let phase = 'basic';
  let workspace;
  async function call(id, accept) {
    const report = await invoke(phase, id);
    assert(report && accept(report), 'R18_FAILED_' + id.toUpperCase());
    if (workspace && Object.hasOwn(report,'workspaceId')) assert.equal(report.workspaceId, workspace, 'R18_WORKSPACE_DRIFT');
    return report;
  }
  const status = expected => report => report.status === expected &&
    hasNoErrors(report.errors) && hasNoErrors(report.view?.errors);
  async function observe(id, until, pending) {
    const {intervalMs,budgetsMs}=hostObservation;
    const budget=budgetsMs[id];
    const start = clock();
    let previous = start;
    const timeout = 'R18_TIMEOUT_' + id.toUpperCase();
    function elapsed() {
      const now = clock();
      assert(Number.isFinite(now) && now >= previous, timeout);
      previous = now;
      return now - start;
    }
    for (let attempt = 0; attempt < Math.ceil(budget / intervalMs); attempt++) {
      assert(elapsed() < budget, timeout);
      const report = await call(id, result => until(result) || pending(result));
      const remaining = budget - elapsed();
      // The deadline gates new observations. A valid completion from the
      // last admitted, transport-bounded request can still advance the flow.
      if (until(report)) return report;
      assert(remaining > 0, timeout);
      await pause(Math.min(intervalMs, remaining));
    }
    throw Error(timeout);
  }
  async function stage(name, proof) {
    const bytes = Buffer.from(JSON.stringify(proof, null, 2) + '\n');
    const receipt = await stageProof(name, bytes);
    assert(receipt?.name === name && receipt.sha256 === digest(bytes), 'R18_PROOF_STAGE_DIFFERS ' + name);
  }

  await call('admission', status('READ_ONLY_ADMISSION_PASS'));
  await call('start', status('SPECIAL_PRODUCT_STARTED'));
  const created = await call('create', status('SINGLE_CASE_CREATED'));
  workspace = created.workspace?.workspaceId;
  assert(workspaceId.test(workspace), 'R18_WORKSPACE_ID_REQUIRED');
  await call('import', result => result.stage === 'confirmed-once' && result.selected?.length === 1);
  await observe('verifyImport', status('PASS'), status('UNKNOWN'));
  await call('parse', result => result.status === 'NOT_EXECUTED' && result.reason === 'SPECIAL_STAY02_NO_OCR_NO03' &&
    result.remainedOnPage === '02' && !result.error);
  await observe('observeParse', parseCompleted, parseState('PENDING'));

  await prepareChain(workspace);
  phase = 'chain';
  const settled = await call('exportSettled', result => result.complete === true && result.materials === 1);
  await call('categories', result => result.status === 'POLICY_READ_ON02' && result.policyValidationPassed === true &&
    result.entered03 === false);
  await call('detect', result => result.status === 'SUBMITTED_ON02_ONCE' && result.entered03 === false);
  await observe('recognize', status('RECEIPT_OBSERVED'), status('PENDING'));
  const captureScan = await call('capture', result => result.complete === true);
  const scan = await audit.scan(await readEvidence(captureScan, settled));
  assert(scan?.run === run && scan.status === 'CURRENT_SCAN_VALID' && scan.valid === true && scan.workspaceId === workspace &&
    scan.sourceBindings?.length === 1 && sha256.test(scan.scanContainerSha256), 'R18_CURRENT_SCAN_AUDIT_FAILED');
  await stage('step03-current-scan-valid.json', scan);

  await call('review', groupPreparationReady);
  await call('group', result => result.status === 'SUBMITTED_REQUIRES_RESOLVE_AUDIT' && result.submitted === true);
  const resolved = await observe('resolve', status('RESOLVE_OBSERVED_REQUIRES_AUDIT'), status('RESOLVE_PENDING'));
  const captureResolve = await call('capture', result => result.complete === true);
  const resolve = await audit.resolve(await readEvidence(captureResolve, settled));
  assert(resolve?.run === run && resolve.status === 'CURRENT_RESOLVE_VALID' && resolve.workspaceId === workspace &&
    resolve.scanSha256 === scan.scanContainerSha256 && resolve.scanSha256 === resolved.scanSha256 &&
    sha256.test(resolve.resolveSha256) && resolve.resolveSha256 === resolved.resolveSha256, 'R18_CURRENT_RESOLVE_AUDIT_FAILED');
  await stage('step03-resolve-valid.json', resolve);

  await call('snapshot', result => result.status === 'READ_REVIEW_DATA_REFRESH_SUBMITTED' &&
    result.scanContainerSha256 === scan.scanContainerSha256 && result.resolveContainerSha256 === resolve.resolveSha256);
  const captureSnapshot = await call('capture', result => result.complete === true);
  const verification = await audit.snapshot(await readEvidence(captureSnapshot, settled));
  assert(verification?.step3Pass === true && verification.workspaceId === workspace && verification.completion?.valid === true &&
    verification.completion.resolveContainerSha256 === resolve.resolveSha256, 'R18_SNAPSHOT_AUDIT_FAILED');
  return {run, workspaceId:workspace, step3Pass:true, fullR4Allowed:false, ocrAllowed:false, verification};
}
