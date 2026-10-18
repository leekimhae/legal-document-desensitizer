import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tool = existsSync(join(here, 'finalize-repair.mjs')) ? await import('./finalize-repair.mjs') : null;
const hash = raw => createHash('sha256').update(raw).digest('hex');
const fingerprint = raw => ({ bytes: raw.length, sha256: hash(raw) });
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const input = tool ? tool.readDraftInputs() : null;
function verifiedReceipt() {
  const receipt = tool.receiptTemplate(input), evidence = new Map();
  for (const [key, check] of Object.entries(receipt.checks)) {
    check.exitCode = 0;
    const raw = Buffer.from('synthetic verification only: ' + key), path = 'C:/synthetic-verification/' + key + '.json';
    evidence.set(path, raw); check.evidence = [{ path, ...fingerprint(raw) }];
  }
  receipt.checks.installerRegression.passed = 29;
  receipt.checks.mappedPayloadHandlers.passed = 17;
  receipt.checks.physicalPackagePins.verified = 112;
  receipt.checks.actualElectronEmptyProbe.freshDigestEchoBlocked = true;
  return { receipt, evidence, readEvidence: path => evidence.get(path) };
}

test('scoped finalization tool exists before any draft promotion or archive write', () => {
  assert.equal(existsSync(join(here, 'finalize-repair.mjs')), true,
    'Receipt-gated independent final-bundle builder has not been implemented');
});

test('a receipt template is incomplete and cannot authorize promotion', () => {
  const receipt = tool.receiptTemplate(input);
  assert.equal(receipt.sourceHead, '20b56243bff53b72ff29b73a6261448e18130cbd');
  assert.equal(receipt.verificationScope, 'main-readiness-negative-empty-case-and-repair-installer');
  assert.equal(receipt.checks.actualElectronEmptyProbe.scope, 'empty-case-negative-only');
  assert.equal(receipt.checks.actualElectronEmptyProbe.positiveConfirmationProven, false);
  assert.throws(() => tool.verifyRootReceipt(receipt, input, () => Buffer.alloc(0)), /VERIFICATION_EXIT|EVIDENCE/);
});

test('all five explicitly scoped checks and pinned evidence authorize only this Main status profile', () => {
  const fixture = verifiedReceipt(), summary = tool.verifyRootReceipt(fixture.receipt, input, fixture.readEvidence);
  assert.equal(summary.profile, 'WB08_PREVIEW_CONFIRM_MAIN_STATUS_ONLY');
  assert.equal(summary.checksVerified, 5); assert.equal(summary.evidenceFilesVerified, 5);
  assert.equal(summary.actualPositiveConfirmationProven, false);
  assert.equal(summary.wholeUiAcceptance, false);
});

test('missing checks, skipped failures and stale or unrelated source and package fingerprints are refused', () => {
  const edits = [
    receipt => { delete receipt.checks.portableSelfCheck; },
    receipt => { receipt.sourceHead = '0'.repeat(40); },
    receipt => { receipt.candidateManifestSha256 = '0'.repeat(64); },
    receipt => { receipt.baseManifestSha256 = '0'.repeat(64); },
    receipt => { receipt.draftFiles[0].sha256 = '0'.repeat(64); },
    receipt => { receipt.draftReceipt.sha256 = '0'.repeat(64); },
    receipt => { receipt.checks.installerRegression.failed = 1; },
    receipt => { receipt.checks.mappedPayloadHandlers.skipped = 1; },
    receipt => { receipt.checks.installerRegression.cancelled = 1; },
    receipt => { receipt.checks.installerRegression.passed = 28; },
    receipt => { receipt.checks.physicalPackagePins.verified = 111; },
    receipt => { receipt.checks.portableSelfCheck.conclusion = 'FAILED'; },
    receipt => { receipt.checks.actualElectronEmptyProbe.windowChunkSha256 = '0'.repeat(64); },
  ];
  for (const edit of edits) {
    const fixture = verifiedReceipt(); edit(fixture.receipt);
    assert.throws(() => tool.verifyRootReceipt(fixture.receipt, input, fixture.readEvidence));
  }
});

