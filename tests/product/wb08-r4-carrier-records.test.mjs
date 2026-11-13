import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { validateRunManifest } from '../../tools/wb08/vm-full-batch/policy.mjs';
import { plannedReceiptBytes } from '../../tools/wb08/vm-full-batch/host-budget.mjs';
import { readCentralDirectory, readEntry } from '../../tools/portable/zip-read.mjs';

const root = new URL('../../artifacts/WB-08/r4-full-candidate-20261113/', import.meta.url);
const bytes = name => readFileSync(new URL(name, root));
const json = name => JSON.parse(bytes(name).toString('utf8').replace(/^\uFEFF/u, ''));
const sha = value => createHash('sha256').update(value).digest('hex');
const receipt = json('full-carrier-receipt.json');

test('actual independent full readback closes every prepared member without advancing acceptance', () => {
  assert.equal(receipt.status, 'R4_FULL_CARRIER_READBACK_PASS_NOT_ACCEPTANCE');
  assert.equal(receipt.sha256, '06fdc20782ea88567447defe24a88b605433cdf91bb997144ea13be0f96ae379');
  assert.equal(receipt.bytes, 2352514846);
  assert.equal(statSync(receipt.path).size, receipt.bytes);
  assert.equal(receipt.members, 30475);
  assert.equal(receipt.uncompressedBytes, 3848928291);
  assert.equal(sha(bytes('full-readback/entries.json')), receipt.entryManifestSha256);
  const actual = json('full-readback/entries.json');
  const expected = json('entry-manifest.json').map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 }));
  assert.deepEqual(actual, expected);
  assert.equal(actual.reduce((total, row) => total + row.bytes, 0), receipt.uncompressedBytes);
  const readback = json('full-readback/readback.json');
  for (const key of Object.keys(readback)) assert.deepEqual(receipt[key], readback[key]);
  for (const key of ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady',
    'actualBusinessAcceptance', 'sourceManifestSchemaChanged', 'modelBudgetChanged']) assert.equal(receipt[key], false);
});

test('full carrier is bound to actual ordinary deployment, real native pass and independent review', () => {
  assert.equal(sha(bytes('actual-native-nomodel.json')), receipt.noModelReceiptSha256);
  assert.equal(sha(bytes('independent-review.json')), receipt.independentReviewSha256);
  assert.equal(json('actual-native-nomodel.json').outcome.hostExitCode, 0);
  assert.equal(json('actual-native-nomodel.json').outcome.naturalHostExit, true);
  assert.equal(json('actual-native-nomodel.json').cleanup, true);
  assert.equal(json('independent-review.json').blockingFindings, 0);
  assert.equal(json('source-map-verification.json').changedMembers, 17);
});

test('external VM supplement binds the final full ZIP rather than a circular or old candidate digest', () => {
  const supplement = readFileSync(receipt.vmSupplement.path);
  assert.equal(supplement.length, receipt.vmSupplement.bytes);
  assert.equal(sha(supplement), receipt.vmSupplement.sha256);
  const scope = json('vm-supplement/files/scope.json');
  assert.equal(scope.task, 'WB08-VM-ACCEPTANCE-R4-20261113');
  assert.equal(scope.candidateBundle, 'C:\\WB08独立验收-R4-20261113\\WB08终测-20261112');
  const manifest = json('vm-supplement/files/manifest.json');
  assert.equal(manifest.candidateZipSha256, receipt.sha256);
  assert.equal(manifest.softwareManifestSha256, '8f2c89c6503b1bbc540ee4b7c3f10d2ee502bcf148aad215f50cb0308aa4d997');
  for (const row of manifest.members) {
    const raw = bytes('vm-supplement/files/' + row.path);
    assert.equal(raw.length, row.bytes);
    assert.equal(sha(raw), row.sha256);
  }
});

