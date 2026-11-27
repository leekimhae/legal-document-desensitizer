import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const AUDIT_PATH = resolve(ROOT, 'artifacts/WB-08/c05-wb07-20261125/composition-license-audit.json');
const MATRIX_PATH = resolve(ROOT, 'contracts/acceptance/wb07-9-unknowns-resolution-matrix.json');
const NOTICE_PATH = resolve(ROOT, 'references/licenses/THIRD-PARTY-NOTICES-CANDIDATE-09-DRAFT.md');
const REPORT_PATH = resolve(ROOT, 'docs/verification/WB08-C05-WB07九组UNKNOWN核查与NOTICE草案-20261127.md');

const audit = JSON.parse(readFileSync(AUDIT_PATH, 'utf8'));
const matrix = JSON.parse(readFileSync(MATRIX_PATH, 'utf8'));
const noticeText = readFileSync(NOTICE_PATH, 'utf8');
const reportText = readFileSync(REPORT_PATH, 'utf8');

test('WB07 resolution matrix covers all 9 baseline UNKNOWN IDs 1-to-1 and matches Candidate 09 identity', () => {
  const baselineIds = audit.unknowns.map((u) => u.id);
  const matrixIds = matrix.groups.map((g) => g.id);
  assert.equal(baselineIds.length, 9);
  assert.deepEqual(matrixIds, baselineIds);

  assert.equal(matrix.candidateIdentity.productCommit, audit.identity.productCommit);
  assert.equal(matrix.candidateIdentity.zipBytes, audit.identity.zipBytes);
  assert.equal(matrix.candidateIdentity.zipSha256, audit.identity.zipSha256);
  assert.equal(matrix.candidateIdentity.manifestSha256, audit.identity.manifestSha256);
});

test('Candidate 09 gates remain fail-closed while frozen ZIP lacks shipped notices', () => {
  assert.equal(matrix.candidate09GateState.internalCandidateEvaluation, true);
  assert.equal(matrix.candidate09GateState.distributionAllowed, false);
  assert.equal(matrix.candidate09GateState.productionReady, false);
  assert.equal(matrix.candidate09GateState.wb09Signed, false);

  assert.equal(existsSync(resolve(ROOT, matrix.noticeDraft)), true);
  assert.equal(existsSync(resolve(ROOT, matrix.report)), true);
});

test('NOTICE draft and matrix explicitly account for all weak-copyleft, missing-license, and model payloads', () => {
  assert.deepEqual(matrix.weakCopyleftAndSpecialInventory.strongCopyleftPackages, []);
  assert.equal(matrix.weakCopyleftAndSpecialInventory.weakCopyleftLgpl.length, 6);
  assert.equal(matrix.weakCopyleftAndSpecialInventory.weakCopyleftMpl.length, 2);
  assert.equal(matrix.weakCopyleftAndSpecialInventory.missingDistInfoLicenseFiles.length, 6);

  for (const requiredToken of [
    '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
    '5043d4ccc8d63402ccea8feefcee4db57077431a873e78d2191836a178a492da',
    '406e1e689c9a7fbb04178007a3fe10cf852afe7bf8bb3bc6dbb9d532b13bd907',
    '0de2bcf996cf553e2b848dd7b1769dafffc6917b1ccdf55c1d8efe7909fbf743',
    'fe2d2eb49c5f88a9e0a6c048e15d6ffdf86235519c2afc535044de433169ec8c',
    'crc32c',
    'python-bidi',
    'autocommand',
    'geos',
    'opencv_videoio_ffmpeg4100_64.dll',
    'libquadmath-0.dll',
    'certifi',
    'tqdm',
    'bce-python-sdk',
    'flatbuffers',
    'cobble',
    'mklml.dll',
    'libiomp5md.dll',
    'msvcp140',
  ]) {
    assert.ok(noticeText.includes(requiredToken), `NOTICE draft missing required token: ${requiredToken}`);
  }

  for (const id of audit.unknowns.map((u) => u.id)) {
    assert.ok(reportText.includes(id), `Report missing UNKNOWN group ID: ${id}`);
  }
});
