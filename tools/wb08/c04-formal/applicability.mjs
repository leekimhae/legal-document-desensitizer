import assert from 'node:assert/strict';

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
    && matrix.legacyRuntimeIncluded === false && matrix.approvalGranted === false, 'MATRIX_IDENTITY');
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
      && row.disposition === (scope ? 'engine-change-approval-required' : 'retain-unchanged'), 'MATRIX_DECISION: ' + row.id);
  }
  const approvalRequired = Object.keys(decisions).length;
  return { total: rows.length, nonG: 48, strictG: 1, approvalRequired, retainUnchanged: rows.length - approvalRequired };
}