test('actual guest transfer and supplement installation retain exact reviewed bytes without business execution', () => {
  const staged = json('business-preparation/guest-prerequisite-readback.json');
  const installed = json('business-preparation/guest-supplement-installed.json');
  assert.equal(staged.status, 'R4_PREREQUISITE_TRANSFER_READBACK_PASS_NOT_BUSINESS');
  assert.equal(staged.entries.length, 5);
  const originals = ['actual-deployment.json', 'actual-native-nomodel.json',
    '../native-pin-candidate-20261113/native-attempt-03-pass/native-preflight-r4-3771ecd5-4234-4416-a734-d84be772b776.worker.json',
    '../native-pin-candidate-20261113/native-attempt-03-pass/native-preflight-r4-3771ecd5-4234-4416-a734-d84be772b776.wrapper.json'];
  for (const [index, name] of originals.entries()) {
    assert.equal(staged.entries[index].sha256, sha(bytes(name)));
    assert.equal(staged.entries[index].bytes, bytes(name).length);
  }
  assert.equal(staged.entries[4].sha256, receipt.vmSupplement.sha256);
  assert.equal(installed.status, 'R4_VM_SUPPLEMENT_INSTALLED_READBACK_PASS');
  assert.equal(installed.entries.length, 14);
  assert.equal(installed.firewallRulesExecuted, false);
  assert.equal(installed.sourceZipSha256, receipt.vmSupplement.sha256);
  for (const row of installed.entries) {
    const raw = bytes('vm-supplement/files/' + row.path);
    assert.equal(row.bytes, raw.length);
    assert.equal(row.sha256, sha(raw));
  }
  for (const evidence of [staged, installed]) {
    for (const key of ['businessStarted', 'ocr', 'budgetConsumed']) assert.equal(evidence[key], false);
  }
});

test('original preparation froze seven inputs and exact archived driver bytes before approval', () => {
  const base = 'business-preparation/d8434752-3f46-4f49-828e-ca6ae05f81bb/';
  const plan = json(base + 'preparation.json');
  const raw = bytes(base + 'run-manifest.json');
  assert.equal(sha(raw), '11e95de14c98f8be71f503b77943db7154faf3fde69ff2a660bfd8a6750c532e');
  assert.equal(plan.manifestSha256, sha(raw));
  for (const key of ['approvalPresent', 'budgetConsumed', 'guestExecution']) assert.equal(plan[key], false);
  const manifest = validateRunManifest(JSON.parse(raw));
  assert.equal(manifest.candidateZipSha256, receipt.sha256);
  assert.equal(manifest.inputs.length, 7);
  assert.equal(manifest.hostBudgetReceiptSha256, sha(plannedReceiptBytes(manifest)));
  const approvedPacket = json(base + 'entrypoint-r2/entrypoint-packet.json');
  for (const [name, digest] of Object.entries(manifest.driverFiles)) {
    const source = readEntry(approvedPacket.zip.path, 'tools/wb08/vm-full-batch/' + name).data;
    assert.equal(sha(source), digest);
  }
  assert.equal(manifest.prerequisites.network.sha256, sha(bytes(base + 'network-status.json')));
  assert.equal(manifest.prerequisites.network.declaredStatus, 'NETWORK_UNVERIFIED');
});

test('actual guest outer update closes all 27 members and preserves the original metadata', () => {
  const report = json('business-preparation/guest-outer-updated.json');
  const planBytes = bytes('business-preparation/outer-update-plan.json');
  assert.equal(sha(planBytes), 'af1d23abca226066e26c037d5022ca53377d5dce4c31bd185206e346d1aae86e');
  const plan = JSON.parse(planBytes);
  assert.equal(plan.entries.length, 13);
  assert.equal(report.status, 'R4_ALL_27_OUTER_MEMBERS_READBACK_PASS');
  assert.equal(report.updated, 13);
  assert.equal(report.originalsPreserved, true);
  for (const key of ['softwareModified', 'businessStarted', 'ocr', 'budgetConsumed']) assert.equal(report[key], false);
  const expected = json('outer-records.json').map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 }));
  assert.deepEqual(report.entries, expected);
  for (const row of plan.entries) {
    const raw = Buffer.from(row.dataBase64, 'base64');
    assert.equal(raw.length, row.bytes);
    assert.equal(sha(raw), row.sha256);
    assert.equal(row.sha256, expected.find(item => item.path === row.path).sha256);
  }
});

