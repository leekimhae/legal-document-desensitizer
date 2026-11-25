import assert from 'node:assert/strict';
import { keys } from './pinned-files.mjs';

export const PADDLE_MODE = 'paddleocr-c09';
export const PADDLE_OBSERVER_PATHS = Object.freeze({ ordinary: '.runtime/markitdown-0.1.7', mineru: '.runtime/paddleocr-cpu' });
export const PADDLE_C09 = Object.freeze({
  approvedOn: '2026-11-25',
  decision: 'C04 正式 G/full 门禁拍板：采用 09 的 PaddleOCR',
  engineMode: PADDLE_MODE,
  appliesTo: Object.freeze(['g', 'same-version-full']),
  productCommit: '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32',
  archiveBytes: 553912983,
  archiveSha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
  manifestSha256: '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03',
  modelRevision: '56e749da3e646b7ab3bd0b337bda9393fbbac8aff7faa2974ca756c183e3faf7',
});

const decisions = {
  'C04-08': 'versioned-package-binding',
  'C04-10': 'mineru-quality',
  'C04-12': 'versioned-package-binding',
  'C04-13': 'versioned-package-binding',
  'C04-17': 'versioned-package-binding',
  'C04-19': 'versioned-package-binding',
  'C04-21': 'versioned-package-binding',
  'C04-22': 'versioned-package-binding',
  'C04-34': 'mineru-initialization',
  'C04-35': 'mineru-deployment',
  'C04-36': 'mineru-ocr',
  'C04-37': 'mineru-handoff',
  'C04-38': 'mineru-routing',
  'C04-49': 'strict-mineru-contention',
};
const preserved = {
  'C04-01': 'historical-license-fixture',
  'C04-15': 'profile-driven-package',
  'C04-20': 'profile-driven-package',
  'C04-42': 'historical-repair-admission',
  'C04-43': 'historical-frozen-origin',
  'C04-47': 'mineru-lock-only',
  'C04-48': 'historical-pinned-archive',
};

export function validateApplicability(matrix, catalog) {
  assert.ok(matrix?.schemaVersion === 1 && matrix.kind === 'WB08_C04_ENGINE_APPLICABILITY'
    && matrix.candidate === 'paddle-20261122-09' && matrix.candidateEngine === 'paddleocr'
    && matrix.legacyRuntimeIncluded === false && matrix.approvalGranted === true, 'MATRIX_IDENTITY');
  assert.deepEqual(matrix.approval, PADDLE_C09, 'MATRIX_APPROVAL');
  const rows = matrix.rows, historical = catalog.rows;
  assert.ok(Array.isArray(rows) && Array.isArray(historical) && rows.length === 49 && historical.length === 49
    && new Set(rows.map(row => row.id)).size === 49 && new Set(rows.map(row => row.file)).size === 49
    && historical.filter(row => row.strictG).length === 1 && historical.find(row => row.strictG).id === 'C04-49', 'MATRIX_CLOSURE');
  for (const [index, row] of rows.entries()) {
    const original = historical[index];
    assert.ok(row.id === original.id && row.file === original.file && row.strictG === original.strictG, 'MATRIX_CLOSURE');
    const scope = decisions[row.id];
    assert.ok(typeof row.basis === 'string' && row.basis.length > 0
      && row.scope === (scope ?? preserved[row.id] ?? 'engine-independent')
      && row.disposition === (scope ? 'approved-paddleocr-equivalent' : 'retain-unchanged'), 'MATRIX_DECISION: ' + row.id);
    assert.ok(scope ? keys(row.paddleocr, ['current', 'retained'])
      && Object.values(row.paddleocr).every(rule => typeof rule === 'string' && rule.trim().length > 0)
      : !Object.hasOwn(row, 'paddleocr'), 'MATRIX_EQUIVALENCE: ' + row.id);
  }
  const approvedPaddle = Object.keys(decisions).length;
  return { total: rows.length, nonG: 48, strictG: 1, approvedPaddle, retainUnchanged: rows.length - approvedPaddle };
}