test('empty-case evidence cannot become a positive confirmation, full UI or production acceptance claim', () => {
  for (const edit of [
    receipt => { receipt.checks.actualElectronEmptyProbe.ready = true; },
    receipt => { receipt.checks.actualElectronEmptyProbe.blockers = []; },
    receipt => { receipt.checks.actualElectronEmptyProbe.freshDigestEchoBlocked = false; },
    receipt => { receipt.checks.actualElectronEmptyProbe.positiveConfirmationProven = true; },
    receipt => { receipt.checks.actualElectronEmptyProbe.scope = 'whole-ui'; },
    receipt => { receipt.limitations.actualPositiveConfirmation = 'PROVEN'; },
    receipt => { receipt.limitations.wholeUiAcceptance = 'ACCEPTED'; },
    receipt => { receipt.formalAcceptance = true; },
    receipt => { receipt.functionalAcceptance = true; },
    receipt => { receipt.distributionAllowed = true; },
    receipt => { receipt.productionReady = true; },
  ]) {
    const fixture = verifiedReceipt(); edit(fixture.receipt);
    assert.throws(() => tool.verifyRootReceipt(fixture.receipt, input, fixture.readEvidence));
  }
});

test('missing, modified or duplicate evidence files are refused before producing final bytes', () => {
  for (const mode of ['missing', 'bytes', 'sha', 'duplicate']) {
    const fixture = verifiedReceipt(), pin = fixture.receipt.checks.portableSelfCheck.evidence[0];
    if (mode === 'missing') fixture.evidence.delete(pin.path);
    if (mode === 'bytes') pin.bytes++;
    if (mode === 'sha') pin.sha256 = '0'.repeat(64);
    if (mode === 'duplicate') fixture.receipt.checks.portableSelfCheck.evidence.push({ ...pin });
    assert.throws(() => tool.verifyRootReceipt(fixture.receipt, input, fixture.readEvidence), /EVIDENCE/);
  }
});

test('in-memory final files keep the draft immutable and change only the helper contract and README', () => {
  const fixture = verifiedReceipt(), before = new Map([...input.files].map(([name, raw]) => [name, Buffer.from(raw)]));
  const final = tool.composeFinalFiles(input, fixture.receipt, fixture.readEvidence);
  assert.deepEqual([...final.files.keys()], tool.ZIP_MEMBERS);
  assert.equal(final.files.size, 11);
  const finalContract = JSON.parse(final.files.get('repair-contract.json'));
  assert.equal(finalContract.finalized, true);
  const oldContract = JSON.parse(before.get('repair-contract.json')); oldContract.finalized = true;
  assert.deepEqual(finalContract, oldContract);
  for (const name of tool.ZIP_MEMBERS) if (!['repair-contract.json', 'README.txt'].includes(name)) assert.deepEqual(final.files.get(name), before.get(name), name);
  assert.deepEqual(input.files, before);
  assert.equal(JSON.parse(readFileSync(join(here, 'repair-bundle/repair-contract.json'), 'utf8')).finalized, false);
  assert.match(final.files.get('README.txt').toString(), /现有工作区|已发布版本/);
  assert.match(final.files.get('README.txt').toString(), /本地空案/);
  assert.equal(final.summary.wholeUiAcceptance, false);
});

test('an already-promoted or modified draft is rejected and no actual finalize or ZIP is needed in these tests', () => {
  const fixture = verifiedReceipt(), files = new Map(input.files);
  const contract = JSON.parse(files.get('repair-contract.json')); contract.finalized = true;
  files.set('repair-contract.json', json(contract));
  assert.throws(() => tool.composeFinalFiles({ ...input, files }, fixture.receipt, fixture.readEvidence), /DRAFT/);
});