test('final entrypoint packet binds the actual short command and every reviewed launch file', () => {
  const base = 'business-preparation/d8434752-3f46-4f49-828e-ca6ae05f81bb/entrypoint-r2/';
  const record = json(base + 'entrypoint-packet.json');
  assert.equal(record.wrapperSha256, '08c5e1f16edadc9bdcc73b636a6a73bd1d3b36ae30f0fa06a0ab6cde3737f4ba');
  assert.equal(record.launchManifestSha256, sha(bytes(base + 'launch-manifest.json')));
  assert.equal(record.zip.sha256, sha(readFileSync(record.zip.path)));
  assert.equal(readCentralDirectory(record.zip.path).length, 11);
  for (const row of record.entries) {
    const entry = readEntry(record.zip.path, row.path);
    assert.equal(entry.crcAgrees, true);
    assert.equal(entry.sizeAgrees, true);
    assert.equal(entry.bytes, row.bytes);
    assert.equal(entry.sha256, row.sha256);
  }
  assert.equal(record.actualPlanProof.taskCommandCharacters, 22355);
  assert.ok(record.actualPlanProof.taskCommandCharacters < 25000);
  assert.equal(record.actualPlanProof.sourceCount, 8);
  assert.equal(record.actualPlanProof.schedulerInvoked, false);
  assert.equal(record.hostPortPreparedNotInvoked, true);
  assert.equal(record.supersedesUnexecutedR1, true);
  for (const key of ['approved', 'budgetConsumed', 'guestLaunched']) assert.equal(record[key], false);
});

test('current guest sleep and physical host ledger are read-only and contain no consumed budget', () => {
  const sleep = json('business-preparation/guest-sleep-current-readonly.json');
  assert.equal(sleep.machine, 'DESKTOP-NTBK127');
  assert.equal(sleep.changed, false);
  const settings = sleep.raw.filter(line => /0x[0-9a-f]{8}\s*$/iu.test(line)).slice(-2);
  assert.deepEqual(settings.map(line => parseInt(line.match(/0x[0-9a-f]{8}/iu)[0], 16)), [0, 600]);
  const host = json('business-preparation/host-environment.json');
  assert.equal(host.status, 'PHYSICAL_HOST_VERIFIED_EMPTY_LEDGER_NO_CONSUMPTION');
  assert.equal(host.facts.machine, 'LEE');
  assert.deepEqual(host.entries, []);
  assert.equal(host.budgetConsumed, false);
  assert.equal(host.submitCalled, false);
});

test('actual guest entrypoint check closes the exact eleven files before new approval', () => {
  const base = 'business-preparation/d8434752-3f46-4f49-828e-ca6ae05f81bb/';
  const raw = bytes(base + 'entrypoint-r2/guest-entrypoint-ready.json');
  const guest = JSON.parse(raw), packet = json(base + 'entrypoint-r2/entrypoint-packet.json');
  assert.equal(guest.status, 'FIXED_ENTRYPOINT_DEPLOYED_PLAN_CHECK_PASS_NO_BUSINESS');
  assert.deepEqual(guest.entries, packet.entries);
  for (const key of ['runId', 'runManifestSha256', 'launchManifestSha256', 'wrapperSha256']) assert.equal(guest[key], packet[key]);
  assert.equal(guest.taskCommandCharacters, 22355);
  assert.equal(guest.sourceCount, 8);
  for (const key of ['taskAbsent', 'hostReceiptAbsent', 'guestBudgetAbsent']) assert.equal(guest[key], true);
  for (const key of ['schedulerInvoked', 'businessStarted', 'ocr', 'budgetConsumed']) assert.equal(guest[key], false);
  const review = json(base + 'admission-review.json');
  assert.equal(review.guestPlanReceiptSha256, sha(raw));
  assert.equal(review.manifestSha256, guest.runManifestSha256);
  assert.equal(review.launchManifestSha256, guest.launchManifestSha256);
  assert.equal(review.reviewed, true);
  assert.equal(review.blockingFindings, 0);
  for (const key of ['newUserApprovalReceived', 'hostBudgetConsumed', 'guestBudgetConsumed', 'functionalAcceptance']) assert.equal(review[key], false);
});
